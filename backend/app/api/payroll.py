import uuid
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.database import get_db
from app.db_utils import commit_with_handling, run_with_db_retry
from app.models.payroll import PayrollRecord
from app.models.staff import Staff
from app.schemas.payroll import PayrollCreate, PayrollUpdate, PayrollOut
from app.api.deps import get_current_user, require_permission, check_any_permission
from app.api.attendance import sync_auto_absent_records

router = APIRouter(prefix="/payroll", tags=["Payroll"])


async def _upsert_payroll_record(payroll_in: PayrollCreate, db: AsyncSession) -> PayrollRecord:
    """Create or update a payroll record keyed by (staff_id, month) to prevent duplicates."""
    existing_res = await db.execute(
        select(PayrollRecord).where(
            PayrollRecord.staff_id == payroll_in.staff_id,
            PayrollRecord.month == payroll_in.month,
        )
    )
    existing = existing_res.scalar_one_or_none()
    if existing:
        existing.employee_name = payroll_in.employee_name or existing.employee_name
        existing.salary = payroll_in.salary if payroll_in.salary is not None else existing.salary
        existing.bonus = payroll_in.bonus if payroll_in.bonus is not None else existing.bonus
        existing.deductions = payroll_in.deductions if payroll_in.deductions is not None else existing.deductions
        existing.net_salary = payroll_in.net_salary if payroll_in.net_salary is not None else existing.net_salary
        existing.status = payroll_in.status or existing.status
        existing.account_type = payroll_in.account_type or existing.account_type
        if payroll_in.deduction_reason is not None:
            existing.deduction_reason = payroll_in.deduction_reason
        if payroll_in.is_manual_deduction is not None:
            existing.is_manual_deduction = payroll_in.is_manual_deduction
        return existing

    payroll_id = payroll_in.id or f"pay-{uuid.uuid4().hex[:8]}"
    payroll = PayrollRecord(
        id=payroll_id,
        staff_id=payroll_in.staff_id,
        employee_name=payroll_in.employee_name,
        month=payroll_in.month,
        salary=payroll_in.salary if payroll_in.salary is not None else 0.0,
        bonus=payroll_in.bonus if payroll_in.bonus is not None else 0.0,
        deductions=payroll_in.deductions if payroll_in.deductions is not None else 0.0,
        net_salary=payroll_in.net_salary if payroll_in.net_salary is not None else 0.0,
        status=payroll_in.status or "Pending",
        account_type=payroll_in.account_type or "Current A/c",
        deduction_reason=payroll_in.deduction_reason,
        is_manual_deduction=bool(payroll_in.is_manual_deduction),
    )
    db.add(payroll)
    return payroll


@router.get("", response_model=List[PayrollOut])
async def get_payroll_records(
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user)
):
    try:
        await sync_auto_absent_records(db)
    except Exception:
        await db.rollback()
    if await check_any_permission(current_user, ("View Payroll", "Manage Payroll"), db):
        result = await db.execute(select(PayrollRecord))
    else:
        result = await db.execute(select(PayrollRecord).where(PayrollRecord.staff_id == current_user.id))
    return result.scalars().all()


@router.post("", response_model=PayrollOut, status_code=status.HTTP_201_CREATED)
async def create_payroll(
    payroll_in: PayrollCreate,
    db: AsyncSession = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Manage Payroll"))
):
    async def _save(session: AsyncSession) -> dict:
        payroll = await _upsert_payroll_record(payroll_in, session)
        await session.commit()
        await session.refresh(payroll)
        return PayrollOut.model_validate(payroll).model_dump()

    return await run_with_db_retry(db, _save, entity="payroll record")


@router.post("/bulk", response_model=List[PayrollOut])
async def bulk_upsert_payroll(
    items: List[PayrollCreate],
    db: AsyncSession = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Manage Payroll"))
):
    async def _save_bulk(session: AsyncSession) -> list:
        records: List[PayrollRecord] = []
        for item in items:
            rec = await _upsert_payroll_record(item, session)
            records.append(rec)
        await session.commit()
        out = []
        for rec in records:
            await session.refresh(rec)
            out.append(PayrollOut.model_validate(rec).model_dump())
        return out

    return await run_with_db_retry(db, _save_bulk, entity="payroll records")


@router.put("/{payroll_id}", response_model=PayrollOut)
async def update_payroll(
    payroll_id: str,
    payroll_in: PayrollUpdate,
    db: AsyncSession = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Manage Payroll"))
):
    result = await db.execute(select(PayrollRecord).where(PayrollRecord.id == payroll_id))
    payroll = result.scalar_one_or_none()
    if not payroll:
        raise HTTPException(status_code=404, detail="Payroll record not found")

    for field, val in payroll_in.model_dump(exclude_unset=True).items():
        setattr(payroll, field, val)

    await commit_with_handling(db, entity="payroll record", refresh_obj=payroll)
    return payroll


@router.delete("/{payroll_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_payroll(
    payroll_id: str,
    db: AsyncSession = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Manage Payroll"))
):
    result = await db.execute(select(PayrollRecord).where(PayrollRecord.id == payroll_id))
    payroll = result.scalar_one_or_none()
    if not payroll:
        raise HTTPException(status_code=404, detail="Payroll record not found")
    await db.delete(payroll)
    await commit_with_handling(db, entity="payroll record", conflict_status=409)
