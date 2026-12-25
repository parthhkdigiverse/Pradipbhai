import math
import uuid
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pymongo import ASCENDING, DESCENDING
from pymongo.asynchronous.database import AsyncDatabase

from app.database import COLL_LEADS, get_db
from app.db_utils import (
    ci_contains_regex,
    count_docs,
    delete_doc,
    find_all_docs,
    insert_doc,
    update_doc,
    utc_now,
)
from app.models.staff import Staff
from app.schemas.lead import LeadCreate, LeadUpdate, LeadOut
from app.api.deps import require_permission

router = APIRouter(prefix="/leads", tags=["Leads"])


@router.get("", response_model=List[LeadOut])
async def get_leads(
    skip: int = Query(0, ge=0),
    limit: Optional[int] = Query(None, ge=1, le=10000),
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("View Leads", "Create/Edit Leads")),
):
    return await find_all_docs(
        db,
        COLL_LEADS,
        sort=[("created_at", DESCENDING), ("id", ASCENDING)],
        skip=skip,
        limit=limit,
        entity="leads",
    )


@router.get("/paginated")
async def get_leads_paginated(
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    search: Optional[str] = None,
    status_filter: Optional[str] = Query(None, alias="status"),
    category: Optional[str] = None,
    product_id: Optional[str] = None,
    hot_only: bool = False,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("View Leads", "Create/Edit Leads")),
) -> Dict[str, Any]:
    query: Dict[str, Any] = {}
    norm_search = (search or "").strip().lower()
    if norm_search:
        rx = ci_contains_regex(norm_search)
        query["$or"] = [
            {"company": rx},
            {"contact": rx},
            {"email": rx},
            {"phone": rx},
            {"source": rx},
            {"product": rx},
            {"category": rx},
            {"description": rx},
            {"follow_ups.note": rx},
            {"follow_ups.text": rx},
            {"follow_ups.date": rx},
        ]
    if status_filter and status_filter.strip().lower() != "all":
        query["status"] = status_filter.strip()
    if category and category.strip().lower() != "all":
        query["category"] = category.strip()
    if product_id and product_id.strip().lower() != "all":
        query["product_id"] = product_id.strip()
    if hot_only:
        query["is_hot"] = True

    total = await count_docs(db, COLL_LEADS, query, entity="leads")
    total_pages = max(1, math.ceil(total / page_size))
    safe_page = min(page, total_pages)
    offset = (safe_page - 1) * page_size

    rows = await find_all_docs(
        db,
        COLL_LEADS,
        query,
        sort=[("created_at", DESCENDING), ("id", ASCENDING)],
        skip=offset,
        limit=page_size,
        entity="leads",
    )
    items = [LeadOut.model_validate(l).model_dump() for l in rows]

    return {
        "items": items,
        "total": total,
        "page": safe_page,
        "page_size": page_size,
        "total_pages": total_pages,
    }


@router.post("", response_model=LeadOut, status_code=status.HTTP_201_CREATED)
async def create_lead(
    lead_in: LeadCreate,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Create/Edit Leads")),
):
    lead_id = lead_in.id or f"lead-{uuid.uuid4().hex[:8]}"
    doc = {
        "id": lead_id,
        "company": (lead_in.company or "").strip(),
        "contact": lead_in.contact,
        "email": lead_in.email,
        "phone": lead_in.phone,
        "source": lead_in.source or "Other",
        "product": (lead_in.product or "").strip() or None,
        "product_id": (lead_in.product_id or "").strip() or None,
        "category": lead_in.category or "Hot Lead",
        "status": lead_in.status or "Lead",
        "priority": lead_in.priority or "High",
        "is_hot": lead_in.is_hot or False,
        "expected_income": lead_in.expected_income or 0.0,
        "created_by_user_name": lead_in.created_by_user_name or "Admin",
        "date": lead_in.date,
        "description": lead_in.description,
        "follow_ups": lead_in.follow_ups or [],
        "created_at": utc_now(),
    }
    created = await insert_doc(db, COLL_LEADS, doc, entity="lead")
    return LeadOut.model_validate(created).model_dump()


@router.put("/{lead_id}", response_model=LeadOut)
async def update_lead(
    lead_id: str,
    lead_in: LeadUpdate,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Create/Edit Leads")),
):
    raw_updates = lead_in.model_dump(exclude_unset=True)
    updates: Dict[str, Any] = {}
    for field, val in raw_updates.items():
        if field == "company":
            updates["company"] = (val or "").strip()
            continue
        if field == "product":
            updates["product"] = (val or "").strip() or None
            continue
        if field == "product_id":
            updates["product_id"] = (val or "").strip() or None
            continue
        if field in ("status", "priority") and (val is None or not str(val).strip()):
            continue
        updates[field] = val

    updated = await update_doc(db, COLL_LEADS, {"id": lead_id}, updates, entity="lead")
    if not updated:
        raise HTTPException(status_code=404, detail="Lead not found")
    return LeadOut.model_validate(updated).model_dump()


@router.delete("/{lead_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_lead(
    lead_id: str,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Delete Leads")),
):
    deleted = await delete_doc(db, COLL_LEADS, {"id": lead_id}, entity="lead")
    if not deleted:
        raise HTTPException(status_code=404, detail="Lead not found")
