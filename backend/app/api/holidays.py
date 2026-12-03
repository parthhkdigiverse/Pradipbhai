import uuid
from datetime import date as dt_date
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import delete, select
from app.database import get_db
from app.db_utils import commit_with_handling, run_with_db_retry
from app.models.holiday import Holiday, WorkingSunday
from app.models.staff import Staff
from app.schemas.holiday import HolidayCreate, HolidayOut, WorkingSundayPayload
from app.api.deps import require_permission

router = APIRouter(prefix="/holidays", tags=["Holidays"])


async def _get_working_sunday_dates(db: AsyncSession) -> List[str]:
    result = await db.execute(select(WorkingSunday.date).order_by(WorkingSunday.date))
    return [row[0] for row in result.all() if row[0]]


@router.get("", response_model=List[HolidayOut])
async def get_holidays(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Holiday))
    return result.scalars().all()


@router.post("", response_model=HolidayOut, status_code=status.HTTP_201_CREATED)
async def create_holiday(
    hol_in: HolidayCreate,
    db: AsyncSession = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Holidays")),
):
    hol_id = hol_in.id or f"hol-{uuid.uuid4().hex[:8]}"

    async def _insert(session: AsyncSession) -> dict:
        await session.execute(delete(WorkingSunday).where(WorkingSunday.date == hol_in.date))
        hol = Holiday(
            id=hol_id,
            date=hol_in.date,
            name=hol_in.name,
            type=hol_in.type or "National",
        )
        session.add(hol)
        await session.commit()
        await session.refresh(hol)
        return HolidayOut.model_validate(hol).model_dump()

    return await run_with_db_retry(db, _insert, entity="holiday")


@router.get("/working-sundays", response_model=List[str])
async def get_working_sundays(db: AsyncSession = Depends(get_db)):
    return await _get_working_sunday_dates(db)


@router.post("/working-sundays", response_model=List[str], status_code=status.HTTP_201_CREATED)
async def mark_sunday_working(
    payload: WorkingSundayPayload,
    db: AsyncSession = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Holidays")),
):
    async def _mark(session: AsyncSession) -> List[str]:
        existing = await session.execute(select(WorkingSunday).where(WorkingSunday.date == payload.date))
        if not existing.scalar_one_or_none():
            session.add(WorkingSunday(date=payload.date))
            await session.commit()
        return await _get_working_sunday_dates(session)

    return await run_with_db_retry(db, _mark, entity="working sunday")


@router.delete("/working-sundays", response_model=List[str])
async def restore_working_sundays(
    year: Optional[int] = Query(default=None, ge=1900, le=2100),
    date_str: Optional[str] = Query(default=None, alias="date"),
    db: AsyncSession = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Holidays")),
):
    if date_str:
        try:
            normalized = dt_date.fromisoformat(date_str.strip()[:10]).isoformat()
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="Invalid date format, expected YYYY-MM-DD") from exc
        await db.execute(delete(WorkingSunday).where(WorkingSunday.date == normalized))
    elif year is not None:
        await db.execute(delete(WorkingSunday).where(WorkingSunday.date.like(f"{year}-%")))
    else:
        await db.execute(delete(WorkingSunday))
    await commit_with_handling(db, entity="working sunday")
    return await _get_working_sunday_dates(db)


@router.delete("/{hol_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_holiday(
    hol_id: str,
    db: AsyncSession = Depends(get_db),
    _: Staff = Depends(require_permission("Manage Holidays")),
):
    result = await db.execute(select(Holiday).where(Holiday.id == hol_id))
    hol = result.scalar_one_or_none()
    if not hol:
        raise HTTPException(status_code=404, detail="Holiday not found")
    await db.delete(hol)
    await commit_with_handling(db, entity="holiday", conflict_status=409)
