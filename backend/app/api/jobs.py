import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.database import get_db
from app.db_utils import run_with_db_retry
from app.models.job import Job
from app.models.staff import Staff
from app.schemas.job import JobCreate, JobUpdate, JobOut

from app.cache import get_cache, set_cache, invalidate_cache
from app.api.deps import (
    check_user_permission,
    get_current_user,
    is_admin_or_manager,
    require_permission,
)

ALLOWED_EMPLOYEE_JOB_FIELDS = {
    "status",
    "startedAt",
    "trackedTime",
    "workLink",
    "workLocation",
    "delayReason",
}
RESTRICTED_EMPLOYEE_JOB_STATUSES = {"completed", "done"}

router = APIRouter(prefix="/jobs", tags=["Jobs"])
CACHE_KEY = "cache:jobs:all"

@router.get("", response_model=List[JobOut])
async def get_jobs(db: AsyncSession = Depends(get_db)):
    cached = await get_cache(CACHE_KEY)
    if cached is not None:
        return cached

    async def _fetch(session: AsyncSession) -> list:
        result = await session.execute(select(Job).order_by(Job.createdAt.desc(), Job.id.desc()))
        jobs = result.scalars().all()
        return [JobOut.model_validate(j).model_dump() for j in jobs]

    jobs_dict = await run_with_db_retry(db, _fetch, entity="jobs")
    await set_cache(CACHE_KEY, jobs_dict, expire_seconds=120)
    return jobs_dict

NON_NULL_JOB_DEFAULTS: Dict[str, Any] = {
    "type": "Designing",
    "status": "Pending",
    "paymentStatus": "Unpaid",
    "estimatedTimeUnit": "Hours",
    "createdBy": "Admin",
    "totalAmount": 0.0,
    "paidAmount": 0.0,
    "trackedTime": 0.0,
    "vendorEmailSent": False,
}


def _prepare_job_data(job_in: JobCreate) -> Dict[str, Any]:
    job_data = job_in.model_dump()
    raw_id = (job_data.get("id") or "").strip()
    job_data["id"] = raw_id if raw_id and len(raw_id) <= 50 else f"job-{uuid.uuid4().hex[:12]}"

    for field, default_val in NON_NULL_JOB_DEFAULTS.items():
        if job_data.get(field) is None or (isinstance(default_val, str) and not str(job_data.get(field) or "").strip()):
            job_data[field] = default_val

    is_des_print = job_data.get("type") == "Des+Print" or (job_data.get("title") or "").startswith("[PRINT]")
    if job_data.get("type") == "Printing" and not is_des_print and job_data.get("status") in [None, "Pending"]:
        job_data["status"] = "In Progress"

    if job_data.get("status") in ["Progress", "In Progress"] and not job_data.get("startedAt"):
        job_data["startedAt"] = datetime.now(timezone.utc).isoformat()

    return job_data


async def _insert_job(session: AsyncSession, job_data: Dict[str, Any]) -> Dict[str, Any]:
    existing = await session.execute(select(Job.id).where(Job.id == job_data["id"]))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Job ID already exists")

    job = Job(**job_data)
    session.add(job)
    await session.commit()
    await session.refresh(job)
    return JobOut.model_validate(job).model_dump()


@router.post("", response_model=JobOut, status_code=status.HTTP_201_CREATED)
async def create_job(
    job_in: JobCreate,
    db: AsyncSession = Depends(get_db),
    _: Staff = Depends(require_permission("Create Job")),
):
    job_data = _prepare_job_data(job_in)
    created = await run_with_db_retry(
        db,
        lambda session: _insert_job(session, job_data),
        entity="job",
        conflict_detail="Could not save job due to invalid or duplicate data.",
    )
    await invalidate_cache("cache:jobs")
    return created


@router.put("/{job_id}", response_model=JobOut)
async def update_job(
    job_id: str,
    job_in: JobUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    updates = job_in.model_dump(exclude_unset=True)
    can_full_edit = is_admin_or_manager(current_user) or await check_user_permission(current_user, "Edit Job", db)
    if not can_full_edit:
        if not await check_user_permission(current_user, "View Jobs", db):
            raise HTTPException(status_code=403, detail="Permission denied: View Jobs or Edit Job required")
        disallowed = set(updates.keys()) - ALLOWED_EMPLOYEE_JOB_FIELDS
        if disallowed:
            raise HTTPException(
                status_code=403,
                detail=f"Permission denied: Edit Job required to modify {', '.join(sorted(disallowed))}",
            )
        new_status = str(updates.get("status") or "").strip().lower()
        if new_status in RESTRICTED_EMPLOYEE_JOB_STATUSES:
            raise HTTPException(
                status_code=403,
                detail="Permission denied: only managers or users with Edit Job can mark a job Completed",
            )

    async def _update(session: AsyncSession) -> Dict[str, Any]:
        result = await session.execute(select(Job).where(Job.id == job_id))
        job = result.scalar_one_or_none()
        if not job:
            raise HTTPException(status_code=404, detail="Job not found")

        payload = dict(updates)
        if payload.get("status") in ["Progress", "In Progress"] and not getattr(job, "startedAt", None) and not payload.get("startedAt"):
            payload["startedAt"] = datetime.now(timezone.utc).isoformat()
        elif "status" in payload and payload.get("status") not in ["Progress", "In Progress"] and "startedAt" not in payload:
            payload["startedAt"] = None

        for field, val in payload.items():
            if field in NON_NULL_JOB_DEFAULTS:
                default_val = NON_NULL_JOB_DEFAULTS[field]
                if val is None or (isinstance(default_val, str) and not str(val).strip()):
                    continue
            setattr(job, field, val)

        await session.commit()
        await session.refresh(job)
        return JobOut.model_validate(job).model_dump()

    updated = await run_with_db_retry(db, _update, entity="job")
    await invalidate_cache("cache:jobs")
    return updated

@router.delete("/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_job(
    job_id: str,
    db: AsyncSession = Depends(get_db),
    _: Staff = Depends(require_permission("Delete Job")),
):
    async def _delete(session: AsyncSession) -> None:
        result = await session.execute(select(Job).where(Job.id == job_id))
        job = result.scalar_one_or_none()
        if not job:
            raise HTTPException(status_code=404, detail="Job not found")
        await session.delete(job)
        await session.commit()

    await run_with_db_retry(db, _delete, entity="job", conflict_status=409)
    await invalidate_cache("cache:jobs")

import os
import sys
import subprocess
import platform
from pydantic import BaseModel

class OpenFolderRequest(BaseModel):
    path: str

@router.post("/open-folder")
async def open_folder(
    req: OpenFolderRequest,
    request: Request,
    current_user: Staff = Depends(get_current_user),
):
    if not is_admin_or_manager(current_user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only Admins or Managers can open server folders")

    folder_path = req.path.strip()
    if not folder_path or "\x00" in folder_path:
        raise HTTPException(status_code=400, detail="Invalid path")

    clean_path = folder_path.strip('"').strip("'")

    # Allow only web URLs to be returned to the browser client
    if clean_path.startswith(("http://", "https://")):
        return {"status": "url", "url": clean_path}

    if "://" in clean_path:
        raise HTTPException(status_code=400, detail="Unsupported URI scheme")

    # Local OS file-manager launch is permitted only from loopback requests to existing directories
    client_host = (request.client.host if request.client else "") or ""
    if client_host not in ("127.0.0.1", "::1", "localhost"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Server-side folder launch is restricted to localhost sessions",
        )

    real_path = os.path.realpath(clean_path)
    if not os.path.isdir(real_path):
        raise HTTPException(status_code=400, detail="Target directory does not exist on server")

    system_os = platform.system()

    try:
        if system_os == "Windows":
            os.startfile(real_path)
        elif system_os == "Darwin":  # macOS
            subprocess.Popen(["open", real_path])
        else:  # Linux
            subprocess.Popen(["xdg-open", real_path])
        return {"status": "success", "message": f"Opened {real_path} in file explorer", "path": real_path}
    except Exception as e:
        return {"status": "error", "detail": str(e), "path": real_path}
