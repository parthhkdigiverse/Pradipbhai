import re
from datetime import date, datetime, timedelta, timezone
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, ConfigDict, Field, field_validator

_IST = timezone(timedelta(hours=5, minutes=30))


def _validate_lead_phone(v: Optional[str]) -> Optional[str]:
    if v and v.strip():
        pattern = r'^\+?[0-9\s\-\(\)]{7,20}$'
        if not re.match(pattern, v.strip()):
            raise ValueError("Invalid phone number format")
    return v


def _parse_follow_up_date(raw: Any) -> Optional[date]:
    text = str(raw or "").strip().split("T")[0].strip()
    if not text:
        return None
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def _validate_follow_ups_dates(
    v: Optional[List[Dict[str, Any]]],
) -> Optional[List[Dict[str, Any]]]:
    if v:
        max_today = max(datetime.now(timezone.utc).date(), datetime.now(_IST).date())
        for item in v:
            if isinstance(item, dict) and item.get("date"):
                parsed = _parse_follow_up_date(item["date"])
                if parsed is not None and parsed > max_today:
                    raise ValueError(
                        f"Upcoming date not allowed for follow-ups: {item['date']}"
                    )
    return v


class LeadBase(BaseModel):
    company: Optional[str] = ""
    contact: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    source: Optional[str] = "Website"
    product: Optional[str] = None
    product_id: Optional[str] = None
    category: Optional[str] = "Hot Lead"
    status: Optional[str] = "Lead"
    priority: Optional[str] = "High"
    is_hot: Optional[bool] = False
    expected_income: Optional[float] = 0.0
    created_by_user_name: Optional[str] = "Admin"
    date: Optional[str] = None
    description: Optional[str] = None
    follow_ups: Optional[List[Dict[str, Any]]] = []


class LeadCreate(LeadBase):
    id: Optional[str] = Field(default=None, max_length=50)
    company: Optional[str] = Field(default="", max_length=255)
    contact: Optional[str] = Field(default=None, max_length=255)
    email: Optional[str] = Field(default=None, max_length=255)
    phone: Optional[str] = Field(default=None, max_length=50)
    source: Optional[str] = Field(default="Website", max_length=100)
    product: Optional[str] = Field(default=None, max_length=255)
    product_id: Optional[str] = Field(default=None, max_length=50)
    category: Optional[str] = Field(default="Hot Lead", max_length=100)
    status: Optional[str] = Field(default="Lead", max_length=50)
    priority: Optional[str] = Field(default="High", max_length=50)
    created_by_user_name: Optional[str] = Field(default="Admin", max_length=255)
    date: Optional[str] = Field(default=None, max_length=50)
    description: Optional[str] = Field(default=None, max_length=5000)
    model_config = ConfigDict(extra="ignore")

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, v: Optional[str]) -> Optional[str]:
        return _validate_lead_phone(v)

    @field_validator("follow_ups")
    @classmethod
    def validate_follow_ups(
        cls, v: Optional[List[Dict[str, Any]]]
    ) -> Optional[List[Dict[str, Any]]]:
        return _validate_follow_ups_dates(v)


class LeadUpdate(BaseModel):
    company: Optional[str] = Field(default=None, max_length=255)
    contact: Optional[str] = Field(default=None, max_length=255)
    email: Optional[str] = Field(default=None, max_length=255)
    phone: Optional[str] = Field(default=None, max_length=50)
    source: Optional[str] = Field(default=None, max_length=100)
    product: Optional[str] = Field(default=None, max_length=255)
    product_id: Optional[str] = Field(default=None, max_length=50)
    category: Optional[str] = Field(default=None, max_length=100)
    status: Optional[str] = Field(default=None, max_length=50)
    priority: Optional[str] = Field(default=None, max_length=50)
    is_hot: Optional[bool] = None
    expected_income: Optional[float] = None
    created_by_user_name: Optional[str] = Field(default=None, max_length=255)
    date: Optional[str] = Field(default=None, max_length=50)
    description: Optional[str] = Field(default=None, max_length=5000)
    follow_ups: Optional[List[Dict[str, Any]]] = None
    model_config = ConfigDict(extra="ignore")

    @field_validator("follow_ups")
    @classmethod
    def validate_follow_ups(
        cls, v: Optional[List[Dict[str, Any]]]
    ) -> Optional[List[Dict[str, Any]]]:
        return _validate_follow_ups_dates(v)


class LeadOut(LeadBase):
    id: str
    model_config = ConfigDict(from_attributes=True)

    @field_validator("company", mode="before")
    @classmethod
    def coerce_company(cls, v: Any) -> str:
        return v if isinstance(v, str) else ("" if v is None else str(v))

    @field_validator("follow_ups", mode="before")
    @classmethod
    def coerce_follow_ups(cls, v: Any) -> List[Dict[str, Any]]:
        if isinstance(v, list):
            return [item for item in v if isinstance(item, dict)]
        return []
