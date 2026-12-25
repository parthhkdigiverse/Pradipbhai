import uuid
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException, status
from pymongo.asynchronous.database import AsyncDatabase

from app.database import COLL_PAYROLL, get_db
from app.db_utils import delete_doc, find_all_docs, find_one_doc, insert_doc, update_doc, utc_now
from app.models.staff import Staff
from app.schemas.payroll import PayrollCreate, PayrollUpdate, PayrollOut
from app.api.deps import get_current_user, require_permission, check_any_permission
from app.api.attendance import sync_auto_absent_records

router = APIRouter(prefix="/payroll", tags=["Payroll"])


async def _upsert_payroll_record(payroll_in: PayrollCreate, db: AsyncDatabase) -> Dict[str, Any]:
    """Create or update a payroll record keyed by (staff_id, month) to prevent duplicates."""
    existing = await find_one_doc(
        db,
        COLL_PAYROLL,
        {"staff_id": payroll_in.staff_id, "month": payroll_in.month},
        entity="payroll record",
    )
    if existing:
        updates: Dict[str, Any] = {
            "employee_name": payroll_in.employee_name or existing.get("employee_name"),
            "salary": payroll_in.salary if payroll_in.salary is not None else existing.get("salary"),
            "bonus": payroll_in.bonus if payroll_in.bonus is not None else existing.get("bonus"),
            "deductions": payroll_in.deductions if payroll_in.deductions is not None else existing.get("deductions"),
            "net_salary": payroll_in.net_salary if payroll_in.net_salary is not None else existing.get("net_salary"),
            "status": payroll_in.status or existing.get("status"),
            "account_type": payroll_in.account_type or existing.get("account_type"),
        }
        if payroll_in.deduction_reason is not None:
            updates["deduction_reason"] = payroll_in.deduction_reason
        if payroll_in.is_manual_deduction is not None:
            updates["is_manual_deduction"] = payroll_in.is_manual_deduction
        saved = await update_doc(db, COLL_PAYROLL, {"id": existing["id"]}, updates, entity="payroll record")
        return PayrollOut.model_validate(saved).model_dump()

    payroll_id = payroll_in.id or f"pay-{uuid.uuid4().hex[:8]}"
    doc = {
        "id": payroll_id,
        "staff_id": payroll_in.staff_id,
        "employee_name": payroll_in.employee_name,
        "month": payroll_in.month,
        "salary": payroll_in.salary if payroll_in.salary is not None else 0.0,
        "bonus": payroll_in.bonus if payroll_in.bonus is not None else 0.0,
        "deductions": payroll_in.deductions if payroll_in.deductions is not None else 0.0,
        "net_salary": payroll_in.net_salary if payroll_in.net_salary is not None else 0.0,
        "status": payroll_in.status or "Pending",
        "account_type": payroll_in.account_type or "Current A/c",
        "deduction_reason": payroll_in.deduction_reason,
        "is_manual_deduction": bool(payroll_in.is_manual_deduction),
        "created_at": utc_now(),
    }
    saved = await insert_doc(db, COLL_PAYROLL, doc, entity="payroll record")
    return PayrollOut.model_validate(saved).model_dump()


@router.get("", response_model=List[PayrollOut])
async def get_payroll_records(
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    try:
        await sync_auto_absent_records(db)
    except Exception:
        pass
    if await check_any_permission(current_user, ("View Payroll", "Manage Payroll"), db):
        return await find_all_docs(db, COLL_PAYROLL, entity="payroll records")
    return await find_all_docs(db, COLL_PAYROLL, {"staff_id": current_user.id}, entity="payroll records")


@router.post("", response_model=PayrollOut, status_code=status.HTTP_201_CREATED)
async def create_payroll(
    payroll_in: PayrollCreate,
    db: AsyncDatabase = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Manage Payroll")),
):
    return await _upsert_payroll_record(payroll_in, db)


@router.post("/bulk", response_model=List[PayrollOut])
async def bulk_upsert_payroll(
    items: List[PayrollCreate],
    db: AsyncDatabase = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Manage Payroll")),
):
    out = []
    for item in items:
        out.append(await _upsert_payroll_record(item, db))
    return out


@router.put("/{payroll_id}", response_model=PayrollOut)
async def update_payroll(
    payroll_id: str,
    payroll_in: PayrollUpdate,
    db: AsyncDatabase = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Manage Payroll")),
):
    updates = payroll_in.model_dump(exclude_unset=True)
    updated = await update_doc(db, COLL_PAYROLL, {"id": payroll_id}, updates, entity="payroll record")
    if not updated:
        raise HTTPException(status_code=404, detail="Payroll record not found")
    return PayrollOut.model_validate(updated).model_dump()


@router.delete("/{payroll_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_payroll(
    payroll_id: str,
    db: AsyncDatabase = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Manage Payroll")),
):
    deleted = await delete_doc(db, COLL_PAYROLL, {"id": payroll_id}, entity="payroll record")
    if not deleted:
        raise HTTPException(status_code=404, detail="Payroll record not found")
