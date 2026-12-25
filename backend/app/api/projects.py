import uuid
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException, status
from pymongo import DESCENDING
from pymongo.asynchronous.database import AsyncDatabase

from app.database import COLL_PROJECTS, get_db
from app.db_utils import delete_doc, find_all_docs, find_one_doc, insert_doc, update_doc, utc_now
from app.models.staff import Staff
from app.schemas.project import ProjectCreate, ProjectUpdate, ProjectOut
from app.api.deps import get_current_user, require_permission, check_any_permission, is_admin_user

router = APIRouter(prefix="/projects", tags=["Projects"])


@router.get("", response_model=List[ProjectOut])
async def get_projects(db: AsyncDatabase = Depends(get_db)):
    return await find_all_docs(db, COLL_PROJECTS, sort=[("created_at", DESCENDING)], entity="projects")


@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
async def create_project(
    project_in: ProjectCreate,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Create/Edit Projects", "Manage Social Posts")),
):
    project_id = project_in.id or f"proj-{uuid.uuid4().hex[:8]}"
    client_id = project_in.client_id or project_in.clientId
    if not client_id:
        raise HTTPException(status_code=400, detail="client_id is required")

    title = project_in.title or project_in.name or "Untitled Project"
    name = project_in.name or title
    calendar = project_in.content_calendar if project_in.content_calendar is not None else project_in.contentCalendar
    product_id = project_in.product_id or project_in.productId

    doc: Dict[str, Any] = {
        "id": project_id,
        "title": title,
        "name": name,
        "client_id": client_id,
        "category": project_in.category or "Designing",
        "status": project_in.status or "Planning",
        "budget": project_in.budget or 0.0,
        "deadline": project_in.deadline,
        "product_id": product_id,
        "content_calendar": calendar or [],
        "created_at": utc_now(),
    }
    created = await insert_doc(
        db,
        COLL_PROJECTS,
        doc,
        entity="project",
        conflict_detail="Referenced client does not exist or project ID already exists.",
    )
    return ProjectOut.model_validate(created).model_dump()


@router.put("/{project_id}", response_model=ProjectOut)
async def update_project(
    project_id: str,
    project_in: ProjectUpdate,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Create/Edit Projects", "Manage Social Posts")),
):
    updates: Dict[str, Any] = {}
    if project_in.name is not None or project_in.title is not None:
        val = project_in.name or project_in.title
        updates["title"] = val
        updates["name"] = val
    if project_in.client_id is not None or project_in.clientId is not None:
        updates["client_id"] = project_in.client_id or project_in.clientId
    if project_in.category is not None:
        updates["category"] = project_in.category
    if project_in.status is not None:
        updates["status"] = project_in.status
    if project_in.budget is not None:
        updates["budget"] = project_in.budget
    if project_in.deadline is not None:
        updates["deadline"] = project_in.deadline
    if project_in.product_id is not None or project_in.productId is not None:
        updates["product_id"] = project_in.product_id or project_in.productId
    if project_in.content_calendar is not None or project_in.contentCalendar is not None:
        cal = project_in.content_calendar if project_in.content_calendar is not None else project_in.contentCalendar
        updates["content_calendar"] = list(cal) if isinstance(cal, list) else cal

    updated = await update_doc(
        db,
        COLL_PROJECTS,
        {"id": project_id},
        updates,
        entity="project",
        conflict_detail="Could not update project due to invalid client reference or data.",
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Project not found")
    return ProjectOut.model_validate(updated).model_dump()


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_project(
    project_id: str,
    db: AsyncDatabase = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    project = await find_one_doc(db, COLL_PROJECTS, {"id": project_id}, entity="project")
    if not project:
        project = await find_one_doc(
            db,
            COLL_PROJECTS,
            {"$or": [{"name": project_id}, {"title": project_id}]},
            entity="project",
        )
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    is_sm = str(project.get("category") or "").strip().lower() == "social media"
    required_perms = ("Delete Projects", "Manage Social Posts") if is_sm else ("Delete Projects", "Create/Edit Projects")
    if not is_admin_user(current_user) and not await check_any_permission(current_user, required_perms, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Permission denied to delete this project",
        )

    await delete_doc(db, COLL_PROJECTS, {"id": project["id"]}, entity="project")
