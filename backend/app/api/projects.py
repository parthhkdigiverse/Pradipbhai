import uuid
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from app.database import get_db
from app.db_utils import commit_with_handling, run_with_db_retry
from app.models.project import Project
from app.models.staff import Staff
from app.schemas.project import ProjectCreate, ProjectUpdate, ProjectOut
from app.api.deps import get_current_user, require_permission, check_any_permission, is_admin_user

router = APIRouter(prefix="/projects", tags=["Projects"])

@router.get("", response_model=List[ProjectOut])
async def get_projects(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Project).order_by(Project.created_at.desc()))
    return result.scalars().all()

@router.post("", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
async def create_project(
    project_in: ProjectCreate,
    db: AsyncSession = Depends(get_db),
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
    
    project = Project(
        id=project_id,
        title=title,
        name=name,
        client_id=client_id,
        category=project_in.category or "Designing",
        status=project_in.status or "Planning",
        budget=project_in.budget or 0.0,
        deadline=project_in.deadline,
        product_id=product_id,
        content_calendar=calendar or []
    )

    async def _insert(session: AsyncSession) -> Dict[str, Any]:
        session.add(
            Project(
                id=project_id,
                title=title,
                name=name,
                client_id=client_id,
                category=project.category,
                status=project.status,
                budget=project.budget,
                deadline=project.deadline,
                product_id=project.product_id,
                content_calendar=project.content_calendar,
            )
        )
        await session.commit()
        res = await session.execute(select(Project).where(Project.id == project_id))
        saved = res.scalar_one()
        return ProjectOut.model_validate(saved).model_dump()

    return await run_with_db_retry(
        db,
        _insert,
        entity="project",
        conflict_detail="Referenced client does not exist or project ID already exists.",
    )

@router.put("/{project_id}", response_model=ProjectOut)
async def update_project(
    project_id: str,
    project_in: ProjectUpdate,
    db: AsyncSession = Depends(get_db),
    _: Staff = Depends(require_permission("Create/Edit Projects", "Manage Social Posts")),
):
    result = await db.execute(select(Project).where(Project.id == project_id))
    project = result.scalar_one_or_none()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
        
    if project_in.name is not None or project_in.title is not None:
        val = project_in.name or project_in.title
        project.title = val
        project.name = val
    if project_in.client_id is not None or project_in.clientId is not None:
        project.client_id = project_in.client_id or project_in.clientId
    if project_in.category is not None:
        project.category = project_in.category
    if project_in.status is not None:
        project.status = project_in.status
    if project_in.budget is not None:
        project.budget = project_in.budget
    if project_in.deadline is not None:
        project.deadline = project_in.deadline
    if project_in.product_id is not None or project_in.productId is not None:
        project.product_id = project_in.product_id or project_in.productId
    if project_in.content_calendar is not None or project_in.contentCalendar is not None:
        cal = project_in.content_calendar if project_in.content_calendar is not None else project_in.contentCalendar
        project.content_calendar = list(cal) if isinstance(cal, list) else cal
        from sqlalchemy.orm.attributes import flag_modified
        flag_modified(project, "content_calendar")
        
    await commit_with_handling(
        db,
        entity="project",
        refresh_obj=project,
        conflict_detail="Could not update project due to invalid client reference or data.",
    )
    return project

@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_project(
    project_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: Staff = Depends(get_current_user),
):
    result = await db.execute(select(Project).where(Project.id == project_id))
    project = result.scalar_one_or_none()
    if not project:
        result2 = await db.execute(select(Project).where((Project.name == project_id) | (Project.title == project_id)))
        project = result2.scalars().first()
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    is_sm = (getattr(project, "category", "") or "").strip().lower() == "social media"
    required_perms = ("Delete Projects", "Manage Social Posts") if is_sm else ("Delete Projects", "Create/Edit Projects")
    if not is_admin_user(current_user) and not await check_any_permission(current_user, required_perms, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Permission denied to delete this project",
        )

    await db.delete(project)
    await commit_with_handling(db, entity="project", conflict_status=409)

