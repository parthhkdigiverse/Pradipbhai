import logging
from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status, Request
from pydantic import BaseModel
from pymongo.asynchronous.database import AsyncDatabase
from jose import jwt

from app.database import COLL_RESTRICTIONS, COLL_STAFF, get_db
from app.db_utils import ci_exact_regex, find_all_docs, find_one_doc, update_doc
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
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


@router.get("/restrictions-policy")
async def get_public_restrictions_policy(db: AsyncDatabase = Depends(get_db)):
    """Expose non-sensitive restriction flags so LoginPage knows whether to prompt for PIN code."""
    restriction = await find_one_doc(db, COLL_RESTRICTIONS, {"id": "default"}, entity="restrictions policy")
    if not restriction:
        return {
            "enableGeoRestrictions": False,
            "enableTimeRestrictions": False,
        }
    return {
        "enableGeoRestrictions": bool(
            restriction.get("enable_geo_restrictions")
            and restriction.get("allowed_pincodes")
            and len(restriction.get("allowed_pincodes") or []) > 0
        ),
        "enableTimeRestrictions": bool(restriction.get("enable_time_restrictions")),
    }


@router.post("/login", response_model=LoginResponse)
async def login(req: LoginRequest, request: Request, db: AsyncDatabase = Depends(get_db)):
    clean_email = req.email.strip().lower()

    # Super Admin bypass (works even if DB is empty)
    if (
        clean_email == settings.SUPER_ADMIN_EMAIL.strip().lower()
        and req.password.strip() == settings.SUPER_ADMIN_PASSWORD.strip()
    ):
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
                "permissions": None,
            },
        }

    matches = await find_all_docs(
        db,
        COLL_STAFF,
        {"email": ci_exact_regex(clean_email)},
        entity="login",
    )
    if len(matches) > 1:
        logging.getLogger(__name__).warning(
            "Duplicate staff rows detected for email '%s' (%d matches)", clean_email, len(matches)
        )
        active_matches = [m for m in matches if str(m.get("status") or "").lower() != "inactive"]
        staff_member = active_matches[0] if active_matches else matches[0]
    else:
        staff_member = matches[0] if matches else None

    if not staff_member:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Access Denied: Only registered staff members can log in.",
        )

    if str(staff_member.get("status") or "").lower() == "inactive":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is inactive. Please contact system administrator.",
        )

    stored_pw = staff_member.get("password")
    is_valid, needs_rehash = verify_password(req.password, stored_pw)
    if not is_valid:
        if not stored_pw or not str(stored_pw).strip():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Account has no password configured. Please contact an administrator.",
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )

    if needs_rehash:
        try:
            await update_doc(
                db,
                COLL_STAFF,
                {"id": staff_member["id"]},
                {
                    "password": hash_password(req.password),
                    "encrypted_password": encrypt_password_for_admin(req.password),
                },
                entity="login password rehash",
            )
        except Exception as exc:
            logging.getLogger(__name__).warning(
                "Deferred password rehash notice for %s: %s", staff_member.get("id"), exc
            )

    staff_role = staff_member.get("role") or "Employee"
    access_token = create_access_token(
        data={"sub": str(staff_member["id"]), "role": staff_role, "email": staff_member.get("email")}
    )

    return {
        "token": access_token,
        "user": {
            "id": staff_member["id"],
            "name": staff_member.get("name"),
            "email": staff_member.get("email"),
            "role": staff_role,
            "status": staff_member.get("status"),
            "permissions": staff_member.get("permissions"),
            "officeStartTime": staff_member.get("office_start_time"),
            "office_start_time": staff_member.get("office_start_time"),
            "officeEndTime": staff_member.get("office_end_time"),
            "office_end_time": staff_member.get("office_end_time"),
        },
    }
