from typing import Optional, Literal
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from pymongo.asynchronous.database import AsyncDatabase

from app.database import COLL_SETTINGS, get_db
from app.db_utils import find_one_doc, upsert_doc
from app.models.setting import setting_doc_to_dict
from app.models.staff import Staff
from app.api.deps import require_permission
from app.cache import get_cache, set_cache, invalidate_cache

router = APIRouter(prefix="/settings", tags=["System Settings"])
CACHE_KEY_SETTINGS = "cache:settings:default"


class SystemSettingsUpdate(BaseModel):
    dateFormat: Optional[Literal["DD-MM-YYYY", "DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD", "MMM DD, YYYY"]] = None
    timeFormat: Optional[Literal["12h", "24h"]] = None
    overtimeAlerts: Optional[bool] = None
    overtimeHoursLimit: Optional[int] = Field(default=None, ge=1, le=168)
    autoPunchOut: Optional[bool] = None
    autoPunchOutHoursLimit: Optional[int] = Field(default=None, ge=1, le=24)
    emailNotifications: Optional[bool] = None
    slackIntegration: Optional[bool] = None
    autoConvertLeads: Optional[bool] = None
    inactivityTimeoutEnabled: Optional[bool] = None
    inactivityTimeoutMinutes: Optional[int] = Field(default=None, ge=1, le=180)
    officeStartTime: Optional[str] = None
    lateBufferMinutes: Optional[int] = Field(default=None, ge=0, le=120)
    enableLatePenalty: Optional[bool] = None
    latePenaltyAction: Optional[Literal["warning", "deduction", "half_day"]] = None
    latePenaltyAmount: Optional[float] = Field(default=None, ge=0.0)


@router.get("")
async def get_system_settings(db: AsyncDatabase = Depends(get_db)):
    cached = await get_cache(CACHE_KEY_SETTINGS)
    if cached is not None:
        return cached

    setting = await find_one_doc(db, COLL_SETTINGS, {"id": "default"}, entity="system settings")
    data = setting_doc_to_dict(setting)
    await set_cache(CACHE_KEY_SETTINGS, data, expire_seconds=120)
    return data


@router.put("")
async def update_system_settings(
    payload: SystemSettingsUpdate,
    db: AsyncDatabase = Depends(get_db),
    _current_user: Staff = Depends(require_permission("Change System Settings")),
):
    field_map = {
        "dateFormat": "date_format",
        "timeFormat": "time_format",
        "overtimeAlerts": "overtime_alerts",
        "overtimeHoursLimit": "overtime_hours_limit",
        "autoPunchOut": "auto_punch_out",
        "autoPunchOutHoursLimit": "auto_punch_out_hours_limit",
        "emailNotifications": "email_notifications",
        "slackIntegration": "slack_integration",
        "autoConvertLeads": "auto_convert_leads",
        "inactivityTimeoutEnabled": "inactivity_timeout_enabled",
        "inactivityTimeoutMinutes": "inactivity_timeout_minutes",
        "officeStartTime": "office_start_time",
        "lateBufferMinutes": "late_buffer_minutes",
        "enableLatePenalty": "enable_late_penalty",
        "latePenaltyAction": "late_penalty_action",
        "latePenaltyAmount": "late_penalty_amount",
    }

    updates = {"id": "default"}
    for camel_key, snake_key in field_map.items():
        val = getattr(payload, camel_key)
        if val is not None:
            updates[snake_key] = val

    saved_doc = await upsert_doc(
        db,
        COLL_SETTINGS,
        {"id": "default"},
        updates,
        pk_value="default",
        entity="system settings",
    )
    await invalidate_cache(CACHE_KEY_SETTINGS)
    return setting_doc_to_dict(saved_doc)
