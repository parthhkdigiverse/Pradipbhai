import uuid
from typing import List
from fastapi import APIRouter, Depends, HTTPException
from pymongo.asynchronous.database import AsyncDatabase

from app.database import COLL_FIELD_DUTIES, get_db
from app.db_utils import delete_doc, find_all_docs, find_one_doc, insert_doc, update_doc
from app.models.staff import Staff
from app.schemas.field_duty import FieldDutyCreate, FieldDutyOut, FieldDutyBase
from app.api.deps import require_permission

router = APIRouter(prefix="/field-duties", tags=["FieldDuties"])


@router.get("", response_model=List[FieldDutyOut])
async def get_field_duties(db: AsyncDatabase = Depends(get_db)):
    return await find_all_docs(db, COLL_FIELD_DUTIES, entity="field duties")


@router.post("", response_model=FieldDutyOut)
async def create_field_duty(
    duty: FieldDutyCreate,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Change System Settings")),
):
    duty_id = duty.id or f"fd-{uuid.uuid4().hex[:8]}"
    doc = {
        "id": duty_id,
        "name": duty.name,
        "auto_logout": duty.auto_logout,
    }
    return await insert_doc(db, COLL_FIELD_DUTIES, doc, entity="field duty")


@router.put("/{duty_id}", response_model=FieldDutyOut)
async def update_field_duty(
    duty_id: str,
    duty: FieldDutyBase,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Change System Settings")),
):
    db_duty = await find_one_doc(db, COLL_FIELD_DUTIES, {"id": duty_id}, entity="field duty")
    if not db_duty:
        raise HTTPException(status_code=404, detail="Not found")

    updates: dict = {"name": duty.name}
    if duty.auto_logout is not None:
        updates["auto_logout"] = duty.auto_logout
    return await update_doc(db, COLL_FIELD_DUTIES, {"id": duty_id}, updates, entity="field duty")


@router.delete("/{duty_id}")
async def delete_field_duty(
    duty_id: str,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Change System Settings")),
):
    await delete_doc(db, COLL_FIELD_DUTIES, {"id": duty_id}, entity="field duty")
    return {"status": "ok"}
