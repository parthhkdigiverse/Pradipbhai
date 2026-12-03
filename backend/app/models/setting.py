from sqlalchemy import Column, String, Boolean, Integer, Float
from app.database import Base


class SystemSetting(Base):
    __tablename__ = "system_settings"

    id = Column(String(50), primary_key=True, default="default")
    date_format = Column(String(30), default="DD-MM-YYYY")
    time_format = Column(String(10), default="12h")
    overtime_alerts = Column(Boolean, default=True)
    overtime_hours_limit = Column(Integer, default=40)
    auto_punch_out = Column(Boolean, default=False)
    auto_punch_out_hours_limit = Column(Integer, default=12)
    email_notifications = Column(Boolean, default=True)
    slack_integration = Column(Boolean, default=False)
    auto_convert_leads = Column(Boolean, default=True)
    inactivity_timeout_enabled = Column(Boolean, default=True)
    inactivity_timeout_minutes = Column(Integer, default=15)
    office_start_time = Column(String(10), default="09:00")
    late_buffer_minutes = Column(Integer, default=15)
    enable_late_penalty = Column(Boolean, default=True)
    late_penalty_action = Column(String(20), default="warning")
    late_penalty_amount = Column(Float, default=50.0)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "dateFormat": self.date_format or "DD-MM-YYYY",
            "timeFormat": self.time_format or "12h",
            "overtimeAlerts": bool(self.overtime_alerts),
            "overtimeHoursLimit": int(self.overtime_hours_limit or 40),
            "autoPunchOut": bool(self.auto_punch_out),
            "autoPunchOutHoursLimit": int(self.auto_punch_out_hours_limit or 12),
            "emailNotifications": bool(self.email_notifications),
            "slackIntegration": bool(self.slack_integration),
            "autoConvertLeads": bool(self.auto_convert_leads),
            "inactivityTimeoutEnabled": bool(self.inactivity_timeout_enabled),
            "inactivityTimeoutMinutes": int(self.inactivity_timeout_minutes or 15),
            "officeStartTime": self.office_start_time or "09:00",
            "lateBufferMinutes": int(self.late_buffer_minutes if self.late_buffer_minutes is not None else 15),
            "enableLatePenalty": bool(self.enable_late_penalty),
            "latePenaltyAction": self.late_penalty_action or "warning",
            "latePenaltyAmount": float(self.late_penalty_amount if self.late_penalty_amount is not None else 50.0),
        }
