import asyncio
import time
import uuid
from datetime import date as dt_date, datetime, time as dt_time, timedelta, timezone
from typing import List, Optional, Set, Tuple
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.database import get_db
from app.db_utils import commit_with_handling, run_with_db_retry
from app.inactivity import mark_staff_active
from app.models.attendance import Attendance
from app.models.holiday import Holiday, WorkingSunday
from app.models.leave import LeaveRequest
from app.models.payroll import PayrollRecord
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
_IST = timezone(timedelta(hours=5, minutes=30))
_AUTO_ABSENT_COOLDOWN_SEC = 60.0
_last_auto_absent_sync_at: float = 0.0
_auto_absent_lock = asyncio.Lock()


def _parse_iso_date(raw: Optional[str]) -> Optional[dt_date]:
    if not raw:
        return None
    text = str(raw).strip()[:10]
    try:
        return dt_date.fromisoformat(text)
    except ValueError:
        return None


def _parse_hhmm_time(raw: Optional[str], default: dt_time = dt_time(18, 0)) -> dt_time:
    if not raw:
        return default
    text = str(raw).strip()
    try:
        parts = text.split(":")
        hour = int(parts[0])
        minute = int(parts[1]) if len(parts) > 1 else 0
        if 0 <= hour <= 23 and 0 <= minute <= 59:
            return dt_time(hour, minute)
    except (ValueError, IndexError):
        pass
    return default


def _expand_date_range(from_str: Optional[str], to_str: Optional[str]) -> List[str]:
    start = _parse_iso_date(from_str)
    if not start:
        return []
    end = _parse_iso_date(to_str) or start
    if end < start:
        return [start.isoformat()]
    dates: List[str] = []
    cur = start
    while cur <= end:
        dates.append(cur.isoformat())
        cur += timedelta(days=1)
    return dates


async def sync_auto_absent_records(
    db: AsyncSession,
    *,
    force: bool = False,
    now_ist: Optional[datetime] = None,
) -> int:
    """
    Mark missed working days as Absent when staff did not punch in and did not apply for leave.
    Checks the past 7 days plus today (once past each staff member's shift end time).
    """
    global _last_auto_absent_sync_at

    now_monotonic = time.monotonic()
    if not force and (now_monotonic - _last_auto_absent_sync_at) < _AUTO_ABSENT_COOLDOWN_SEC:
        return 0

    async with _auto_absent_lock:
        now_monotonic = time.monotonic()
        if not force and (now_monotonic - _last_auto_absent_sync_at) < _AUTO_ABSENT_COOLDOWN_SEC:
            return 0

        current_ist = now_ist or datetime.now(_IST)
        today_ist = current_ist.date()
        lookback_start = today_ist - timedelta(days=7)
        start_str = lookback_start.isoformat()
        end_str = today_ist.isoformat()
        touched_months = {lookback_start.strftime("%Y-%m"), today_ist.strftime("%Y-%m")}

        staff_res = await db.execute(select(Staff))
        all_staff = staff_res.scalars().all()
        eligible_staff = [
            s
            for s in all_staff
            if (s.status or "Active").strip().lower() != "inactive"
            and (s.role or "Employee").strip().lower() != "admin"
        ]
        if not eligible_staff:
            _last_auto_absent_sync_at = time.monotonic()
            return 0

        hol_res = await db.execute(
            select(Holiday.date).where(Holiday.date >= start_str, Holiday.date <= end_str)
        )
        holiday_dates: Set[str] = {row[0][:10] for row in hol_res.all() if row[0]}

        ws_res = await db.execute(
            select(WorkingSunday.date).where(
                WorkingSunday.date >= start_str, WorkingSunday.date <= end_str
            )
        )
        working_sunday_dates: Set[str] = {row[0][:10] for row in ws_res.all() if row[0]}

        leave_res = await db.execute(
            select(LeaveRequest).where(LeaveRequest.status.in_(["Pending", "Approved"]))
        )
        applied_leave_keys: Set[Tuple[str, str]] = set()
        for req in leave_res.scalars().all():
            if not req.staff_id:
                continue
            for d_str in _expand_date_range(req.from_date, req.to_date):
                if start_str <= d_str <= end_str:
                    applied_leave_keys.add((req.staff_id, d_str))

        att_res = await db.execute(
            select(Attendance).where(Attendance.date >= start_str, Attendance.date <= end_str)
        )
        existing_by_id: Set[Tuple[str, str]] = set()
        existing_by_name: Set[Tuple[str, str]] = set()
        for rec in att_res.scalars().all():
            rec_date = (rec.date or "")[:10]
            if not rec_date:
                continue
            if rec.staff_id:
                existing_by_id.add((rec.staff_id, rec_date))
            if rec.staff_name:
                existing_by_name.add((rec.staff_name.strip().lower(), rec_date))

        pay_res = await db.execute(
            select(PayrollRecord.staff_id, PayrollRecord.month).where(
                PayrollRecord.status == "Paid",
                PayrollRecord.month.in_(list(touched_months)),
            )
        )
        paid_payroll_keys: Set[Tuple[str, str]] = {
            (row[0], row[1]) for row in pay_res.all() if row[0] and row[1]
        }

        to_insert: List[Attendance] = []
        current_time = current_ist.time()

        for emp in eligible_staff:
            emp_join = _parse_iso_date(emp.join_date)
            emp_created = None
            if getattr(emp, "created_at", None) is not None:
                created_dt = emp.created_at
                if created_dt.tzinfo is None:
                    created_dt = created_dt.replace(tzinfo=timezone.utc)
                emp_created = created_dt.astimezone(_IST).date()

            emp_start = lookback_start
            if emp_join and emp_join > emp_start:
                emp_start = emp_join
            if emp_created and emp_created > emp_start:
                emp_start = emp_created

            shift_end = _parse_hhmm_time(emp.office_end_time, dt_time(18, 0))
            emp_name_key = (emp.name or "").strip().lower()

            cur_date = emp_start
            while cur_date <= today_ist:
                d_str = cur_date.isoformat()
                if d_str in holiday_dates:
                    cur_date += timedelta(days=1)
                    continue
                if cur_date.weekday() == 6 and d_str not in working_sunday_dates:
                    cur_date += timedelta(days=1)
                    continue
                if cur_date == today_ist and current_time < shift_end:
                    cur_date += timedelta(days=1)
                    continue
                if (emp.id, d_str[:7]) in paid_payroll_keys:
                    cur_date += timedelta(days=1)
                    continue
                if (emp.id, d_str) in applied_leave_keys:
                    cur_date += timedelta(days=1)
                    continue
                if (emp.id, d_str) in existing_by_id or (emp_name_key and (emp_name_key, d_str) in existing_by_name):
                    cur_date += timedelta(days=1)
                    continue

                to_insert.append(
                    Attendance(
                        id=f"att-abs-{uuid.uuid4().hex[:8]}",
                        staff_id=emp.id,
                        staff_name=emp.name,
                        date=d_str,
                        check_in="",
                        check_out="",
                        work_hours=0.0,
                        overtime_hours=0.0,
                        status="Absent",
                        location=None,
                        punches=[],
                        is_late=False,
                        late_minutes=0,
                        penalty_amount=0.0,
                        warning_note="Auto-marked absent (no punch or leave)",
                    )
                )
                existing_by_id.add((emp.id, d_str))
                cur_date += timedelta(days=1)

        if to_insert:
            db.add_all(to_insert)
            await db.commit()
            await invalidate_cache(CACHE_KEY_ATT)

        _last_auto_absent_sync_at = time.monotonic()
        return len(to_insert)


@router.get("", response_model=List[AttendanceOut])
async def get_attendance_records(
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user)
):
    try:
        await sync_auto_absent_records(db)
    except Exception:
        await db.rollback()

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
    if created and created.get("staff_id") and isinstance(created.get("punches"), list) and any(
        isinstance(p, dict) and not p.get("out") for p in created["punches"]
    ):
        await mark_staff_active(str(created["staff_id"]), force_persist=True)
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
    if att.staff_id and isinstance(att.punches, list) and any(
        isinstance(p, dict) and not p.get("out") for p in att.punches
    ):
        await mark_staff_active(str(att.staff_id), force_persist=True)
    return att


class HeartbeatPayload(BaseModel):
    idle_sec: Optional[float] = None


@router.post("/heartbeat")
async def record_activity_heartbeat(
    payload: Optional[HeartbeatPayload] = None,
    current_user: Staff = Depends(get_current_user),
):
    idle_val = payload.idle_sec if payload else None
    await mark_staff_active(str(current_user.id), idle_sec=idle_val, from_heartbeat=True)
    return {"status": "ok"}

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
