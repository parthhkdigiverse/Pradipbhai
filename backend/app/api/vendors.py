import uuid
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from pymongo.asynchronous.database import AsyncDatabase

from app.database import COLL_VENDORS, get_db
from app.db_utils import (
    ci_exact_regex,
    delete_doc,
    find_all_docs,
    find_one_doc,
    insert_doc,
    update_doc,
    utc_now,
)
from app.models.staff import Staff
from app.schemas.vendor import VendorCreate, VendorUpdate, VendorOut
from app.api.deps import require_permission

router = APIRouter(prefix="/vendors", tags=["Vendors"])


def _category_query(category: str) -> dict:
    if category == "Printer":
        return {"$or": [{"category": "Printer"}, {"category": None}, {"category": {"$exists": False}}]}
    return {"category": category}


@router.get("", response_model=List[VendorOut])
async def get_vendors(db: AsyncDatabase = Depends(get_db)):
    return await find_all_docs(db, COLL_VENDORS, entity="vendors")


@router.post("", response_model=VendorOut, status_code=status.HTTP_201_CREATED)
async def create_vendor(
    vendor_in: VendorCreate,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Vendors")),
):
    trimmed_name = vendor_in.name.strip()
    category = vendor_in.category or "Printer"

    dup = await find_one_doc(
        db,
        COLL_VENDORS,
        {"name": ci_exact_regex(trimmed_name), **_category_query(category)},
        entity="vendor",
    )
    if dup:
        raise HTTPException(
            status_code=400,
            detail=f"A vendor named '{trimmed_name}' with category '{category}' already exists.",
        )

    vendor_id = vendor_in.id or f"vendor-{uuid.uuid4().hex[:8]}"
    doc = {
        "id": vendor_id,
        "name": trimmed_name,
        "description": vendor_in.description,
        "category": category,
        "created_at": utc_now(),
    }
    return await insert_doc(db, COLL_VENDORS, doc, entity="vendor")


@router.put("/{vendor_id}", response_model=VendorOut)
async def update_vendor(
    vendor_id: str,
    vendor_in: VendorUpdate,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Vendors")),
):
    db_vendor = await find_one_doc(db, COLL_VENDORS, {"id": vendor_id}, entity="vendor")
    if not db_vendor:
        raise HTTPException(status_code=404, detail="Vendor not found")

    new_name = vendor_in.name.strip() if vendor_in.name is not None else db_vendor["name"]
    new_category = vendor_in.category if vendor_in.category is not None else (db_vendor.get("category") or "Printer")

    dup = await find_one_doc(
        db,
        COLL_VENDORS,
        {"id": {"$ne": vendor_id}, "name": ci_exact_regex(new_name), **_category_query(new_category)},
        entity="vendor",
    )
    if dup:
        raise HTTPException(
            status_code=400,
            detail=f"A vendor named '{new_name}' with category '{new_category}' already exists.",
        )

    updates: dict = {}
    if vendor_in.name is not None:
        updates["name"] = new_name
    if vendor_in.description is not None:
        updates["description"] = vendor_in.description
    if vendor_in.category is not None:
        updates["category"] = new_category

    updated = await update_doc(db, COLL_VENDORS, {"id": vendor_id}, updates, entity="vendor")
    return updated


@router.delete("/{vendor_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_vendor(
    vendor_id: str,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Vendors")),
):
    deleted = await delete_doc(db, COLL_VENDORS, {"id": vendor_id}, entity="vendor")
    if not deleted:
        raise HTTPException(status_code=404, detail="Vendor not found")
