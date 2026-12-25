from datetime import datetime
from typing import Iterable, Optional
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from jose import JWTError, jwt
from pymongo.asynchronous.database import AsyncDatabase

from app.database import COLL_PERMISSIONS, COLL_RESTRICTIONS, COLL_STAFF, get_db
from app.db_utils import find_one_doc
from app.config import settings
from app.models.staff import Staff

security = HTTPBearer(auto_error=False)


# Synthetic super admin object (no DB row needed)
class SuperAdminUser:
    id = "super-admin"
    name = "Super Admin"
    email = settings.SUPER_ADMIN_EMAIL
    role = "Admin"
    status = "Active"
    permissions = None
    phone = None
    join_date = None
    base_salary = None
    password = None


def decode_jwt_claims_without_db(token: str) -> dict:
    """Validate JWT signature/expiry without opening a DB connection (for lightweight heartbeats/fallbacks)."""
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    clean_token = (token or "").strip()
    if not clean_token:
        raise credentials_exception
    try:
        payload = jwt.decode(clean_token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        user_id: Optional[str] = payload.get("sub")
        if not user_id:
            raise credentials_exception
        return payload
    except JWTError:
        raise credentials_exception


async def get_current_user_id_from_jwt(
    credentials: HTTPAuthorizationCredentials = Depends(security),
) -> str:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    payload = decode_jwt_claims_without_db(credentials.credentials)
    return str(payload["sub"])


async def resolve_user_from_token(token: str, db: AsyncDatabase) -> Staff:
    """Decode a JWT string and return the active Staff (or SuperAdminUser), or raise HTTPException."""
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    payload = decode_jwt_claims_without_db(token)
    user_id = str(payload.get("sub") or "")

    if user_id == "super-admin":
        return SuperAdminUser()  # type: ignore[return-value]

    user_doc = await find_one_doc(db, COLL_STAFF, {"id": user_id}, entity="staff account")
    if user_doc is None:
        raise credentials_exception

    user = Staff.from_doc(user_doc)
    if user.status and str(user.status).lower() == "inactive":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is inactive.",
        )

    return user


async def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncDatabase = Depends(get_db),
) -> Staff:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return await resolve_user_from_token(credentials.credentials, db)


def is_admin_user(user: Staff) -> bool:
    return (getattr(user, "role", "") or "").strip().lower() == "admin"


def is_admin_or_manager(user: Staff) -> bool:
    return (getattr(user, "role", "") or "").strip().lower() in ("admin", "manager")


async def check_user_permission(user: Staff, action: str, db: AsyncDatabase) -> bool:
    """Resolve permission matching frontend priority: individual Staff override -> RolePermission DB -> DEFAULT_PERMISSIONS."""
    if is_admin_user(user):
        perms = getattr(user, "permissions", None)
        if isinstance(perms, dict) and action in perms and perms[action] is not None:
            return bool(perms[action])
        return True

    perms = getattr(user, "permissions", None)
    if isinstance(perms, dict) and action in perms and perms[action] is not None:
        return bool(perms[action])

    role = (getattr(user, "role", "") or "Employee").strip() or "Employee"
    perm_id = f"perm-{role}-{action.replace(' ', '-').replace('/', '-')}"

    rec = await find_one_doc(db, COLL_PERMISSIONS, {"id": perm_id}, entity="permission")
    if rec is not None:
        return bool(rec.get("allowed"))

    from app.api.permissions import DEFAULT_PERMISSIONS
    role_defaults = DEFAULT_PERMISSIONS.get(role, DEFAULT_PERMISSIONS.get("Employee", {}))
    if action in role_defaults:
        return bool(role_defaults[action])
    return False


async def check_any_permission(user: Staff, actions: Iterable[str], db: AsyncDatabase) -> bool:
    for act in actions:
        if await check_user_permission(user, act, db):
            return True
    return False


def require_permission(*actions: str):
    """FastAPI dependency requiring the current user to hold at least one of the specified permissions."""
    async def _guard(
        current_user: Staff = Depends(get_current_user),
        db: AsyncDatabase = Depends(get_db),
    ) -> Staff:
        if not await check_any_permission(current_user, actions, db):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Permission denied: requires {' or '.join(actions)}",
            )
        return current_user
    return _guard


def require_admin():
    async def _guard(current_user: Staff = Depends(get_current_user)) -> Staff:
        if not is_admin_user(current_user):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required")
        return current_user
    return _guard


def extract_client_ip(request: Request) -> str:
    """Resolve client IP safely, honoring proxy headers only when received via a local proxy."""
    direct_ip = (request.client.host if request.client else "") or "127.0.0.1"
    if direct_ip in ("127.0.0.1", "::1", "localhost"):
        forwarded_for = request.headers.get("x-forwarded-for", "")
        if forwarded_for:
            first_ip = forwarded_for.split(",")[0].strip()
            if first_ip:
                return first_ip
        real_ip = request.headers.get("x-real-ip", "").strip()
        if real_ip:
            return real_ip
    return direct_ip


def is_within_time_window(now_hhmm: str, start_hhmm: str, end_hhmm: str) -> bool:
    """Check HH:MM window, including overnight windows where start_hhmm > end_hhmm."""
    if start_hhmm <= end_hhmm:
        return start_hhmm <= now_hhmm <= end_hhmm
    return now_hhmm >= start_hhmm or now_hhmm <= end_hhmm


async def enforce_access_restrictions(
    request: Request,
    user: Staff,
    db: AsyncDatabase,
    pincode: Optional[str] = None,
    check_time: bool = True,
    check_geo: bool = True,
    action_label: str = "punch in",
) -> None:
    """Enforce IP allowlist, time window, and geo PIN code restrictions for non-Admin users."""
    if is_admin_user(user):
        return

    restriction = await find_one_doc(db, COLL_RESTRICTIONS, {"id": "default"}, entity="access restrictions")
    if not restriction:
        return

    # 1. IP Allowlist Check
    allowed_ips = {str(ip).strip() for ip in (restriction.get("ip_whitelist") or []) if str(ip).strip()}
    if allowed_ips:
        client_ip = extract_client_ip(request)
        if client_ip not in allowed_ips:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access Denied: Your IP address ({client_ip}) is not authorized to {action_label}.",
            )

    # 2. Time Window Check
    if (
        check_time
        and restriction.get("enable_time_restrictions")
        and restriction.get("start_time")
        and restriction.get("end_time")
    ):
        now_str = datetime.now().strftime("%H:%M")
        if not is_within_time_window(
            now_str,
            str(restriction["start_time"]).strip(),
            str(restriction["end_time"]).strip(),
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=(
                    f"Access Denied: Cannot {action_label} outside allowed server hours "
                    f"({restriction['start_time']} to {restriction['end_time']})."
                ),
            )

    # 3. Geo Pincode Check
    allowed_pincodes = restriction.get("allowed_pincodes") or []
    if check_geo and restriction.get("enable_geo_restrictions") and len(allowed_pincodes) > 0:
        allowed_codes = {
            str(p["code"] if isinstance(p, dict) else p).strip()
            for p in allowed_pincodes
            if (p.get("code") if isinstance(p, dict) else p) is not None
        }
        provided_pincode = (pincode or "").strip()
        if not provided_pincode:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access Denied: A valid authorized PIN code is required to {action_label}.",
            )
        if provided_pincode not in allowed_codes:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access Denied: PIN code ({provided_pincode}) is not authorized to {action_label}.",
            )
