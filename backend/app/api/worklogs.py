import uuid
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from pymongo import DESCENDING
from pymongo.asynchronous.database import AsyncDatabase

from app.database import COLL_WORKLOGS, get_db
from app.db_utils import delete_doc, find_all_docs, insert_doc, update_doc, utc_now
from app.models.staff import Staff
from app.schemas.worklog import WorkLogCreate, WorkLogUpdate, WorkLogOut
from app.api.deps import (
    check_any_permission,
    get_current_user,
    is_admin_or_manager,
    require_permission,
)

router = APIRouter(prefix="/worklogs", tags=["Work Logs"])


@router.get("", response_model=List[WorkLogOut])
async def get_worklogs(
    skip: int = 0,
    limit: int = 2000,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    can_view_all = is_admin_or_manager(current_user) or await check_any_permission(
        current_user, ("Verify & Rate Reports", "Manage Payroll"), db
    )
    query = {} if can_view_all else {"staff_id": current_user.id}
    return await find_all_docs(
        db,
        COLL_WORKLOGS,
        query,
        sort=[("date", DESCENDING), ("start_time", DESCENDING), ("created_at", DESCENDING)],
        skip=skip,
        limit=limit,
        entity="work logs",
    )


@router.post("", response_model=WorkLogOut, status_code=status.HTTP_201_CREATED)
async def create_worklog(
    log_in: WorkLogCreate,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(require_permission("Add Work Log", "Punch In/Out")),
):
    can_create_for_others = is_admin_or_manager(current_user) or await check_any_permission(
        current_user, ("Verify & Rate Reports", "Manage Payroll"), db
    )
    if not can_create_for_others and log_in.staff_id != current_user.id:
        raise HTTPException(status_code=403, detail="Permission denied: cannot log work for another staff member")

    staff_id = log_in.staff_id if can_create_for_others else current_user.id
    staff_name = log_in.staff_name if can_create_for_others else current_user.name

    # Prevent duplicate work log entries caused by double-clicks, StrictMode, or multiple open tabs
    if staff_id and log_in.date and log_in.start_time is not None and log_in.end_time is not None:
        existing_rows = await find_all_docs(
            db,
            COLL_WORKLOGS,
            {"staff_id": staff_id, "date": log_in.date, "job_id": log_in.job_id},
            entity="work log",
        )
        for existing in existing_rows:
            if existing.get("start_time") is not None and existing.get("end_time") is not None:
                if (
                    abs(float(existing["start_time"]) - float(log_in.start_time)) <= 60_000.0
                    and abs(float(existing["end_time"]) - float(log_in.end_time)) <= 15_000.0
                ):
                    return WorkLogOut.model_validate(existing).model_dump()

    log_id = log_in.id or f"wlog-{uuid.uuid4().hex[:8]}"
    doc = {
        "id": log_id,
        "staff_id": staff_id,
        "staff_name": staff_name,
        "job_id": log_in.job_id,
        "job_title": log_in.job_title,
        "date": log_in.date,
        "hours": log_in.hours or 0.0,
        "start_time": log_in.start_time,
        "end_time": log_in.end_time,
        "duration": log_in.duration,
        "description": log_in.description,
        "created_at": utc_now(),
    }
    created = await insert_doc(db, COLL_WORKLOGS, doc, entity="work log")
    return WorkLogOut.model_validate(created).model_dump()


@router.put("/{log_id}", response_model=WorkLogOut)
async def update_worklog(
    log_id: str,
    log_in: WorkLogUpdate,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    if not is_admin_or_manager(current_user):
        raise HTTPException(status_code=403, detail="Admin or Manager access required to modify work logs")
    updates = log_in.model_dump(exclude_unset=True)
    updated = await update_doc(db, COLL_WORKLOGS, {"id": log_id}, updates, entity="work log")
    if not updated:
        raise HTTPException(status_code=404, detail="Work log entry not found")
    return WorkLogOut.model_validate(updated).model_dump()


@router.delete("/{log_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_worklog(
    log_id: str,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    if not is_admin_or_manager(current_user):
        raise HTTPException(status_code=403, detail="Admin or Manager access required to delete work logs")
    deleted = await delete_doc(db, COLL_WORKLOGS, {"id": log_id}, entity="work log")
    if not deleted:
        raise HTTPException(status_code=404, detail="Work log entry not found")
