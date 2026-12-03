import uuid
from datetime import date, timedelta
from typing import List, Dict
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.database import get_db
from app.db_utils import commit_with_handling, run_with_db_retry
from app.models.leave import LeaveRequest, LeaveBalance
from app.models.attendance import Attendance
from app.models.staff import Staff
from app.models.holiday import Holiday, WorkingSunday
from app.cache import invalidate_cache
from app.api.deps import get_current_user, require_permission, check_any_permission, is_admin_user, is_admin_or_manager
from app.schemas.leave import (
    LeaveRequestCreate,
    LeaveRequestUpdate,
    LeaveRequestOut,
    LeaveBalanceUpdate,
    LeaveBalanceOut,
)

router = APIRouter(prefix="/leaves", tags=["Leaves"])
CACHE_KEY_ATT = "cache:attendance"


def _expand_leave_dates(from_date: str, to_date: str | None) -> List[str]:
    if not from_date:
        return []
    try:
        start = date.fromisoformat(from_date[:10])
        end = date.fromisoformat((to_date or from_date)[:10])
    except ValueError:
        return [from_date]
    if end < start:
        return [from_date]
    out: List[str] = []
    cur = start
    while cur <= end:
        out.append(cur.isoformat())
        cur += timedelta(days=1)
    return out


def _is_non_working_day(
    date_str: str,
    holiday_dates: set[str],
    working_sunday_dates: set[str],
) -> bool:
    """Return True for company holidays and Sundays unless overridden as a working Sunday."""
    norm = date_str[:10]
    if date_str in holiday_dates or norm in holiday_dates:
        return True
    try:
        parsed = date.fromisoformat(norm)
        if parsed.weekday() == 6 and norm not in working_sunday_dates:
            return True
    except ValueError:
        pass
    return False


def _leave_month_weights(
    from_date: str,
    to_date: str | None,
    days: float | None,
    is_half_day: bool | None,
    holiday_dates: set[str],
    working_sunday_dates: set[str] | None = None,
) -> Dict[str, float]:
    """Allocate leave days across YYYY-MM buckets, excluding company holidays and weekly-off Sundays."""
    dates = _expand_leave_dates(from_date, to_date)
    if not dates:
        return {}
    working_sundays = working_sunday_dates or set()
    half = bool(is_half_day) or (days is not None and float(days) == 0.5)
    weights: Dict[str, float] = {}
    if half:
        d0 = dates[0]
        if not _is_non_working_day(d0, holiday_dates, working_sundays):
            weights[d0[:7]] = weights.get(d0[:7], 0.0) + 0.5
        return weights
    for d in dates:
        if not _is_non_working_day(d, holiday_dates, working_sundays):
            mo = d[:7]
            weights[mo] = weights.get(mo, 0.0) + 1.0
    return weights


async def _cleanup_leave_attendance(db: AsyncSession, staff_id: str, from_date: str, to_date: str | None) -> bool:
    """Remove auto-created Leave/Half Day attendance rows that have no punch data. Returns whether any rows were deleted."""
    dates = _expand_leave_dates(from_date, to_date)
    if not dates:
        return False
    res = await db.execute(
        select(Attendance).where(
            Attendance.staff_id == staff_id,
            Attendance.date.in_(dates),
        )
    )
    removed = False
    for att in res.scalars().all():
        has_punches = bool(att.punches) or bool(att.check_in) or bool(att.check_out)
        is_leave_status = (att.status == "Leave") or str(att.status or "").startswith("Half Day")
        if is_leave_status and not has_punches:
            await db.delete(att)
            removed = True
    return removed


@router.get("/requests", response_model=List[LeaveRequestOut])
async def get_leave_requests(
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user)
):
    can_view_all = is_admin_or_manager(current_user) or await check_any_permission(
        current_user, ("Approve/Reject Leaves", "View Payroll", "Manage Payroll"), db
    )
    if can_view_all:
        result = await db.execute(select(LeaveRequest))
    else:
        result = await db.execute(select(LeaveRequest).where(LeaveRequest.staff_id == current_user.id))
    return result.scalars().all()


@router.post("/requests", response_model=LeaveRequestOut, status_code=status.HTTP_201_CREATED)
async def create_leave_request(
    req_in: LeaveRequestCreate,
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(require_permission("Apply Leave", "Approve/Reject Leaves"))
):
    can_approve = is_admin_or_manager(current_user) or await check_any_permission(current_user, ("Approve/Reject Leaves",), db)
    effective_staff_id = req_in.staff_id if can_approve else current_user.id
    effective_staff_name = req_in.staff_name if can_approve else current_user.name
    effective_status = (req_in.status or "Pending") if can_approve else "Pending"

    req_type = req_in.type or "Casual"

    # Enforce Paid Earned Leave monthly quota (1 day/month by default, scaled by LeaveBalance.earned, no carry forward)
    if req_type == "Earned":
        hol_res = await db.execute(select(Holiday.date))
        holiday_dates = {row[0] for row in hol_res.all() if row[0]}
        ws_res = await db.execute(select(WorkingSunday.date))
        working_sunday_dates = {row[0] for row in ws_res.all() if row[0]}

        bal_res = await db.execute(select(LeaveBalance).where(LeaveBalance.staff_id == effective_staff_id))
        bal = bal_res.scalar_one_or_none()
        earned_quota = float(bal.earned if bal is not None else 12)
        monthly_quota = earned_quota / 12.0

        req_weights = _leave_month_weights(
            req_in.from_date,
            req_in.to_date,
            req_in.days,
            req_in.is_half_day,
            holiday_dates,
            working_sunday_dates,
        )

        existing_earned = await db.execute(
            select(LeaveRequest).where(
                LeaveRequest.staff_id == effective_staff_id,
                LeaveRequest.type == "Earned",
                LeaveRequest.status != "Rejected",
            )
        )
        existing_list = existing_earned.scalars().all()
        used_by_month: Dict[str, float] = {}
        for r in existing_list:
            w = _leave_month_weights(
                r.from_date,
                r.to_date,
                r.days,
                r.is_half_day,
                holiday_dates,
                working_sunday_dates,
            )
            for mo, amt in w.items():
                used_by_month[mo] = used_by_month.get(mo, 0.0) + amt

        for target_month, requested_days in req_weights.items():
            used_days = used_by_month.get(target_month, 0.0)
            if used_days >= monthly_quota or (used_days + requested_days) > monthly_quota:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Paid Earned Leave quota is {monthly_quota:g} day(s) per month (cannot be carry forwarded). "
                        f"Month {target_month} already has {used_days:g} day(s) used or pending. "
                        f"Additional leaves in the same month must be applied as Casual Leave."
                    ),
                )

    req_id = req_in.id or f"leave-{uuid.uuid4().hex[:8]}"

    async def _insert(session: AsyncSession) -> dict:
        leave_req = LeaveRequest(
            id=req_id,
            staff_id=effective_staff_id,
            staff_name=effective_staff_name,
            type=req_type,
            from_date=req_in.from_date,
            to_date=req_in.to_date,
            days=req_in.days or 1.0,
            is_half_day=req_in.is_half_day,
            half_day_session=req_in.half_day_session,
            reason=req_in.reason,
            status=effective_status,
            applied_on=req_in.applied_on,
            reviewed_by=req_in.reviewed_by if can_approve else None,
            review_note=req_in.review_note if can_approve else None,
            reviewed_on=req_in.reviewed_on if can_approve else None,
        )
        session.add(leave_req)
        await session.commit()
        await session.refresh(leave_req)
        return LeaveRequestOut.model_validate(leave_req).model_dump()

    return await run_with_db_retry(db, _insert, entity="leave request")


@router.put("/requests/{req_id}", response_model=LeaveRequestOut)
async def update_leave_request(
    req_id: str,
    req_in: LeaveRequestUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(require_permission("Approve/Reject Leaves"))
):
    result = await db.execute(select(LeaveRequest).where(LeaveRequest.id == req_id))
    leave_req = result.scalar_one_or_none()
    if not leave_req:
        raise HTTPException(status_code=404, detail="Leave request not found")

    if leave_req.staff_id == current_user.id and not is_admin_user(current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot approve or modify your own leave status")

    prev_status = leave_req.status
    updates = req_in.model_dump(exclude_unset=True)
    for field, val in updates.items():
        setattr(leave_req, field, val)

    att_cleaned = False
    if prev_status == "Approved" and leave_req.status in ("Rejected", "Pending"):
        att_cleaned = await _cleanup_leave_attendance(db, leave_req.staff_id, leave_req.from_date, leave_req.to_date)

    await commit_with_handling(db, entity="leave request", refresh_obj=leave_req)
    if att_cleaned:
        await invalidate_cache(CACHE_KEY_ATT)
    return leave_req


@router.delete("/requests/{req_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_leave_request(
    req_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user)
):
    result = await db.execute(select(LeaveRequest).where(LeaveRequest.id == req_id))
    leave_req = result.scalar_one_or_none()
    if not leave_req:
        raise HTTPException(status_code=404, detail="Leave request not found")

    can_manage = is_admin_or_manager(current_user) or await check_any_permission(current_user, ("Approve/Reject Leaves",), db)
    if not can_manage:
        if leave_req.staff_id != current_user.id or leave_req.status != "Pending":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only your own pending leave requests can be cancelled")

    att_cleaned = False
    if leave_req.status == "Approved":
        att_cleaned = await _cleanup_leave_attendance(db, leave_req.staff_id, leave_req.from_date, leave_req.to_date)

    await db.delete(leave_req)
    await commit_with_handling(db, entity="leave request", conflict_status=409)
    if att_cleaned:
        await invalidate_cache(CACHE_KEY_ATT)


@router.get("/balances", response_model=List[LeaveBalanceOut])
async def get_leave_balances(
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user)
):
    can_view_all = is_admin_or_manager(current_user) or await check_any_permission(
        current_user, ("Approve/Reject Leaves", "View Payroll", "Manage Payroll"), db
    )
    if can_view_all:
        result = await db.execute(select(LeaveBalance))
    else:
        result = await db.execute(select(LeaveBalance).where(LeaveBalance.staff_id == current_user.id))
    return result.scalars().all()


@router.put("/balances/{staff_id}", response_model=LeaveBalanceOut)
async def upsert_leave_balance(
    staff_id: str,
    bal_in: LeaveBalanceUpdate,
    db: AsyncSession = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Approve/Reject Leaves", "Manage Payroll"))
):
    result = await db.execute(select(LeaveBalance).where(LeaveBalance.staff_id == staff_id))
    bal = result.scalar_one_or_none()
    if not bal:
        bal = LeaveBalance(
            staff_id=staff_id,
            casual=max(0, bal_in.casual if bal_in.casual is not None else 0),
            sick=max(0, bal_in.sick if bal_in.sick is not None else 3),
            earned=max(0, bal_in.earned if bal_in.earned is not None else 12),
        )
        db.add(bal)
    else:
        if bal_in.casual is not None:
            bal.casual = max(0, bal_in.casual)
        if bal_in.sick is not None:
            bal.sick = max(0, bal_in.sick)
        if bal_in.earned is not None:
            bal.earned = max(0, bal_in.earned)
    await commit_with_handling(db, entity="leave balance", refresh_obj=bal)
    return bal


@router.post("/balances/reset", response_model=List[LeaveBalanceOut])
async def reset_leave_balances(
    db: AsyncSession = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Approve/Reject Leaves", "Manage Payroll"))
):
    staff_res = await db.execute(select(Staff.id))
    staff_ids = {row[0] for row in staff_res.all()}

    bal_res = await db.execute(select(LeaveBalance))
    existing = {b.staff_id: b for b in bal_res.scalars().all()}

    for sid in staff_ids | set(existing.keys()):
        if sid in existing:
            existing[sid].casual = 0
            existing[sid].sick = 3
            existing[sid].earned = 12
        else:
            db.add(LeaveBalance(staff_id=sid, casual=0, sick=3, earned=12))

    await commit_with_handling(db, entity="leave balances")
    refreshed = await db.execute(select(LeaveBalance))
    return refreshed.scalars().all()
