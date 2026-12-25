import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pymongo import DESCENDING
from pymongo.asynchronous.database import AsyncDatabase

from app.database import COLL_EOM, get_db
from app.db_utils import delete_doc, find_all_docs, find_one_doc, insert_doc, update_doc, update_many_docs, utc_now
from app.models.staff import Staff
from app.schemas.employee_of_month import (
    EmployeeEvaluationCreate,
    EmployeeEvaluationUpdate,
    EmployeeEvaluationOut,
)
from app.cache import get_cache, set_cache, invalidate_cache
from app.api.deps import require_permission

router = APIRouter(prefix="/employee-of-month", tags=["Employee of the Month"])
CACHE_KEY_EOM = "cache:employee_of_month:all"


@router.get("", response_model=List[EmployeeEvaluationOut])
async def get_evaluations(
    month: Optional[str] = Query(None, description="Filter by month e.g. 2026-10"),
    db: AsyncDatabase = Depends(get_db),
):
    cache_key = f"{CACHE_KEY_EOM}:{month or 'all'}"
    cached = await get_cache(cache_key)
    if cached is not None:
        return cached

    query = {"month": month} if month else {}
    evaluations = await find_all_docs(
        db,
        COLL_EOM,
        query,
        sort=[("total_score", DESCENDING)],
        entity="evaluations",
    )
    out = [EmployeeEvaluationOut.model_validate(e).model_dump() for e in evaluations]
    await set_cache(cache_key, out, expire_seconds=120)
    return out


@router.post("", response_model=EmployeeEvaluationOut, status_code=status.HTTP_201_CREATED)
async def create_or_upsert_evaluation(
    eval_in: EmployeeEvaluationCreate,
    db: AsyncDatabase = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Evaluate Employee of the Month")),
):
    percentage = 0.0
    if eval_in.max_score and eval_in.max_score > 0:
        percentage = round(((eval_in.total_score or 0.0) / eval_in.max_score) * 100, 1)
    eval_id = eval_in.id or f"eom-{uuid.uuid4().hex[:10]}"

    existing = await find_one_doc(
        db,
        COLL_EOM,
        {"employee_id": eval_in.employee_id, "month": eval_in.month},
        entity="evaluation",
    )
    if existing:
        updates = eval_in.model_dump(exclude_unset=True, exclude={"id"})
        updates["percentage"] = percentage
        updates["updated_at"] = utc_now()
        saved = await update_doc(db, COLL_EOM, {"id": existing["id"]}, updates, entity="evaluation")
    else:
        now = utc_now()
        doc = {
            "id": eval_id,
            "employee_id": eval_in.employee_id,
            "employee_name": eval_in.employee_name,
            "employee_role": eval_in.employee_role,
            "month": eval_in.month,
            "year": eval_in.year or 2026,
            "criteria_scores": eval_in.criteria_scores or {},
            "total_score": eval_in.total_score or 0.0,
            "max_score": eval_in.max_score or 100.0,
            "percentage": percentage,
            "is_winner": eval_in.is_winner or False,
            "badge": eval_in.badge,
            "manager_remarks": eval_in.manager_remarks,
            "evaluated_by": eval_in.evaluated_by,
            "evaluated_by_role": eval_in.evaluated_by_role,
            "created_at": now,
            "updated_at": now,
        }
        saved = await insert_doc(db, COLL_EOM, doc, entity="evaluation")

    await invalidate_cache("cache:employee_of_month")
    return EmployeeEvaluationOut.model_validate(saved).model_dump()


@router.put("/{eval_id}", response_model=EmployeeEvaluationOut)
async def update_evaluation(
    eval_id: str,
    eval_in: EmployeeEvaluationUpdate,
    db: AsyncDatabase = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Evaluate Employee of the Month")),
):
    eval_obj = await find_one_doc(db, COLL_EOM, {"id": eval_id}, entity="evaluation")
    if not eval_obj:
        raise HTTPException(status_code=404, detail="Evaluation record not found")

    updates = eval_in.model_dump(exclude_unset=True)
    new_max = updates.get("max_score", eval_obj.get("max_score"))
    new_total = updates.get("total_score", eval_obj.get("total_score"))
    if new_max and new_max > 0:
        updates["percentage"] = round(((new_total or 0.0) / new_max) * 100, 1)
    updates["updated_at"] = utc_now()

    saved = await update_doc(db, COLL_EOM, {"id": eval_id}, updates, entity="evaluation")
    await invalidate_cache("cache:employee_of_month")
    return EmployeeEvaluationOut.model_validate(saved).model_dump()


@router.post("/{eval_id}/crown", response_model=EmployeeEvaluationOut)
async def crown_winner(
    eval_id: str,
    db: AsyncDatabase = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Evaluate Employee of the Month")),
):
    target = await find_one_doc(db, COLL_EOM, {"id": eval_id}, entity="evaluation")
    if not target:
        raise HTTPException(status_code=404, detail="Evaluation record not found")

    await update_many_docs(db, COLL_EOM, {"month": target["month"]}, {"is_winner": False}, entity="evaluation")
    updates = {
        "is_winner": True,
        "badge": target.get("badge") or "Employee of the Month",
        "updated_at": utc_now(),
    }
    saved = await update_doc(db, COLL_EOM, {"id": eval_id}, updates, entity="evaluation")
    await invalidate_cache("cache:employee_of_month")
    return EmployeeEvaluationOut.model_validate(saved).model_dump()


@router.delete("/{eval_id}")
async def delete_evaluation(
    eval_id: str,
    db: AsyncDatabase = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Evaluate Employee of the Month")),
):
    deleted = await delete_doc(db, COLL_EOM, {"id": eval_id}, entity="evaluation")
    if not deleted:
        raise HTTPException(status_code=404, detail="Evaluation record not found")
    await invalidate_cache("cache:employee_of_month")
    return {"status": "success", "message": "Evaluation record deleted"}
