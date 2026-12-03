import uuid
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.database import get_db
from app.db_utils import commit_with_handling, run_with_db_retry
from app.models.attendance import Attendance
from app.schemas.attendance import AttendanceCreate, AttendanceUpdate, AttendanceOut

from app.cache import get_cache, set_cache, invalidate_cache
from app.api.deps import (
    get_current_user,
    check_any_permission,
    is_admin_or_manager,
    is_admin_user,
    enforce_access_restrictions,
)
from app.models.staff import Staff

router = APIRouter(prefix="/attendance", tags=["Attendance"])
CACHE_KEY_ATT = "cache:attendance"

@router.get("", response_model=List[AttendanceOut])
async def get_attendance_records(
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user)
):
    user_role = (current_user.role or "Employee").lower()
    cache_id = f"{CACHE_KEY_ATT}:{user_role}:{current_user.id}"
    cached = await get_cache(cache_id)
    if cached is not None:
        return cached

    if user_role in ["admin", "manager"]:
        result = await db.execute(select(Attendance))
    else:
        result = await db.execute(
            select(Attendance).where(
                (Attendance.staff_id == current_user.id) | (Attendance.staff_name == current_user.name)
            )
        )
    records = result.scalars().all()
    records_dict = [AttendanceOut.model_validate(r).model_dump() for r in records]
    await set_cache(cache_id, records_dict, expire_seconds=60)
    return records

@router.post("", response_model=AttendanceOut, status_code=status.HTTP_201_CREATED)
async def create_attendance(
    att_in: AttendanceCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user)
):
    can_manage_all = is_admin_or_manager(current_user) or await check_any_permission(
        current_user, ("Manage Payroll", "Approve/Reject Leaves"), db
    )
    if not can_manage_all:
        if not await check_any_permission(current_user, ("Punch In/Out",), db):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Permission denied: Punch In/Out required")
        if att_in.staff_id and att_in.staff_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot record attendance for another user")

    # Enforce IP/Time/Geo PIN restrictions on employee punch-ins (and manager self punch-ins via Header/Jobs)
    if not can_manage_all or (att_in.is_punch and not is_admin_user(current_user)):
        await enforce_access_restrictions(
            request,
            current_user,
            db,
            pincode=att_in.pincode,
            check_time=True,
            check_geo=True,
            action_label="punch in",
        )

    att_id = att_in.id or f"att-{uuid.uuid4().hex[:8]}"

    async def _insert(session: AsyncSession) -> dict:
        att = Attendance(
            id=att_id,
            staff_id=att_in.staff_id if can_manage_all else current_user.id,
            staff_name=att_in.staff_name if can_manage_all else current_user.name,
            date=att_in.date,
            check_in=att_in.check_in,
            check_out=att_in.check_out,
            work_hours=att_in.work_hours or 0.0,
            overtime_hours=att_in.overtime_hours or 0.0,
            status=att_in.status or "Present",
            location=att_in.location,
            punches=att_in.punches,
            is_late=att_in.is_late or False,
            late_minutes=att_in.late_minutes or 0,
            penalty_amount=att_in.penalty_amount or 0.0,
            warning_note=att_in.warning_note,
        )
        session.add(att)
        await session.commit()
        await session.refresh(att)
        return AttendanceOut.model_validate(att).model_dump()

    created = await run_with_db_retry(db, _insert, entity="attendance record")
    await invalidate_cache(CACHE_KEY_ATT)
    return created

@router.put("/{att_id}", response_model=AttendanceOut)
async def update_attendance(
    att_id: str,
    att_in: AttendanceUpdate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user)
):
    result = await db.execute(select(Attendance).where(Attendance.id == att_id))
    att = result.scalar_one_or_none()
    if not att:
        raise HTTPException(status_code=404, detail="Attendance record not found")

    can_manage_all = is_admin_or_manager(current_user) or await check_any_permission(
        current_user, ("Manage Payroll", "Approve/Reject Leaves"), db
    )
    if not can_manage_all:
        if att.staff_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot modify another user's attendance")
        if not await check_any_permission(current_user, ("Punch In/Out",), db):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Permission denied")

    if not can_manage_all or (att_in.is_punch and not is_admin_user(current_user)):
        existing_punches = getattr(att, "punches", None) or []
        new_punches = att_in.punches if att_in.punches is not None else []
        prev_open = sum(1 for p in existing_punches if isinstance(p, dict) and not p.get("out"))
        next_open = sum(1 for p in new_punches if isinstance(p, dict) and not p.get("out"))
        # New shift/punch-in opened if open punch count increased or total punches grew with an open entry
        is_new_punch_in = (next_open > prev_open) or (len(new_punches) > len(existing_punches) and next_open > 0)
        await enforce_access_restrictions(
            request,
            current_user,
            db,
            pincode=att_in.pincode,
            check_time=is_new_punch_in,
            check_geo=is_new_punch_in,
            action_label="punch in" if is_new_punch_in else "update attendance",
        )

    updates = att_in.model_dump(exclude_unset=True, exclude={"pincode", "is_punch"})
    if not can_manage_all:
        # Employees cannot waive their own late flag/penalty or overwrite status to Holiday/Leave
        allowed_emp_fields = {"check_in", "check_out", "work_hours", "overtime_hours", "punches", "status"}
        for field, val in updates.items():
            if field not in allowed_emp_fields:
                continue
            if field == "status" and val in ("Holiday", "Leave"):
                continue
            setattr(att, field, val)
    else:
        for field, val in updates.items():
            setattr(att, field, val)
        
    await commit_with_handling(db, entity="attendance record", refresh_obj=att)
    await invalidate_cache(CACHE_KEY_ATT)
    return att

@router.delete("/{att_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_attendance(
    att_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user)
):
    if not is_admin_or_manager(current_user) and not await check_any_permission(current_user, ("Manage Payroll",), db):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins or Managers can delete attendance records")
    result = await db.execute(select(Attendance).where(Attendance.id == att_id))
    att = result.scalar_one_or_none()
    if not att:
        raise HTTPException(status_code=404, detail="Attendance record not found")
    await db.delete(att)
    await commit_with_handling(db, entity="attendance record", conflict_status=409)
    await invalidate_cache(CACHE_KEY_ATT)
