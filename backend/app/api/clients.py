import math
import uuid
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pymongo import ASCENDING, DESCENDING
from pymongo.asynchronous.database import AsyncDatabase

from app.database import COLL_CLIENTS, COLL_INVOICES, COLL_PROJECTS, get_db
from app.db_utils import (
    ci_contains_regex,
    count_docs,
    delete_doc,
    delete_many_docs,
    find_all_docs,
    find_one_doc,
    insert_doc,
    update_doc,
    utc_now,
)
from app.models.staff import Staff
from app.schemas.client import ClientCreate, ClientUpdate, ClientOut
from app.cache import get_cache, set_cache, invalidate_cache
from app.api.deps import require_permission

router = APIRouter(prefix="/clients", tags=["Clients"])
CACHE_KEY = "cache:clients:all"


@router.get("", response_model=List[ClientOut])
async def get_clients(
    skip: int = Query(0, ge=0),
    limit: Optional[int] = Query(None, ge=1, le=10000),
    db: AsyncDatabase = Depends(get_db),
):
    cache_key = f"{CACHE_KEY}:{skip}:{limit if limit is not None else 'all'}"
    cached = await get_cache(cache_key)
    if cached is not None:
        return cached

    clients = await find_all_docs(
        db,
        COLL_CLIENTS,
        sort=[("created_at", DESCENDING), ("id", ASCENDING)],
        skip=skip,
        limit=limit,
        entity="clients",
    )
    clients_dict = [ClientOut.model_validate(c).model_dump() for c in clients]
    await set_cache(cache_key, clients_dict, expire_seconds=300)
    return clients_dict


@router.get("/paginated")
async def get_clients_paginated(
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    search: Optional[str] = None,
    status_filter: Optional[str] = Query(None, alias="status"),
    db: AsyncDatabase = Depends(get_db),
) -> Dict[str, Any]:
    norm_search = (search or "").strip().lower()
    norm_status = (status_filter or "").strip()
    cache_key = f"{CACHE_KEY}:paginated:{page}:{page_size}:{norm_status}:{norm_search}"
    cached = await get_cache(cache_key)
    if cached is not None:
        return cached

    query: Dict[str, Any] = {}
    if norm_search:
        rx = ci_contains_regex(norm_search)
        query["$or"] = [
            {"company": rx},
            {"contact": rx},
            {"name": rx},
            {"email": rx},
            {"phone": rx},
        ]
    if norm_status and norm_status.lower() != "all":
        query["status"] = norm_status

    total = await count_docs(db, COLL_CLIENTS, query, entity="clients")
    total_pages = max(1, math.ceil(total / page_size))
    safe_page = min(page, total_pages)
    offset = (safe_page - 1) * page_size

    rows = await find_all_docs(
        db,
        COLL_CLIENTS,
        query,
        sort=[("created_at", DESCENDING), ("id", ASCENDING)],
        skip=offset,
        limit=page_size,
        entity="clients",
    )
    items = [ClientOut.model_validate(c).model_dump() for c in rows]

    payload = {
        "items": items,
        "total": total,
        "page": safe_page,
        "page_size": page_size,
        "total_pages": total_pages,
    }
    await set_cache(cache_key, payload, expire_seconds=300)
    return payload


def _prepare_client_data(client_in: ClientCreate) -> tuple[str, Dict[str, Any]]:
    raw_id = (client_in.id or "").strip()
    client_id = raw_id if raw_id and len(raw_id) <= 50 else f"client-{uuid.uuid4().hex[:8]}"
    client_data = client_in.model_dump(exclude={"id"})
    if not client_data.get("name"):
        client_data["name"] = client_data.get("company") or client_data.get("contact") or "Unknown"
    if not client_data.get("company"):
        client_data["company"] = client_data.get("name") or client_data.get("contact") or "Unknown"
    if not client_data.get("status"):
        client_data["status"] = "Onboarding"
    if not client_data.get("trafficLight"):
        client_data["trafficLight"] = "Green"
    if not client_data.get("billingType"):
        client_data["billingType"] = "Monthly Billing"
    if client_data.get("advanceRequired") is None:
        client_data["advanceRequired"] = 0
    if client_data.get("workStartAllowed") is None:
        client_data["workStartAllowed"] = True
    if client_data.get("deliveryAllowed") is None:
        client_data["deliveryAllowed"] = True
    return client_id, client_data


@router.post("", response_model=ClientOut, status_code=status.HTTP_201_CREATED)
async def create_client(
    client_in: ClientCreate,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Create/Edit Clients")),
):
    client_id, client_data = _prepare_client_data(client_in)
    if await find_one_doc(db, COLL_CLIENTS, {"id": client_id}, entity="client"):
        raise HTTPException(status_code=409, detail="A client with this ID already exists.")

    doc = {"id": client_id, **client_data, "created_at": utc_now()}
    created = await insert_doc(
        db,
        COLL_CLIENTS,
        doc,
        entity="client",
        conflict_detail="A client with this ID already exists.",
        conflict_status=409,
    )
    await invalidate_cache(CACHE_KEY)
    return ClientOut.model_validate(created).model_dump()


@router.put("/{client_id}", response_model=ClientOut)
async def update_client(
    client_id: str,
    client_in: ClientUpdate,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Create/Edit Clients")),
):
    updates: Dict[str, Any] = {}
    for field, val in client_in.model_dump(exclude_unset=True).items():
        if field == "status" and not (val or "").strip():
            continue
        updates[field] = val

    updated = await update_doc(
        db,
        COLL_CLIENTS,
        {"id": client_id},
        updates,
        entity="client",
        conflict_detail="Could not update client due to invalid or conflicting data.",
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Client not found")
    await invalidate_cache(CACHE_KEY)
    return ClientOut.model_validate(updated).model_dump()


@router.delete("/{client_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_client(
    client_id: str,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Delete Clients")),
):
    deleted = await delete_doc(db, COLL_CLIENTS, {"id": client_id}, entity="client")
    if not deleted:
        raise HTTPException(status_code=404, detail="Client not found")

    # Preserve relational ON DELETE CASCADE behavior for linked projects & invoices
    await delete_many_docs(db, COLL_PROJECTS, {"client_id": client_id}, entity="client projects")
    await delete_many_docs(db, COLL_INVOICES, {"client_id": client_id}, entity="client invoices")
    await invalidate_cache(CACHE_KEY)
    await invalidate_cache("cache:invoices:all")
