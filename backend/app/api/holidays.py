import uuid
from datetime import date as dt_date
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pymongo import ASCENDING
from pymongo.asynchronous.database import AsyncDatabase

from app.database import COLL_HOLIDAYS, COLL_WORKING_SUNDAYS, get_db
from app.db_utils import delete_doc, delete_many_docs, find_all_docs, find_one_doc, insert_doc, utc_now
from app.models.staff import Staff
from app.schemas.holiday import HolidayCreate, HolidayOut, WorkingSundayPayload
from app.api.deps import require_permission

router = APIRouter(prefix="/holidays", tags=["Holidays"])


async def _get_working_sunday_dates(db: AsyncDatabase) -> List[str]:
    docs = await find_all_docs(
        db,
        COLL_WORKING_SUNDAYS,
        sort=[("date", ASCENDING)],
        entity="working sundays",
    )
    return [d["date"] for d in docs if d.get("date")]


@router.get("", response_model=List[HolidayOut])
async def get_holidays(db: AsyncDatabase = Depends(get_db)):
    return await find_all_docs(db, COLL_HOLIDAYS, entity="holidays")


@router.post("", response_model=HolidayOut, status_code=status.HTTP_201_CREATED)
async def create_holiday(
    hol_in: HolidayCreate,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Holidays")),
):
    await delete_many_docs(db, COLL_WORKING_SUNDAYS, {"date": hol_in.date}, entity="working sunday")
    hol_id = hol_in.id or f"hol-{uuid.uuid4().hex[:8]}"
    doc = {
        "id": hol_id,
        "date": hol_in.date,
        "name": hol_in.name,
        "type": hol_in.type or "National",
        "created_at": utc_now(),
    }
    created = await insert_doc(db, COLL_HOLIDAYS, doc, entity="holiday")
    return HolidayOut.model_validate(created).model_dump()


@router.get("/working-sundays", response_model=List[str])
async def get_working_sundays(db: AsyncDatabase = Depends(get_db)):
    return await _get_working_sunday_dates(db)


@router.post("/working-sundays", response_model=List[str], status_code=status.HTTP_201_CREATED)
async def mark_sunday_working(
    payload: WorkingSundayPayload,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Holidays")),
):
    existing = await find_one_doc(db, COLL_WORKING_SUNDAYS, {"date": payload.date}, entity="working sunday")
    if not existing:
        await insert_doc(
            db,
            COLL_WORKING_SUNDAYS,
            {"date": payload.date, "created_at": utc_now()},
            pk_field="date",
            entity="working sunday",
        )
    return await _get_working_sunday_dates(db)


@router.delete("/working-sundays", response_model=List[str])
async def restore_working_sundays(
    year: Optional[int] = Query(default=None, ge=1900, le=2100),
    date_str: Optional[str] = Query(default=None, alias="date"),
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Holidays")),
):
    if date_str:
        try:
            normalized = dt_date.fromisoformat(date_str.strip()[:10]).isoformat()
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid date format, expected YYYY-MM-DD") from exc
        await delete_many_docs(db, COLL_WORKING_SUNDAYS, {"date": normalized}, entity="working sunday")
    elif year is not None:
        await delete_many_docs(db, COLL_WORKING_SUNDAYS, {"date": {"$regex": f"^{year}-"}}, entity="working sunday")
    else:
        await delete_many_docs(db, COLL_WORKING_SUNDAYS, {}, entity="working sunday")
    return await _get_working_sunday_dates(db)


@router.delete("/{hol_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_holiday(
    hol_id: str,
    db: AsyncDatabase = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Holidays")),
):
    deleted = await delete_doc(db, COLL_HOLIDAYS, {"id": hol_id}, entity="holiday")
    if not deleted:
        raise HTTPException(status_code=404, detail="Holiday not found")
