import uuid
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException, status
from pymongo.asynchronous.database import AsyncDatabase

from app.database import COLL_STAFF, get_db
from app.db_utils import (
    ci_exact_regex,
    delete_doc,
    find_all_docs,
    find_one_doc,
    insert_doc,
    update_doc,
    utc_now,
)
from app.models.staff import Staff
from app.schemas.staff import StaffCreate, StaffUpdate, StaffOut
from app.cache import invalidate_cache
from app.security import (
    hash_password,
    verify_password,
    encrypt_password_for_admin,
    decrypt_password_for_admin,
    PBKDF2_PREFIX,
)
from app.api.deps import (
    get_current_user,
    require_permission,
    check_any_permission,
    is_admin_user,
    is_admin_or_manager,
)

router = APIRouter(prefix="/staff", tags=["Staff"])
CACHE_KEY = "cache:staff:all"


def _serialize_staff(s: Dict[str, Any], redact_sensitive: bool = False) -> dict:
    if redact_sensitive:
        return {
            "id": s["id"],
            "name": s.get("name"),
            "role": s.get("role"),
            "email": s.get("email"),
            "phone": s.get("phone"),
            "department": s.get("department"),
            "address": s.get("address"),
            "avatarUrl": s.get("avatar_url"),
            "avatar_url": s.get("avatar_url"),
            "status": s.get("status"),
            "joinDate": s.get("join_date"),
            "baseSalary": 0.0,
            "hasPassword": False,
            "canRevealPassword": False,
            "permissions": None,
            "officeStartTime": s.get("office_start_time"),
            "office_start_time": s.get("office_start_time"),
            "officeEndTime": s.get("office_end_time"),
            "office_end_time": s.get("office_end_time"),
        }
    pw = str(s.get("password") or "")
    has_pw = bool(pw.strip())
    enc_pw = str(s.get("encrypted_password") or "")
    has_encrypted = bool(enc_pw.strip())
    is_legacy_plain = has_pw and not pw.strip().startswith(PBKDF2_PREFIX)
    return {
        "id": s["id"],
        "name": s.get("name"),
        "role": s.get("role"),
        "email": s.get("email"),
        "phone": s.get("phone"),
        "department": s.get("department"),
        "address": s.get("address"),
        "avatarUrl": s.get("avatar_url"),
        "avatar_url": s.get("avatar_url"),
        "status": s.get("status"),
        "joinDate": s.get("join_date"),
        "baseSalary": s.get("base_salary") or 0.0,
        "hasPassword": has_pw,
        "canRevealPassword": has_encrypted or is_legacy_plain,
        "permissions": s.get("permissions"),
        "officeStartTime": s.get("office_start_time"),
        "office_start_time": s.get("office_start_time"),
        "officeEndTime": s.get("office_end_time"),
        "office_end_time": s.get("office_end_time"),
    }


@router.get("", response_model=List[StaffOut])
async def get_staff(
    skip: int = 0,
    limit: int = 1000,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    can_view_sensitive = is_admin_or_manager(current_user) or await check_any_permission(
        current_user,
        ("View Staff", "Create/Edit Staff", "View Payroll", "Manage Payroll", "Evaluate Employee of the Month"),
        db,
    )
    staff_members = await find_all_docs(db, COLL_STAFF, skip=skip, limit=limit, entity="staff")
    return [
        _serialize_staff(s, redact_sensitive=(not can_view_sensitive and s.get("id") != current_user.id))
        for s in staff_members
    ]


@router.post("", response_model=StaffOut, status_code=status.HTTP_201_CREATED)
async def create_staff(
    staff_in: StaffCreate,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(require_permission("Create/Edit Staff")),
):
    target_role = (staff_in.role or "Employee").strip() or "Employee"
    if target_role.lower() == "admin" and not is_admin_user(current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins can create Admin accounts")
    if staff_in.permissions is not None and not is_admin_user(current_user):
        if not await check_any_permission(current_user, ("Edit Permissions",), db):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only Admins or Edit Permissions holders can set custom permissions",
            )

    clean_email = (staff_in.email or "").strip().lower()
    staff_id = staff_in.id or f"emp-{uuid.uuid4().hex[:8]}"
    start_time_val = staff_in.officeStartTime or staff_in.office_start_time
    end_time_val = staff_in.officeEndTime or staff_in.office_end_time
    raw_password = (staff_in.password or "").strip()
    if not raw_password:
        raise HTTPException(status_code=400, detail="Password is required when creating a staff account")

    if clean_email:
        dup = await find_one_doc(db, COLL_STAFF, {"email": ci_exact_regex(clean_email)}, entity="staff account")
        if dup:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"A staff account with email '{clean_email}' already exists.",
            )

    doc = {
        "id": staff_id,
        "name": staff_in.name,
        "role": target_role,
        "email": clean_email or None,
        "phone": staff_in.phone,
        "department": staff_in.department,
        "address": staff_in.address,
        "avatar_url": staff_in.avatarUrl or staff_in.avatar_url,
        "status": staff_in.status or "Active",
        "join_date": staff_in.joinDate,
        "base_salary": staff_in.baseSalary or 0.0,
        "password": hash_password(raw_password),
        "encrypted_password": encrypt_password_for_admin(raw_password),
        "permissions": staff_in.permissions,
        "office_start_time": start_time_val,
        "office_end_time": end_time_val,
        "created_at": utc_now(),
    }
    created = await insert_doc(db, COLL_STAFF, doc, entity="staff account")
    await invalidate_cache(CACHE_KEY)
    return _serialize_staff(created)


@router.put("/me", response_model=StaffOut)
async def update_my_profile(
    staff_in: StaffUpdate,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    staff_member = await find_one_doc(db, COLL_STAFF, {"id": current_user.id}, entity="staff profile")
    if not staff_member:
        raise HTTPException(status_code=404, detail="Staff member not found")

    update_data = staff_in.model_dump(exclude_unset=True)
    allowed_self_fields = {"name", "email", "phone", "department", "address", "avatarUrl", "avatar_url"}
    disallowed = set(update_data.keys()) - allowed_self_fields
    if disallowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Cannot modify restricted fields via profile update: {', '.join(sorted(disallowed))}",
        )

    if "email" in update_data:
        clean_email = (update_data["email"] or "").strip().lower()
        if clean_email:
            dup = await find_one_doc(
                db,
                COLL_STAFF,
                {"id": {"$ne": current_user.id}, "email": ci_exact_regex(clean_email)},
                entity="staff profile",
            )
            if dup:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Another staff account with email '{clean_email}' already exists.",
                )
        update_data["email"] = clean_email or None
    if "avatarUrl" in update_data:
        update_data["avatar_url"] = update_data.pop("avatarUrl")

    updated = await update_doc(db, COLL_STAFF, {"id": current_user.id}, update_data, entity="staff profile")
    await invalidate_cache(CACHE_KEY)
    return _serialize_staff(updated)


@router.put("/{staff_id}", response_model=StaffOut)
async def update_staff(
    staff_id: str,
    staff_in: StaffUpdate,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    can_manage_staff = is_admin_user(current_user) or await check_any_permission(
        current_user, ("Create/Edit Staff",), db
    )
    is_self_update = staff_id == current_user.id
    if not can_manage_staff and not is_self_update:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Permission denied: Create/Edit Staff required")

    staff_member = await find_one_doc(db, COLL_STAFF, {"id": staff_id}, entity="staff account")
    if not staff_member:
        raise HTTPException(status_code=404, detail="Staff member not found")

    update_data = staff_in.model_dump(exclude_unset=True)
    if not can_manage_staff and is_self_update:
        allowed_self_fields = {"name", "email", "phone", "department", "address", "avatarUrl", "avatar_url"}
        disallowed = set(update_data.keys()) - allowed_self_fields
        if disallowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Permission denied to modify: {', '.join(sorted(disallowed))}",
            )
    else:
        if str(staff_member.get("role") or "").strip().lower() == "admin" and not is_admin_user(current_user):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins can modify Admin accounts")
        if staff_in.role is not None and staff_in.role.strip().lower() == "admin" and not is_admin_user(current_user):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins can assign Admin role")
        if staff_in.permissions is not None and not is_admin_user(current_user):
            if not await check_any_permission(current_user, ("Edit Permissions",), db):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Only Admins or Edit Permissions holders can modify custom permissions",
                )

    updates: Dict[str, Any] = {}
    if "email" in update_data:
        clean_email = (update_data.pop("email") or "").strip().lower()
        if clean_email:
            dup = await find_one_doc(
                db,
                COLL_STAFF,
                {"id": {"$ne": staff_id}, "email": ci_exact_regex(clean_email)},
                entity="staff account",
            )
            if dup:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Another staff account with email '{clean_email}' already exists.",
                )
        updates["email"] = clean_email or None

    if "password" in update_data:
        new_pw = (update_data.pop("password") or "").strip()
        if new_pw:
            updates["password"] = hash_password(new_pw)
            updates["encrypted_password"] = encrypt_password_for_admin(new_pw)

    field_aliases = {
        "joinDate": "join_date",
        "baseSalary": "base_salary",
        "officeStartTime": "office_start_time",
        "officeEndTime": "office_end_time",
        "avatarUrl": "avatar_url",
    }
    for k, v in update_data.items():
        updates[field_aliases.get(k, k)] = v

    updated = await update_doc(db, COLL_STAFF, {"id": staff_id}, updates, entity="staff account")
    await invalidate_cache(CACHE_KEY)
    return _serialize_staff(updated)


@router.get("/{staff_id}/reveal-password")
async def reveal_staff_password(
    staff_id: str,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    if str(getattr(current_user, "role", "") or "").strip().lower() != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins can view staff passwords")

    staff_member = await find_one_doc(db, COLL_STAFF, {"id": staff_id}, entity="staff account")
    if not staff_member:
        raise HTTPException(status_code=404, detail="Staff member not found")

    revealed = None
    stored = str(staff_member.get("password") or "").strip()
    if stored and not stored.startswith(PBKDF2_PREFIX):
        revealed = stored
    else:
        candidate = decrypt_password_for_admin(staff_member.get("encrypted_password"))
        if candidate and verify_password(candidate, stored)[0]:
            revealed = candidate

    return {
        "id": staff_member["id"],
        "password": revealed,
        "canReveal": bool(revealed),
    }


@router.delete("/{staff_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_staff(
    staff_id: str,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(require_permission("Delete Staff")),
):
    if staff_id == current_user.id:
        raise HTTPException(status_code=400, detail="Cannot delete your own account")
    staff_member = await find_one_doc(db, COLL_STAFF, {"id": staff_id}, entity="staff account")
    if not staff_member:
        raise HTTPException(status_code=404, detail="Staff member not found")
    if str(staff_member.get("role") or "").strip().lower() == "admin" and not is_admin_user(current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins can delete Admin accounts")
    await delete_doc(db, COLL_STAFF, {"id": staff_id}, entity="staff account")
    await invalidate_cache(CACHE_KEY)
