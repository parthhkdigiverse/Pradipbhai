from datetime import date as dt_date
from typing import Optional
from pydantic import BaseModel, ConfigDict, field_validator

class HolidayBase(BaseModel):
    date: str
    name: str
    type: Optional[str] = "National"

class HolidayCreate(HolidayBase):
    id: Optional[str] = None

class HolidayOut(HolidayBase):
    id: str
    model_config = ConfigDict(from_attributes=True)


class WorkingSundayPayload(BaseModel):
    date: str

    @field_validator("date")
    @classmethod
    def validate_sunday_date(cls, v: str) -> str:
        norm = str(v).strip()[:10]
        try:
            parsed = dt_date.fromisoformat(norm)
        except ValueError as exc:
            raise ValueError("Invalid date format, expected YYYY-MM-DD") from exc
        if parsed.weekday() != 6:
            raise ValueError("Working-Sunday override date must fall on a Sunday")
        return parsed.isoformat()
