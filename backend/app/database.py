import certifi
import logging
from typing import AsyncGenerator
from pymongo import AsyncMongoClient, ASCENDING, DESCENDING
from pymongo.asynchronous.database import AsyncDatabase
from app.config import settings

logger = logging.getLogger(__name__)

# Logical collection names (1:1 with legacy table names)
COLL_STAFF = "staff"
COLL_CLIENTS = "clients"
COLL_PROJECTS = "projects"
COLL_JOBS = "jobs"
COLL_INVOICES = "invoices"
COLL_PAYROLL = "payroll_records"
COLL_DAILY_PROGRESS = "daily_progress"
COLL_CHAT = "chat_messages"
COLL_LEADS = "leads"
COLL_VENDORS = "vendors"
COLL_PRODUCTS = "products"
COLL_ATTENDANCE = "attendance"
COLL_HOLIDAYS = "holidays"
COLL_WORKING_SUNDAYS = "working_sundays"
COLL_LEAVE_REQUESTS = "leave_requests"
COLL_LEAVE_BALANCES = "leave_balances"
COLL_WORKLOGS = "work_logs"
COLL_PERMISSIONS = "role_permissions"
COLL_RESTRICTIONS = "access_restrictions"
COLL_FIELD_DUTIES = "field_duties"
COLL_EOM = "employee_of_month"
COLL_SETTINGS = "system_settings"

# Shared physical collection for low-volume & configuration collections (keeps total cluster collections low)
COLL_META = "crm_meta"
META_NAMESPACES = {
    COLL_PROJECTS,
    COLL_PAYROLL,
    COLL_VENDORS,
    COLL_PRODUCTS,
    COLL_HOLIDAYS,
    COLL_WORKING_SUNDAYS,
    COLL_LEAVE_REQUESTS,
    COLL_LEAVE_BALANCES,
    COLL_PERMISSIONS,
    COLL_RESTRICTIONS,
    COLL_FIELD_DUTIES,
    COLL_EOM,
    COLL_SETTINGS,
}


def _build_mongo_client() -> AsyncMongoClient:
    url = (settings.MONGO_URL or "").strip()
    kwargs: dict = {
        "maxPoolSize": 50,
        "minPoolSize": 2,
        "serverSelectionTimeoutMS": 8000,
        "connectTimeoutMS": 10000,
        "socketTimeoutMS": 20000,
        "retryWrites": True,
    }
    lower_url = url.lower()
    if lower_url.startswith("mongodb+srv://") or "tls=true" in lower_url or "ssl=true" in lower_url:
        kwargs["tlsCAFile"] = certifi.where()
    return AsyncMongoClient(url, **kwargs)


mongo_client: AsyncMongoClient = _build_mongo_client()


def get_mongo_db() -> AsyncDatabase:
    return mongo_client[settings.MONGO_DB]


async def get_db() -> AsyncGenerator[AsyncDatabase, None]:
    yield get_mongo_db()


async def close_db() -> None:
    try:
        await mongo_client.close()
    except Exception as exc:
        logger.warning("MongoDB close notice: %s", exc)


async def init_db() -> None:
    """Create MongoDB indexes and ensure initial seed records exist when empty."""
    db = get_mongo_db()

    index_specs = [
        (COLL_STAFF, [("id", ASCENDING)], {"unique": True}),
        (COLL_STAFF, [("email", ASCENDING)], {}),
        (COLL_CLIENTS, [("id", ASCENDING)], {"unique": True}),
        (COLL_CLIENTS, [("created_at", DESCENDING), ("id", ASCENDING)], {}),
        (COLL_LEADS, [("id", ASCENDING)], {"unique": True}),
        (COLL_LEADS, [("created_at", DESCENDING), ("id", ASCENDING)], {}),
        (COLL_JOBS, [("id", ASCENDING)], {"unique": True}),
        (COLL_JOBS, [("createdAt", DESCENDING), ("id", DESCENDING)], {}),
        (COLL_INVOICES, [("id", ASCENDING)], {"unique": True}),
        (COLL_INVOICES, [("invoice_number", ASCENDING)], {"unique": True}),
        (COLL_INVOICES, [("client_id", ASCENDING)], {}),
        (COLL_INVOICES, [("date", DESCENDING), ("created_at", DESCENDING)], {}),
        (COLL_DAILY_PROGRESS, [("id", ASCENDING)], {"unique": True}),
        (COLL_ATTENDANCE, [("id", ASCENDING)], {"unique": True}),
        (COLL_ATTENDANCE, [("staff_id", ASCENDING), ("date", ASCENDING)], {}),
        (COLL_ATTENDANCE, [("date", ASCENDING)], {}),
        (COLL_WORKLOGS, [("id", ASCENDING)], {"unique": True}),
        (COLL_WORKLOGS, [("staff_id", ASCENDING), ("date", ASCENDING)], {}),
        (COLL_WORKLOGS, [("date", DESCENDING), ("start_time", DESCENDING)], {}),
        (COLL_CHAT, [("id", ASCENDING)], {"unique": True}),
        (COLL_CHAT, [("sender", ASCENDING), ("contact_id", ASCENDING), ("created_at", ASCENDING)], {}),
        (COLL_CHAT, [("contact_id", ASCENDING), ("status", ASCENDING)], {}),
        (COLL_CHAT, [("created_at", DESCENDING)], {}),
        (COLL_META, [("_ns", ASCENDING), ("id", ASCENDING)], {}),
        (COLL_META, [("_ns", ASCENDING), ("staff_id", ASCENDING)], {}),
        (COLL_META, [("_ns", ASCENDING), ("date", ASCENDING)], {}),
    ]

    for coll_name, keys, opts in index_specs:
        try:
            await db[coll_name].create_index(keys, **opts)
        except Exception as exc:
            logger.warning("Mongo index notice for %s (%s): %s", coll_name, keys, exc)

    try:
        from datetime import datetime, timezone
        from app.db_utils import insert_doc, count_docs

        if await count_docs(db, COLL_STAFF) == 0:
            from app.security import hash_password, encrypt_password_for_admin
            await insert_doc(
                db,
                COLL_STAFF,
                {
                    "id": "emp-admin",
                    "name": "Admin",
                    "role": "Admin",
                    "email": "admin@alphacreative.com",
                    "phone": "+1 (555) 019-2834",
                    "status": "Active",
                    "join_date": "2024-01-01",
                    "base_salary": 120000.0,
                    "password": hash_password("password"),
                    "encrypted_password": encrypt_password_for_admin("password"),
                    "permissions": None,
                    "department": None,
                    "address": None,
                    "avatar_url": None,
                    "office_start_time": None,
                    "office_end_time": None,
                    "created_at": datetime.now(timezone.utc),
                },
                entity="staff seed",
            )

        if await count_docs(db, COLL_HOLIDAYS) == 0:
            now = datetime.now(timezone.utc)
            for hol in (
                {"id": "hol-001", "date": "2026-01-01", "name": "New Year's Day", "type": "National", "created_at": now},
                {"id": "hol-002", "date": "2026-07-04", "name": "Independence Day", "type": "National", "created_at": now},
                {"id": "hol-003", "date": "2026-12-25", "name": "Christmas Day", "type": "National", "created_at": now},
            ):
                await insert_doc(db, COLL_HOLIDAYS, hol, entity="holiday seed")

        if await count_docs(db, COLL_FIELD_DUTIES) == 0:
            for fd in (
                {"id": "activity-courier-drop", "name": "📦 Courier Drop-off (Field Duty)", "auto_logout": True},
                {"id": "activity-courier-collect", "name": "📦 Courier Collection / Pickup", "auto_logout": True},
                {"id": "activity-outdoor-visit", "name": "🚗 Client Visit / Outdoor Duty", "auto_logout": True},
            ):
                await insert_doc(db, COLL_FIELD_DUTIES, fd, entity="field duty seed")
    except Exception as exc:
        logger.warning("MongoDB initial seed notice: %s", exc)
