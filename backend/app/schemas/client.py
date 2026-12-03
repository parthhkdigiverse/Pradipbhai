from typing import Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator


def _strip_optional(v: Optional[str]) -> Optional[str]:
    if v is None:
        return None
    stripped = v.strip()
    return stripped if stripped else None


class ClientBase(BaseModel):
    name: Optional[str] = Field(default=None, max_length=255)
    contact: Optional[str] = Field(default=None, max_length=255)
    company: Optional[str] = Field(default=None, max_length=255)
    email: Optional[str] = Field(default=None, max_length=255)
    phone: Optional[str] = Field(default=None, max_length=50)
    status: Optional[str] = Field(default="Onboarding", max_length=50)
    trafficLight: Optional[str] = Field(default="Green", max_length=50)
    advanceRequired: Optional[int] = 0
    billingType: Optional[str] = Field(default="Monthly Billing", max_length=50)
    workStartAllowed: Optional[bool] = True
    deliveryAllowed: Optional[bool] = True
    clientSince: Optional[str] = Field(default=None, max_length=50)

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, v: Optional[str]) -> Optional[str]:
        return _strip_optional(v)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return v.strip()

    @field_validator("status")
    @classmethod
    def normalize_status(cls, v: Optional[str]) -> str:
        return _strip_optional(v) or "Onboarding"

    @field_validator("trafficLight")
    @classmethod
    def normalize_traffic_light(cls, v: Optional[str]) -> str:
        return _strip_optional(v) or "Green"

    @field_validator("billingType")
    @classmethod
    def normalize_billing_type(cls, v: Optional[str]) -> str:
        return _strip_optional(v) or "Monthly Billing"


class ClientCreate(ClientBase):
    id: Optional[str] = Field(default=None, max_length=50)
    model_config = ConfigDict(extra="ignore")


class ClientUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=255)
    contact: Optional[str] = Field(default=None, max_length=255)
    company: Optional[str] = Field(default=None, max_length=255)
    email: Optional[str] = Field(default=None, max_length=255)
    phone: Optional[str] = Field(default=None, max_length=50)
    status: Optional[str] = Field(default=None, max_length=50)
    trafficLight: Optional[str] = Field(default=None, max_length=50)
    advanceRequired: Optional[int] = None
    billingType: Optional[str] = Field(default=None, max_length=50)
    workStartAllowed: Optional[bool] = None
    deliveryAllowed: Optional[bool] = None
    clientSince: Optional[str] = Field(default=None, max_length=50)
    model_config = ConfigDict(extra="ignore")

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, v: Optional[str]) -> Optional[str]:
        return _strip_optional(v)


class ClientOut(ClientBase):
    id: str
    model_config = ConfigDict(from_attributes=True)
