from typing import Any, Dict


def setting_doc_to_dict(doc: Dict[str, Any] | None) -> Dict[str, Any]:
    src = doc or {}
    return {
        "id": src.get("id") or "default",
        "dateFormat": src.get("date_format") or "DD-MM-YYYY",
        "timeFormat": src.get("time_format") or "12h",
        "overtimeAlerts": True if src.get("overtime_alerts") is None else bool(src.get("overtime_alerts")),
        "overtimeHoursLimit": int(src.get("overtime_hours_limit") if src.get("overtime_hours_limit") is not None else 40),
        "autoPunchOut": bool(src.get("auto_punch_out", False)),
        "autoPunchOutHoursLimit": int(src.get("auto_punch_out_hours_limit") if src.get("auto_punch_out_hours_limit") is not None else 12),
        "emailNotifications": True if src.get("email_notifications") is None else bool(src.get("email_notifications")),
        "slackIntegration": bool(src.get("slack_integration", False)),
        "autoConvertLeads": True if src.get("auto_convert_leads") is None else bool(src.get("auto_convert_leads")),
        "inactivityTimeoutEnabled": True if src.get("inactivity_timeout_enabled") is None else bool(src.get("inactivity_timeout_enabled")),
        "inactivityTimeoutMinutes": int(src.get("inactivity_timeout_minutes") or 15),
        "officeStartTime": src.get("office_start_time") or "09:00",
        "lateBufferMinutes": int(src.get("late_buffer_minutes") if src.get("late_buffer_minutes") is not None else 15),
        "enableLatePenalty": True if src.get("enable_late_penalty") is None else bool(src.get("enable_late_penalty")),
        "latePenaltyAction": src.get("late_penalty_action") or "warning",
        "latePenaltyAmount": float(src.get("late_penalty_amount") if src.get("late_penalty_amount") is not None else 50.0),
    }
