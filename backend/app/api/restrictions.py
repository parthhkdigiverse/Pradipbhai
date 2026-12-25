from typing import List, Optional, Any
from fastapi import APIRouter, Depends
from pydantic import BaseModel
from pymongo.asynchronous.database import AsyncDatabase

from app.database import COLL_RESTRICTIONS, get_db
from app.db_utils import find_one_doc, upsert_doc
from app.models.restriction import restriction_doc_to_dict
from app.models.staff import Staff
from app.api.deps import require_permission

router = APIRouter(prefix="/restrictions", tags=["Access Restrictions"])


class RestrictionUpdate(BaseModel):
    ipWhitelist: Optional[List[str]] = None
    enableTimeRestrictions: Optional[bool] = None
    startTime: Optional[str] = None
    endTime: Optional[str] = None
    enableGeoRestrictions: Optional[bool] = None
    allowedPincodes: Optional[List[Any]] = None


@router.get("")
async def get_restrictions(db: AsyncDatabase = Depends(get_db)):
    restriction = await find_one_doc(db, COLL_RESTRICTIONS, {"id": "default"}, entity="access restrictions")
    return restriction_doc_to_dict(restriction)


@router.post("")
async def save_restrictions(
    payload: RestrictionUpdate,
    db: AsyncDatabase = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Edit Permissions")),
):
    updates: dict = {"id": "default"}
    if payload.ipWhitelist is not None:
        updates["ip_whitelist"] = payload.ipWhitelist
    if payload.enableTimeRestrictions is not None:
        updates["enable_time_restrictions"] = payload.enableTimeRestrictions
    if payload.startTime is not None:
        updates["start_time"] = payload.startTime
    if payload.endTime is not None:
        updates["end_time"] = payload.endTime
    if payload.enableGeoRestrictions is not None:
        updates["enable_geo_restrictions"] = payload.enableGeoRestrictions
    if payload.allowedPincodes is not None:
        updates["allowed_pincodes"] = payload.allowedPincodes

    saved_doc = await upsert_doc(
        db,
        COLL_RESTRICTIONS,
        {"id": "default"},
        updates,
        pk_value="default",
        entity="access restrictions",
    )
    return restriction_doc_to_dict(saved_doc)
