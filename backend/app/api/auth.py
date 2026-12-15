import logging
from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status, Request
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from jose import jwt

from app.database import get_db
from app.db_utils import run_with_db_retry
from app.models.staff import Staff
from app.models.restriction import AccessRestriction
from app.config import settings
from app.security import hash_password, verify_password, encrypt_password_for_admin
from app.api.deps import extract_client_ip, is_within_time_window

# Keep aliases for backwards compatibility with any callers/tests
_extract_client_ip = extract_client_ip
_is_within_time_window = is_within_time_window

router = APIRouter(prefix="/auth", tags=["Authentication"])

class LoginRequest(BaseModel):
    email: str
    password: str
    pincode: Optional[str] = None

class LoginResponse(BaseModel):
    token: str
    user: dict

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    return encoded_jwt



@router.get("/restrictions-policy")
async def get_public_restrictions_policy(db: AsyncSession = Depends(get_db)):
    """Expose non-sensitive restriction flags so LoginPage knows whether to prompt for PIN code."""
    async def _fetch(session: AsyncSession) -> dict:
        res_result = await session.execute(select(AccessRestriction).where(AccessRestriction.id == "default"))
        restriction = res_result.scalar_one_or_none()
        if not restriction:
            return {
                "enableGeoRestrictions": False,
                "enableTimeRestrictions": False,
            }
        return {
            "enableGeoRestrictions": bool(
                restriction.enable_geo_restrictions
                and restriction.allowed_pincodes
                and len(restriction.allowed_pincodes) > 0
            ),
            "enableTimeRestrictions": bool(restriction.enable_time_restrictions),
        }

    return await run_with_db_retry(db, _fetch, entity="restrictions policy")


@router.post("/login", response_model=LoginResponse)
async def login(req: LoginRequest, request: Request, db: AsyncSession = Depends(get_db)):
    clean_email = req.email.strip().lower()

    # ── Super Admin bypass (works even if DB is empty) ──────────────────
    if (clean_email == settings.SUPER_ADMIN_EMAIL.strip().lower() and
            req.password.strip() == settings.SUPER_ADMIN_PASSWORD.strip()):
        access_token = create_access_token(
            data={"sub": "super-admin", "role": "Admin", "email": clean_email}
        )
        return {
            "token": access_token,
            "user": {
                "id": "super-admin",
                "name": "Super Admin",
                "email": clean_email,
                "role": "Admin",
                "status": "Active",
                "permissions": None
            }
        }
    # ────────────────────────────────────────────────────────────────────

    async def _authenticate(session: AsyncSession) -> dict:
        result = await session.execute(select(Staff).where(func.lower(func.trim(Staff.email)) == clean_email))
        matches = result.scalars().all()
        if len(matches) > 1:
            logging.getLogger(__name__).warning("Duplicate staff rows detected for email '%s' (%d matches)", clean_email, len(matches))
            active_matches = [m for m in matches if not (m.status and m.status.lower() == "inactive")]
            staff_member = active_matches[0] if active_matches else matches[0]
        else:
            staff_member = matches[0] if matches else None

        # Only registered staff members in the DB can log in
        if not staff_member:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Access Denied: Only registered staff members can log in."
            )

        if staff_member.status and staff_member.status.lower() == "inactive":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account is inactive. Please contact system administrator."
            )

        # Validate password strictly (blank/NULL stored passwords cannot log in)
        is_valid, needs_rehash = verify_password(req.password, staff_member.password)
        if not is_valid:
            if not staff_member.password or not staff_member.password.strip():
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Account has no password configured. Please contact an administrator."
                )
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email or password."
            )

        if needs_rehash:
            staff_member.password = hash_password(req.password)
            staff_member.encrypted_password = encrypt_password_for_admin(req.password)
            try:
                await session.commit()
            except Exception as exc:
                await session.rollback()
                logging.getLogger(__name__).warning("Deferred password rehash commit for %s: %s", staff_member.id, exc)

        # Login remains accessible from anywhere (e.g. applying for leave from home);
        # IP, time window, and geo PIN code restrictions are enforced on Punch In/Out in attendance.py.
        access_token = create_access_token(
            data={"sub": str(staff_member.id), "role": staff_member.role or "Employee", "email": staff_member.email}
        )

        return {
            "token": access_token,
            "user": {
                "id": staff_member.id,
                "name": staff_member.name,
                "email": staff_member.email,
                "role": staff_member.role or "Employee",
                "status": staff_member.status,
                "permissions": staff_member.permissions,
                "officeStartTime": staff_member.office_start_time,
                "office_start_time": staff_member.office_start_time,
                "officeEndTime": staff_member.office_end_time,
                "office_end_time": staff_member.office_end_time
            }
        }

    return await run_with_db_retry(db, _authenticate, entity="login")
