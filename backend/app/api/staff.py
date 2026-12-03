import uuid
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from app.database import get_db
from app.db_utils import commit_with_handling, run_with_db_retry
from app.models.staff import Staff
from app.schemas.staff import StaffCreate, StaffUpdate, StaffOut
from app.cache import invalidate_cache
from app.security import hash_password, verify_password, encrypt_password_for_admin, decrypt_password_for_admin, PBKDF2_PREFIX
from app.api.deps import get_current_user, require_permission, check_any_permission, is_admin_user, is_admin_or_manager

router = APIRouter(prefix="/staff", tags=["Staff"])
CACHE_KEY = "cache:staff:all"

def _serialize_staff(s: Staff, redact_sensitive: bool = False) -> dict:
    if redact_sensitive:
        return {
            "id": s.id,
            "name": s.name,
            "role": s.role,
            "email": s.email,
            "phone": s.phone,
            "department": getattr(s, "department", None),
            "address": getattr(s, "address", None),
            "avatarUrl": getattr(s, "avatar_url", None),
            "avatar_url": getattr(s, "avatar_url", None),
            "status": s.status,
            "joinDate": s.join_date,
            "baseSalary": 0.0,
            "hasPassword": False,
            "canRevealPassword": False,
            "permissions": None,
            "officeStartTime": s.office_start_time,
            "office_start_time": s.office_start_time,
            "officeEndTime": s.office_end_time,
            "office_end_time": s.office_end_time
        }
    has_pw = bool(s.password and s.password.strip())
    has_encrypted = bool(getattr(s, "encrypted_password", None) and str(s.encrypted_password).strip())
    is_legacy_plain = has_pw and not str(s.password).strip().startswith(PBKDF2_PREFIX)
    return {
        "id": s.id,
        "name": s.name,
        "role": s.role,
        "email": s.email,
        "phone": s.phone,
        "department": getattr(s, "department", None),
        "address": getattr(s, "address", None),
        "avatarUrl": getattr(s, "avatar_url", None),
        "avatar_url": getattr(s, "avatar_url", None),
        "status": s.status,
        "joinDate": s.join_date,
        "baseSalary": s.base_salary,
        "hasPassword": has_pw,
        "canRevealPassword": has_encrypted or is_legacy_plain,
        "permissions": s.permissions,
        "officeStartTime": s.office_start_time,
        "office_start_time": s.office_start_time,
        "officeEndTime": s.office_end_time,
        "office_end_time": s.office_end_time
    }

@router.get("", response_model=List[StaffOut])
async def get_staff(
    skip: int = 0,
    limit: int = 1000,
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user)
):
    can_view_sensitive = is_admin_or_manager(current_user) or await check_any_permission(
        current_user,
        ("View Staff", "Create/Edit Staff", "View Payroll", "Manage Payroll", "Evaluate Employee of the Month"),
        db,
    )
    result = await db.execute(select(Staff).offset(skip).limit(limit))
    staff_members = result.scalars().all()
    return [
        _serialize_staff(s, redact_sensitive=(not can_view_sensitive and s.id != current_user.id))
        for s in staff_members
    ]

@router.post("", response_model=StaffOut, status_code=status.HTTP_201_CREATED)
async def create_staff(
    staff_in: StaffCreate,
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(require_permission("Create/Edit Staff"))
):
    target_role = (staff_in.role or "Employee").strip() or "Employee"
    if target_role.lower() == "admin" and not is_admin_user(current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins can create Admin accounts")
    if staff_in.permissions is not None and not is_admin_user(current_user):
        if not await check_any_permission(current_user, ("Edit Permissions",), db):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins or Edit Permissions holders can set custom permissions")

    clean_email = (staff_in.email or "").strip().lower()
    staff_id = staff_in.id or f"emp-{uuid.uuid4().hex[:8]}"
    start_time_val = staff_in.officeStartTime or staff_in.office_start_time
    end_time_val = staff_in.officeEndTime or staff_in.office_end_time
    raw_password = (staff_in.password or "").strip()
    if not raw_password:
        raise HTTPException(status_code=400, detail="Password is required when creating a staff account")

    hashed_pw = hash_password(raw_password)
    enc_pw = encrypt_password_for_admin(raw_password)

    async def _insert(session: AsyncSession) -> dict:
        if clean_email:
            dup_res = await session.execute(select(Staff).where(func.lower(func.trim(Staff.email)) == clean_email))
            if dup_res.scalars().first():
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"A staff account with email '{clean_email}' already exists.",
                )
        staff_member = Staff(
            id=staff_id,
            name=staff_in.name,
            role=target_role,
            email=clean_email or None,
            phone=staff_in.phone,
            department=staff_in.department,
            address=staff_in.address,
            avatar_url=staff_in.avatarUrl or staff_in.avatar_url,
            status=staff_in.status or "Active",
            join_date=staff_in.joinDate,
            base_salary=staff_in.baseSalary or 0.0,
            password=hashed_pw,
            encrypted_password=enc_pw,
            permissions=staff_in.permissions,
            office_start_time=start_time_val,
            office_end_time=end_time_val,
        )
        session.add(staff_member)
        await session.commit()
        await session.refresh(staff_member)
        return _serialize_staff(staff_member)

    created = await run_with_db_retry(db, _insert, entity="staff account")
    await invalidate_cache(CACHE_KEY)
    return created


@router.put("/me", response_model=StaffOut)
async def update_my_profile(
    staff_in: StaffUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    result = await db.execute(select(Staff).where(Staff.id == current_user.id))
    staff_member = result.scalar_one_or_none()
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
            dup_res = await db.execute(
                select(Staff).where(Staff.id != current_user.id, func.lower(func.trim(Staff.email)) == clean_email)
            )
            if dup_res.scalars().first():
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Another staff account with email '{clean_email}' already exists.",
                )
        update_data["email"] = clean_email or None
    if "avatarUrl" in update_data:
        staff_member.avatar_url = update_data.pop("avatarUrl")
    if "avatar_url" in update_data:
        staff_member.avatar_url = update_data.pop("avatar_url")

    for field, val in update_data.items():
        setattr(staff_member, field, val)

    await commit_with_handling(db, entity="staff profile", refresh_obj=staff_member)
    await invalidate_cache(CACHE_KEY)
    return _serialize_staff(staff_member)


@router.put("/{staff_id}", response_model=StaffOut)
async def update_staff(
    staff_id: str,
    staff_in: StaffUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user)
):
    can_manage_staff = is_admin_user(current_user) or await check_any_permission(
        current_user, ("Create/Edit Staff",), db
    )
    is_self_update = staff_id == current_user.id
    if not can_manage_staff and not is_self_update:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Permission denied: Create/Edit Staff required")

    result = await db.execute(select(Staff).where(Staff.id == staff_id))
    staff_member = result.scalar_one_or_none()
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
        if (staff_member.role or "").strip().lower() == "admin" and not is_admin_user(current_user):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins can modify Admin accounts")
        if staff_in.role is not None and staff_in.role.strip().lower() == "admin" and not is_admin_user(current_user):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins can assign Admin role")
        if staff_in.permissions is not None and not is_admin_user(current_user):
            if not await check_any_permission(current_user, ("Edit Permissions",), db):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins or Edit Permissions holders can modify custom permissions")
    if "email" in update_data:
        clean_email = (update_data["email"] or "").strip().lower()
        if clean_email:
            dup_res = await db.execute(
                select(Staff).where(Staff.id != staff_id, func.lower(func.trim(Staff.email)) == clean_email)
            )
            if dup_res.scalars().first():
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Another staff account with email '{clean_email}' already exists.",
                )
        update_data["email"] = clean_email or None
    if "password" in update_data:
        new_pw = (update_data.pop("password") or "").strip()
        if new_pw:
            staff_member.password = hash_password(new_pw)
            staff_member.encrypted_password = encrypt_password_for_admin(new_pw)
    if "joinDate" in update_data:
        staff_member.join_date = update_data.pop("joinDate")
    if "baseSalary" in update_data:
        staff_member.base_salary = update_data.pop("baseSalary")
    if "officeStartTime" in update_data:
        staff_member.office_start_time = update_data.pop("officeStartTime")
    if "office_start_time" in update_data:
        staff_member.office_start_time = update_data.pop("office_start_time")
    if "officeEndTime" in update_data:
        staff_member.office_end_time = update_data.pop("officeEndTime")
    if "office_end_time" in update_data:
        staff_member.office_end_time = update_data.pop("office_end_time")
    if "avatarUrl" in update_data:
        staff_member.avatar_url = update_data.pop("avatarUrl")
    if "avatar_url" in update_data:
        staff_member.avatar_url = update_data.pop("avatar_url")
        
    for field, val in update_data.items():
        setattr(staff_member, field, val)
        
    await commit_with_handling(db, entity="staff account", refresh_obj=staff_member)
    await invalidate_cache(CACHE_KEY)
    
    return _serialize_staff(staff_member)

@router.get("/{staff_id}/reveal-password")
async def reveal_staff_password(
    staff_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user)
):
    if (getattr(current_user, "role", "") or "").strip().lower() != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins can view staff passwords")

    result = await db.execute(select(Staff).where(Staff.id == staff_id))
    staff_member = result.scalar_one_or_none()
    if not staff_member:
        raise HTTPException(status_code=404, detail="Staff member not found")

    revealed = None
    stored = (staff_member.password or "").strip()
    if stored and not stored.startswith(PBKDF2_PREFIX):
        # Legacy plaintext password is the source of truth verified by /auth/login
        revealed = stored
    else:
        candidate = decrypt_password_for_admin(getattr(staff_member, "encrypted_password", None))
        if candidate and verify_password(candidate, stored)[0]:
            revealed = candidate

    return {
        "id": staff_member.id,
        "password": revealed,
        "canReveal": bool(revealed)
    }

@router.delete("/{staff_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_staff(
    staff_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(require_permission("Delete Staff"))
):
    if staff_id == current_user.id:
        raise HTTPException(status_code=400, detail="Cannot delete your own account")
    result = await db.execute(select(Staff).where(Staff.id == staff_id))
    staff_member = result.scalar_one_or_none()
    if not staff_member:
        raise HTTPException(status_code=404, detail="Staff member not found")
    if (staff_member.role or "").strip().lower() == "admin" and not is_admin_user(current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins can delete Admin accounts")
    await db.delete(staff_member)
    await commit_with_handling(db, entity="staff account", conflict_status=409)
    await invalidate_cache(CACHE_KEY)
