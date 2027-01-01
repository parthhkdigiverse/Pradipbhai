import asyncio
import time
import uuid
from datetime import date as dt_date, datetime, time as dt_time, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from pymongo.asynchronous.database import AsyncDatabase

from app.database import (
    COLL_ATTENDANCE,
    COLL_FIELD_DUTIES,
    COLL_HOLIDAYS,
    COLL_LEAVE_REQUESTS,
    COLL_PAYROLL,
    COLL_STAFF,
    COLL_WORKING_SUNDAYS,
    get_db,
)
from app.sync_state import bump_sync_version
from app.db_utils import (
    ci_exact_regex,
    delete_doc,
    find_all_docs,
    find_one_doc,
    insert_doc,
    run_mongo_op,
    update_doc,
    utc_now,
)
from app.inactivity import (
    _parse_ist_timestamp,
    acquire_sweep_or_punch_lock,
    close_open_attendance_session,
    mark_staff_active,
    release_sweep_or_punch_lock,
    resolve_forgotten_punch_end_ts,
)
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
    db: AsyncDatabase,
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

        all_staff = await find_all_docs(db, COLL_STAFF, entity="staff")
        eligible_staff = [
            s
            for s in all_staff
            if str(s.get("status") or "Active").strip().lower() != "inactive"
            and str(s.get("role") or "Employee").strip().lower() != "admin"
        ]
        if not eligible_staff:
            _last_auto_absent_sync_at = time.monotonic()
            return 0

        holidays = await find_all_docs(
            db,
            COLL_HOLIDAYS,
            {"date": {"$gte": start_str, "$lte": end_str}},
            entity="holidays",
        )
        holiday_dates: Set[str] = {h["date"][:10] for h in holidays if h.get("date")}

        working_sundays = await find_all_docs(
            db,
            COLL_WORKING_SUNDAYS,
            {"date": {"$gte": start_str, "$lte": end_str}},
            entity="working sundays",
        )
        working_sunday_dates: Set[str] = {ws["date"][:10] for ws in working_sundays if ws.get("date")}

        leave_reqs = await find_all_docs(
            db,
            COLL_LEAVE_REQUESTS,
            {"status": {"$in": ["Pending", "Approved"]}},
            entity="leave requests",
        )
        applied_leave_keys: Set[Tuple[str, str]] = set()
        for req in leave_reqs:
            sid = req.get("staff_id")
            if not sid:
                continue
            for d_str in _expand_date_range(req.get("from_date"), req.get("to_date")):
                if start_str <= d_str <= end_str:
                    applied_leave_keys.add((sid, d_str))

        att_records = await find_all_docs(
            db,
            COLL_ATTENDANCE,
            {"date": {"$gte": start_str, "$lte": end_str}},
            entity="attendance",
        )
        existing_by_id: Set[Tuple[str, str]] = set()
        existing_by_name: Set[Tuple[str, str]] = set()
        for rec in att_records:
            rec_date = str(rec.get("date") or "")[:10]
            if not rec_date:
                continue
            if rec.get("staff_id"):
                existing_by_id.add((rec["staff_id"], rec_date))
            if rec.get("staff_name"):
                existing_by_name.add((str(rec["staff_name"]).strip().lower(), rec_date))

        pay_records = await find_all_docs(
            db,
            COLL_PAYROLL,
            {"status": "Paid", "month": {"$in": list(touched_months)}},
            entity="payroll",
        )
        paid_payroll_keys: Set[Tuple[str, str]] = {
            (p["staff_id"], p["month"]) for p in pay_records if p.get("staff_id") and p.get("month")
        }

        to_insert: List[Dict[str, Any]] = []
        current_time = current_ist.time()
        now_utc = utc_now()

        for emp in eligible_staff:
            emp_join = _parse_iso_date(emp.get("join_date"))
            emp_created = None
            created_dt = emp.get("created_at")
            if isinstance(created_dt, datetime):
                if created_dt.tzinfo is None:
                    created_dt = created_dt.replace(tzinfo=timezone.utc)
                emp_created = created_dt.astimezone(_IST).date()

            emp_start = lookback_start
            if emp_join and emp_join > emp_start:
                emp_start = emp_join
            if emp_created and emp_created > emp_start:
                emp_start = emp_created

            shift_end = _parse_hhmm_time(emp.get("office_end_time"), dt_time(18, 0))
            emp_id = emp["id"]
            emp_name = emp.get("name") or ""
            emp_name_key = emp_name.strip().lower()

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
                if (emp_id, d_str[:7]) in paid_payroll_keys:
                    cur_date += timedelta(days=1)
                    continue
                if (emp_id, d_str) in applied_leave_keys:
                    cur_date += timedelta(days=1)
                    continue
                if (emp_id, d_str) in existing_by_id or (emp_name_key and (emp_name_key, d_str) in existing_by_name):
                    cur_date += timedelta(days=1)
                    continue

                att_id = f"att-abs-{uuid.uuid4().hex[:8]}"
                to_insert.append(
                    {
                        "_id": att_id,
                        "id": att_id,
                        "staff_id": emp_id,
                        "staff_name": emp_name,
                        "date": d_str,
                        "check_in": "",
                        "check_out": "",
                        "work_hours": 0.0,
                        "overtime_hours": 0.0,
                        "status": "Absent",
                        "location": None,
                        "punches": [],
                        "is_late": False,
                        "late_minutes": 0,
                        "penalty_amount": 0.0,
                        "warning_note": "Auto-marked absent (no punch or leave)",
                        "created_at": now_utc,
                    }
                )
                existing_by_id.add((emp_id, d_str))
                cur_date += timedelta(days=1)

        if to_insert:
            await run_mongo_op(
                lambda: db[COLL_ATTENDANCE].insert_many(to_insert),
                entity="attendance auto-absent",
            )
            await invalidate_cache(CACHE_KEY_ATT)

        _last_auto_absent_sync_at = time.monotonic()
        return len(to_insert)


@router.get("", response_model=List[AttendanceOut])
async def get_attendance_records(
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    try:
        await sync_auto_absent_records(db)
    except Exception:
        pass

    user_role = (current_user.role or "Employee").lower()
    cache_id = f"{CACHE_KEY_ATT}:{user_role}:{current_user.id}"
    cached = await get_cache(cache_id)
    if cached is not None:
        return cached

    if user_role in ["admin", "manager"]:
        records = await find_all_docs(db, COLL_ATTENDANCE, entity="attendance")
    else:
        records = await find_all_docs(
            db,
            COLL_ATTENDANCE,
            {"$or": [{"staff_id": current_user.id}, {"staff_name": current_user.name}]},
            entity="attendance",
        )
    records_dict = [AttendanceOut.model_validate(r).model_dump() for r in records]
    await set_cache(cache_id, records_dict, expire_seconds=60)
    return records_dict


@router.post("", response_model=AttendanceOut, status_code=status.HTTP_201_CREATED)
async def create_attendance(
    att_in: AttendanceCreate,
    request: Request,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    can_manage_all = is_admin_or_manager(current_user) or await check_any_permission(
        current_user, ("Manage Payroll", "Approve/Reject Leaves"), db
    )
    if not can_manage_all:
        if not await check_any_permission(current_user, ("Punch In/Out",), db):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Permission denied: Punch In/Out required")
        if att_in.staff_id and att_in.staff_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot record attendance for another user")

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
    doc = {
        "id": att_id,
        "staff_id": att_in.staff_id if can_manage_all else current_user.id,
        "staff_name": att_in.staff_name if can_manage_all else current_user.name,
        "date": att_in.date,
        "check_in": att_in.check_in,
        "check_out": att_in.check_out,
        "work_hours": att_in.work_hours or 0.0,
        "overtime_hours": att_in.overtime_hours or 0.0,
        "status": att_in.status or "Present",
        "location": att_in.location,
        "punches": att_in.punches,
        "is_late": att_in.is_late or False,
        "late_minutes": att_in.late_minutes or 0,
        "penalty_amount": att_in.penalty_amount or 0.0,
        "warning_note": att_in.warning_note,
        "created_at": utc_now(),
    }
    created = await insert_doc(db, COLL_ATTENDANCE, doc, entity="attendance record")
    await invalidate_cache(CACHE_KEY_ATT)
    if created.get("staff_id") and isinstance(created.get("punches"), list) and any(
        isinstance(p, dict) and not p.get("out") for p in created["punches"]
    ):
        await mark_staff_active(str(created["staff_id"]), force_persist=True)
    return AttendanceOut.model_validate(created).model_dump()


@router.put("/{att_id}", response_model=AttendanceOut)
async def update_attendance(
    att_id: str,
    att_in: AttendanceUpdate,
    request: Request,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    att = await find_one_doc(db, COLL_ATTENDANCE, {"id": att_id}, entity="attendance record")
    if not att:
        raise HTTPException(status_code=404, detail="Attendance record not found")

    can_manage_all = is_admin_or_manager(current_user) or await check_any_permission(
        current_user, ("Manage Payroll", "Approve/Reject Leaves"), db
    )
    if not can_manage_all:
        if att.get("staff_id") != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot modify another user's attendance")
        if not await check_any_permission(current_user, ("Punch In/Out",), db):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Permission denied")

    if not can_manage_all or (att_in.is_punch and not is_admin_user(current_user)):
        existing_punches = att.get("punches") or []
        new_punches = att_in.punches if att_in.punches is not None else []
        prev_open = sum(1 for p in existing_punches if isinstance(p, dict) and not p.get("out"))
        next_open = sum(1 for p in new_punches if isinstance(p, dict) and not p.get("out"))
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

    raw_updates = att_in.model_dump(exclude_unset=True, exclude={"pincode", "is_punch"})
    updates: Dict[str, Any] = {}
    if not can_manage_all:
        allowed_emp_fields = {"check_in", "check_out", "work_hours", "overtime_hours", "punches", "status"}
        for field, val in raw_updates.items():
            if field not in allowed_emp_fields:
                continue
            if field == "status" and val in ("Holiday", "Leave"):
                continue
            updates[field] = val
    else:
        updates = raw_updates

    updated = await update_doc(db, COLL_ATTENDANCE, {"id": att_id}, updates, entity="attendance record")
    await invalidate_cache(CACHE_KEY_ATT)
    if updated and updated.get("staff_id") and isinstance(updated.get("punches"), list) and any(
        isinstance(p, dict) and not p.get("out") for p in updated["punches"]
    ):
        await mark_staff_active(str(updated["staff_id"]), force_persist=True)
    return AttendanceOut.model_validate(updated).model_dump()


class HeartbeatPayload(BaseModel):
    idle_sec: Optional[float] = None


class AutoPunchOutPayload(BaseModel):
    end_time_ms: Optional[float] = None
    reason: Optional[str] = "inactivity_timeout"


@router.post("/heartbeat")
async def record_activity_heartbeat(
    payload: Optional[HeartbeatPayload] = None,
    current_user: Staff = Depends(get_current_user),
):
    if is_admin_user(current_user):
        return {"status": "ok"}
    idle_val = payload.idle_sec if payload else None
    await mark_staff_active(str(current_user.id), idle_sec=idle_val, from_heartbeat=True)
    return {"status": "ok"}


@router.post("/auto-punch-out")
async def client_auto_punch_out(
    payload: Optional[AutoPunchOutPayload] = None,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    """
    Atomically close the caller's open attendance session, pause any active job,
    record one deduplicated WorkLog, and sync Daily Progress. Safe against races
    with the server sweep via per-staff advisory locking.
    """
    staff_id = str(current_user.id)
    reason = (payload.reason if payload and payload.reason else "inactivity_timeout").strip()
    desc_map = {
        "inactivity_timeout": "Auto punch-out (inactivity timeout)",
        "max_hours_limit": "Auto punch-out (exceeded consecutive hours limit)",
        "end_time_restriction": "Auto punch-out (shift end time restriction)",
    }
    worklog_desc = desc_map.get(reason, "Auto punch-out (inactivity timeout)")

    now_sec = time.time()
    end_ts = now_sec
    if payload and payload.end_time_ms is not None:
        try:
            candidate = float(payload.end_time_ms) / 1000.0
            if 0 < candidate <= now_sec + 60.0:
                end_ts = min(now_sec, candidate)
        except (TypeError, ValueError):
            end_ts = now_sec

    emp_lock_r, emp_lock_f = await acquire_sweep_or_punch_lock(staff_id, wait_timeout_sec=6.0)
    if emp_lock_r is None and emp_lock_f is None:
        # Lock could not be obtained cleanly; check if the other holder already closed attendance, never run unlocked
        remaining_open = await find_all_docs(
            db,
            COLL_ATTENDANCE,
            {
                "staff_id": staff_id,
                "status": {"$nin": ["Absent", "Leave", "Holiday"]},
                "punches": {"$elemMatch": {"$or": [{"out": ""}, {"out": None}, {"out": {"$exists": False}}]}},
            },
            entity="attendance",
        )
        if not remaining_open:
            return {"status": "ok", "closed": False, "already_closed": True, "check_out": None}
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Punch-out is already in progress. Please retry in a moment.",
        )

    try:
        open_atts = await find_all_docs(
            db,
            COLL_ATTENDANCE,
            {
                "staff_id": staff_id,
                "status": {"$nin": ["Absent", "Leave", "Holiday"]},
                "punches": {"$elemMatch": {"$or": [{"out": ""}, {"out": None}, {"out": {"$exists": False}}]}},
            },
            entity="attendance",
        )
        if not open_atts:
            return {"status": "ok", "closed": False, "already_closed": True, "check_out": None}

        all_field_duties = await find_all_docs(db, COLL_FIELD_DUTIES, entity="field duties")
        field_duties_map: Dict[str, dict] = {
            str(fd["id"]): fd for fd in all_field_duties if isinstance(fd, dict) and fd.get("id")
        }
        emp_doc = await find_one_doc(db, COLL_STAFF, {"id": staff_id}, entity="staff") or {
            "id": staff_id,
            "name": getattr(current_user, "name", ""),
            "role": getattr(current_user, "role", "Employee"),
        }

        closed_any = False
        jobs_updated = False
        dp_updated = False
        last_check_out = None
        open_atts.sort(key=lambda a: str(a.get("date") or ""), reverse=True)
        today_ist_date = datetime.now(_IST).date()

        # Only close the newest open record at client `end_ts` (if within today/yesterday);
        # any older forgotten open punches must be bounded to their own calendar date instead of `now`.
        for idx, att in enumerate(open_atts):
            att_date = str(att.get("date") or today_ist_date.isoformat()).strip()[:10]
            try:
                day_age = (today_ist_date - dt_date.fromisoformat(att_date)).days
            except ValueError:
                day_age = 0

            punches = att.get("punches") or []
            open_list = [p for p in punches if isinstance(p, dict) and not p.get("out")]
            first_open_in = (open_list[-1].get("in") if open_list else None) or att.get("check_in") or "09:00"
            att_in_ts = _parse_ist_timestamp(att_date, first_open_in, end_ts)

            is_old_backlog = idx > 0 or day_age >= 2
            if is_old_backlog:
                row_end_ts = resolve_forgotten_punch_end_ts(emp_doc, att_date, att_in_ts, now_sec)
                row_desc = "Auto punch-out by server (forgotten earlier shift cleanup)"
            else:
                row_end_ts = end_ts
                row_desc = worklog_desc

            res = await close_open_attendance_session(
                db,
                att,
                emp_doc,
                end_ts=row_end_ts,
                worklog_description=row_desc,
                field_duties_map=field_duties_map,
            )
            if res["closed"]:
                closed_any = True
                if idx == 0:
                    last_check_out = res["check_out"]
            if res["jobs_updated"]:
                jobs_updated = True
            if res["dp_updated"]:
                dp_updated = True

        if closed_any:
            await invalidate_cache(CACHE_KEY_ATT)
            new_ver = bump_sync_version("attendance")
            if jobs_updated:
                await invalidate_cache("cache:jobs")
                new_ver = bump_sync_version("jobs")
            if dp_updated:
                await invalidate_cache("cache:daily_progress")
                new_ver = bump_sync_version("daily_progress")
            try:
                from app.api.chat import manager
                await manager.broadcast({"type": "data_sync", "version": new_ver, "module": "attendance"})
            except Exception:
                pass

        return {
            "status": "ok",
            "closed": closed_any,
            "already_closed": not closed_any,
            "check_out": last_check_out,
        }
    finally:
        await release_sweep_or_punch_lock(emp_lock_r, emp_lock_f)


@router.delete("/{att_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_attendance(
    att_id: str,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    if not is_admin_or_manager(current_user) and not await check_any_permission(current_user, ("Manage Payroll",), db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Admins or Managers can delete attendance records",
        )
    deleted = await delete_doc(db, COLL_ATTENDANCE, {"id": att_id}, entity="attendance record")
    if not deleted:
        raise HTTPException(status_code=404, detail="Attendance record not found")
    await invalidate_cache(CACHE_KEY_ATT)
