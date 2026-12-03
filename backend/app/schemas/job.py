from typing import Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator


def _clean_str(v: Optional[str]) -> Optional[str]:
    if v is None:
        return None
    return v.strip()


class JobBase(BaseModel):
    id: str = Field(..., min_length=1, max_length=50)
    title: Optional[str] = Field(default=None, max_length=255)
    description: Optional[str] = None
    type: Optional[str] = Field(default="Designing", max_length=50)
    clientId: Optional[str] = Field(default=None, max_length=50)
    projectId: Optional[str] = Field(default=None, max_length=50)
    productId: Optional[str] = Field(default=None, max_length=50)
    printerId: Optional[str] = Field(default=None, max_length=50)
    teamId: Optional[str] = Field(default=None, max_length=50)
    dueDate: Optional[str] = Field(default=None, max_length=50)
    totalAmount: Optional[float] = 0.0
    paidAmount: Optional[float] = 0.0
    status: Optional[str] = Field(default="Pending", max_length=50)
    paymentStatus: Optional[str] = Field(default="Unpaid", max_length=50)
    vendorEmailSent: Optional[bool] = False
    workLink: Optional[str] = Field(default=None, max_length=500)
    workLocation: Optional[str] = Field(default=None, max_length=500)
    estimatedTime: Optional[float] = None
    estimatedTimeUnit: Optional[str] = Field(default="Hours", max_length=50)
    trackedTime: Optional[float] = 0.0
    delayReason: Optional[str] = Field(default=None, max_length=500)
    createdBy: Optional[str] = Field(default="Admin", max_length=100)
    createdAt: Optional[str] = Field(default=None, max_length=50)
    startedAt: Optional[str] = Field(default=None, max_length=50)

    @field_validator("type")
    @classmethod
    def normalize_type(cls, v: Optional[str]) -> str:
        return (_clean_str(v) or "Designing")

    @field_validator("status")
    @classmethod
    def normalize_status(cls, v: Optional[str]) -> str:
        return (_clean_str(v) or "Pending")

    @field_validator("paymentStatus")
    @classmethod
    def normalize_payment_status(cls, v: Optional[str]) -> str:
        return (_clean_str(v) or "Unpaid")

    @field_validator("estimatedTimeUnit")
    @classmethod
    def normalize_time_unit(cls, v: Optional[str]) -> str:
        return (_clean_str(v) or "Hours")

    @field_validator("createdBy")
    @classmethod
    def normalize_created_by(cls, v: Optional[str]) -> str:
        return (_clean_str(v) or "Admin")


class JobCreate(JobBase):
    model_config = ConfigDict(extra="ignore")


class JobUpdate(BaseModel):
    title: Optional[str] = Field(default=None, max_length=255)
    description: Optional[str] = None
    type: Optional[str] = Field(default=None, max_length=50)
    clientId: Optional[str] = Field(default=None, max_length=50)
    projectId: Optional[str] = Field(default=None, max_length=50)
    productId: Optional[str] = Field(default=None, max_length=50)
    printerId: Optional[str] = Field(default=None, max_length=50)
    teamId: Optional[str] = Field(default=None, max_length=50)
    dueDate: Optional[str] = Field(default=None, max_length=50)
    totalAmount: Optional[float] = None
    paidAmount: Optional[float] = None
    status: Optional[str] = Field(default=None, max_length=50)
    paymentStatus: Optional[str] = Field(default=None, max_length=50)
    vendorEmailSent: Optional[bool] = None
    workLink: Optional[str] = Field(default=None, max_length=500)
    workLocation: Optional[str] = Field(default=None, max_length=500)
    estimatedTime: Optional[float] = None
    estimatedTimeUnit: Optional[str] = Field(default=None, max_length=50)
    trackedTime: Optional[float] = None
    delayReason: Optional[str] = Field(default=None, max_length=500)
    createdBy: Optional[str] = Field(default=None, max_length=100)
    createdAt: Optional[str] = Field(default=None, max_length=50)
    startedAt: Optional[str] = Field(default=None, max_length=50)
    model_config = ConfigDict(extra="ignore")


class JobOut(JobBase):
    model_config = ConfigDict(from_attributes=True)
