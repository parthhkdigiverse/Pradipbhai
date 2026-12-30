import copy
import fcntl
import json
import logging
import os
import re
import tempfile
import time
import uuid
from datetime import datetime, time as dt_time, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from pymongo.asynchronous.database import AsyncDatabase

from app.cache import get_cache, get_redis_client, invalidate_cache, set_cache
from app.database import COLL_ATTENDANCE, COLL_FIELD_DUTIES, COLL_JOBS, COLL_SETTINGS, COLL_STAFF, COLL_WORKLOGS
from app.db_utils import find_all_docs, find_one_doc, insert_doc, update_doc, utc_now
from app.sync_state import bump_sync_version

logger = logging.getLogger(__name__)

_IST = timezone(timedelta(hours=5, minutes=30))
_PRESENCE_CACHE_PREFIX = "presence:last_active:"
_DEFAULT_INACTIVITY_MINUTES = 15
_DISCONNECT_GRACE_SECONDS = 65  # Allow client's 60s warning modal / brief reconnects first

_server_boot_at: float = time.time()
_last_active_at: Dict[str, float] = {}
_heartbeat_capable: Set[str] = set()
_last_cache_persist: Dict[str, float] = {}
_PRESENCE_FILE_DIR = os.path.join(tempfile.gettempdir(), "alpha_presence")


def _safe_presence_path(staff_id: str) -> str:
    safe = re.sub(r"[^a-zA-Z0-9._-]", "_", staff_id)
    return os.path.join(_PRESENCE_FILE_DIR, f"{safe}.json")


def _write_file_presence(staff_id: str, ts: float, from_heartbeat: bool) -> None:
    try:
        os.makedirs(_PRESENCE_FILE_DIR, exist_ok=True)
        path = _safe_presence_path(staff_id)
        payload = {"ts": float(ts), "hb": bool(from_heartbeat or staff_id in _heartbeat_capable)}
        tmp_path = f"{path}.{os.getpid()}.tmp"
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(payload, f)
        os.replace(tmp_path, path)
    except Exception:
        pass


def _read_file_presence(staff_id: str) -> Tuple[Optional[float], bool]:
    try:
        path = _safe_presence_path(staff_id)
        if not os.path.exists(path):
            return None, False
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict) and data.get("ts") is not None:
            return float(data["ts"]), bool(data.get("hb"))
    except Exception:
        pass
    return None, False


_OUTDOOR_KEYWORDS = (
    "courier",
    "pickup",
    "pick-up",
    "drop-off",
    "dropoff",
    "outdoor",
    "visit",
    "delivery",
    "field duty",
    "out-of-office",
    "site",
    "bank",
)
_DESK_KEYWORDS = ("research", "lead", "analysis", "design", "admin", "office")
_BUILTIN_ACTIVITY_TITLES = {
    "in-office-research": "🔍 Research",
    "activity-courier-drop": "📦 Courier Drop-off",
    "activity-courier-collect": "📦 Courier Collection / Pickup",
    "activity-outdoor-visit": "🚗 Client Visit / Outdoor Duty",
    "manager-shift": "Management & Supervision",
}


def _is_outdoor_field_duty(job_id: Optional[str], field_duties_map: Dict[str, dict]) -> bool:
    """Only genuine out-of-office / courier duties are exempt from same-day PC idle checks."""
    if not job_id:
        return False
    jid = str(job_id).strip()
    if jid in ("activity-courier-drop", "activity-courier-collect", "activity-outdoor-visit"):
        return True
    duty = field_duties_map.get(jid)
    if not duty:
        return False
    name = str(duty.get("name") or "").strip().lower()
    if not name or any(kw in name for kw in _DESK_KEYWORDS):
        return False
    return any(kw in name for kw in _OUTDOOR_KEYWORDS)


def _parse_hhmm_minutes(hhmm: Optional[str]) -> Optional[int]:
    if not hhmm:
        return None
    text = str(hhmm).strip()
    try:
        parts = text.split(":")
        hour = int(parts[0])
        minute = int(parts[1]) if len(parts) > 1 else 0
        if 0 <= hour <= 23 and 0 <= minute <= 59:
            return hour * 60 + minute
    except (ValueError, IndexError):
        pass
    return None


def _parse_ist_timestamp(date_str: str, hhmm: Optional[str], fallback_ts: float) -> float:
    mins = _parse_hhmm_minutes(hhmm)
    if mins is None:
        return fallback_ts
    try:
        d_parts = [int(x) for x in str(date_str).strip()[:10].split("-")]
        dt = datetime(d_parts[0], d_parts[1], d_parts[2], mins // 60, mins % 60, tzinfo=_IST)
        return dt.timestamp()
    except Exception:
        return fallback_ts


def _compute_work_hours(punches: List[dict]) -> float:
    total_mins = 0
    for p in punches:
        if not isinstance(p, dict):
            continue
        in_m = _parse_hhmm_minutes(p.get("in"))
        out_m = _parse_hhmm_minutes(p.get("out"))
        if in_m is not None and out_m is not None and out_m >= in_m:
            total_mins += out_m - in_m
    return round(total_mins / 60.0, 2)


async def mark_staff_active(
    staff_id: str,
    *,
    idle_sec: Optional[float] = None,
    from_heartbeat: bool = False,
    force_persist: bool = False,
) -> None:
    """Record the latest active timestamp for a staff member."""
    clean_id = str(staff_id or "").strip()
    if not clean_id:
        return

    now = time.time()
    if idle_sec is not None:
        try:
            idle_val = max(0.0, float(idle_sec))
            effective = max(0.0, now - idle_val)
        except (TypeError, ValueError):
            effective = now
    else:
        effective = now

    _last_active_at[clean_id] = effective
    if from_heartbeat:
        _heartbeat_capable.add(clean_id)

    last_saved = _last_cache_persist.get(clean_id, 0.0)
    if force_persist or from_heartbeat or (now - last_saved) >= 30.0:
        _last_cache_persist[clean_id] = now
        _write_file_presence(clean_id, effective, from_heartbeat)
        try:
            await set_cache(f"{_PRESENCE_CACHE_PREFIX}{clean_id}", effective, expire_seconds=86400)
        except Exception:
            pass


async def record_ws_disconnect(staff_id: str) -> None:
    """Persist last active time when a staff member's WebSocket sessions all close."""
    clean_id = str(staff_id or "").strip()
    if not clean_id:
        return

    now = time.time()
    effective = _last_active_at.get(clean_id)
    if effective is None:
        effective = now
        _last_active_at[clean_id] = effective

    _last_cache_persist[clean_id] = now
    _write_file_presence(clean_id, effective, clean_id in _heartbeat_capable)
    try:
        await set_cache(f"{_PRESENCE_CACHE_PREFIX}{clean_id}", effective, expire_seconds=86400)
    except Exception:
        pass


async def get_effective_last_active(staff_id: str) -> Optional[float]:
    clean_id = str(staff_id or "").strip()
    if not clean_id:
        return None
    candidates: List[float] = []
    ram_ts = _last_active_at.get(clean_id)
    if ram_ts is not None:
        candidates.append(ram_ts)
    file_ts, file_hb = _read_file_presence(clean_id)
    if file_hb:
        _heartbeat_capable.add(clean_id)
    if file_ts is not None:
        candidates.append(file_ts)
    try:
        cached = await get_cache(f"{_PRESENCE_CACHE_PREFIX}{clean_id}")
        if cached is not None:
            candidates.append(float(cached))
    except Exception:
        pass
    if not candidates:
        return None
    # Prefer newest timestamp across RAM, local shared file, and Redis
    best = max(candidates)
    _last_active_at[clean_id] = best
    return best


async def sync_server_inactivity_punch_outs(
    db: AsyncDatabase,
    *,
    now_ist: Optional[datetime] = None,
) -> int:
    """
    Server-side inactivity & offline auto punch-out sweep.
    Closes open attendance punches (and pauses any linked running job + logs WorkLog)
    when a non-Admin staff member has been inactive or offline past `inactivity_timeout_minutes`.
    """
    lock_key = "lock:inactivity_sweep"
    redis_client = None
    lock_acquired = False
    flock_fd = None
    if now_ist is None:
        try:
            redis_client = await get_redis_client()
            if redis_client is not None:
                lock_acquired = bool(await redis_client.set(lock_key, "1", nx=True, ex=40))
                if not lock_acquired:
                    return 0
        except Exception:
            redis_client = None

        if redis_client is None:
            try:
                os.makedirs(_PRESENCE_FILE_DIR, exist_ok=True)
                flock_fd = open(os.path.join(_PRESENCE_FILE_DIR, ".sweep.lock"), "w")
                fcntl.flock(flock_fd.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                if flock_fd is not None:
                    flock_fd.close()
                return 0
            except Exception:
                if flock_fd is not None:
                    flock_fd.close()
                    flock_fd = None

    try:
        return await _run_sync_server_inactivity_punch_outs(db, now_ist=now_ist)
    finally:
        if flock_fd is not None:
            try:
                fcntl.flock(flock_fd.fileno(), fcntl.LOCK_UN)
                flock_fd.close()
            except Exception:
                pass
        if lock_acquired and redis_client is not None:
            try:
                await redis_client.delete(lock_key)
            except Exception:
                pass


async def _run_sync_server_inactivity_punch_outs(
    db: AsyncDatabase,
    *,
    now_ist: Optional[datetime] = None,
) -> int:
    from app.api.chat import expand_identifiers, manager

    setting = await find_one_doc(db, COLL_SETTINGS, {"id": "default"}, entity="system settings")
    enabled = True if setting is None else bool(setting.get("inactivity_timeout_enabled", True))
    if not enabled:
        return 0

    raw_timeout = (
        setting.get("inactivity_timeout_minutes")
        if setting and setting.get("inactivity_timeout_minutes")
        else _DEFAULT_INACTIVITY_MINUTES
    )
    timeout_minutes = max(1, min(180, int(raw_timeout)))
    threshold_sec = timeout_minutes * 60 + _DISCONNECT_GRACE_SECONDS

    current_ist = now_ist or datetime.now(_IST)
    now_ts = current_ist.timestamp()
    today_str = current_ist.date().isoformat()
    yesterday_str = (current_ist.date() - timedelta(days=1)).isoformat()

    all_staff = await find_all_docs(db, COLL_STAFF, entity="staff")
    staff_map: Dict[str, dict] = {}
    for emp in all_staff:
        if str(emp.get("status") or "Active").strip().lower() == "inactive":
            continue
        if str(emp.get("role") or "Employee").strip().lower() == "admin":
            continue
        if emp.get("id"):
            staff_map[emp["id"]] = emp

    if not staff_map:
        return 0

    all_field_duties = await find_all_docs(db, COLL_FIELD_DUTIES, entity="field duties")
    field_duties_map: Dict[str, dict] = {
        str(fd["id"]): fd for fd in all_field_duties if isinstance(fd, dict) and fd.get("id")
    }

    records = await find_all_docs(
        db,
        COLL_ATTENDANCE,
        {
            "date": {"$in": [yesterday_str, today_str]},
            "status": {"$nin": ["Absent", "Leave", "Holiday"]},
        },
        entity="attendance",
    )

    punched_out_count = 0
    jobs_updated = False
    notified_users: List[Tuple[set[str], str]] = []

    for att in records:
        punches = att.get("punches")
        if not isinstance(punches, list) or len(punches) == 0:
            continue

        open_indices = [idx for idx, p in enumerate(punches) if isinstance(p, dict) and not p.get("out")]
        if not open_indices:
            continue

        emp = staff_map.get(att.get("staff_id") or "")
        if not emp:
            continue

        att_date = att.get("date") or today_str
        is_stale_past_day = att_date < today_str

        # Exempt same-day outdoor/courier duties (users are away from their PC intentionally).
        # Desk duties (e.g. Research & Analysis, Lead Handling) and past-day stale punches must still sweep.
        if not is_stale_past_day and any(
            _is_outdoor_field_duty(punches[idx].get("jobId"), field_duties_map) for idx in open_indices
        ):
            continue

        emp_id = emp["id"]
        aliases = expand_identifiers(emp_id, emp.get("email"), emp.get("role"))
        is_ws_online = any(manager.active_connections.get(a) for a in aliases)
        tracked_ts = await get_effective_last_active(emp_id)

        first_open_in = punches[open_indices[0]].get("in") or att.get("check_in")
        latest_open_in = punches[open_indices[-1]].get("in") or first_open_in
        punch_in_ts = _parse_ist_timestamp(att_date, first_open_in, now_ts)
        latest_punch_in_ts = _parse_ist_timestamp(att_date, latest_open_in, punch_in_ts)

        # Account for job start/switch on the open punch as user activity
        latest_punch_event_ts = latest_punch_in_ts
        last_open_job_ms = punches[open_indices[-1]].get("jobStartedAt")
        if last_open_job_ms is not None:
            try:
                job_started_sec = float(last_open_job_ms) / 1000.0
                if punch_in_ts <= job_started_sec <= now_ts + 60.0:
                    latest_punch_event_ts = max(latest_punch_event_ts, job_started_sec)
            except (TypeError, ValueError):
                pass

        # Never carry over an older closed session's idle timestamp onto a newer punch-in
        if not is_stale_past_day and tracked_ts is not None and tracked_ts < latest_punch_event_ts:
            tracked_ts = latest_punch_event_ts
            _last_active_at[emp_id] = tracked_ts

        # Same-day session younger than the timeout threshold cannot be timed out yet
        if not is_stale_past_day and (now_ts - latest_punch_event_ts) < threshold_sec:
            continue

        if is_ws_online:
            if emp_id not in _heartbeat_capable or tracked_ts is None:
                continue
            if (now_ts - tracked_ts) < threshold_sec:
                continue
        else:
            if is_stale_past_day:
                if tracked_ts is None:
                    shift_end_mins = _parse_hhmm_minutes(emp.get("office_end_time"))
                    shift_end_hhmm = (
                        f"{shift_end_mins // 60:02d}:{shift_end_mins % 60:02d}"
                        if shift_end_mins is not None
                        else "18:00"
                    )
                    shift_end_ts = _parse_ist_timestamp(att_date, shift_end_hhmm, punch_in_ts)
                    tracked_ts = max(punch_in_ts, shift_end_ts)
            else:
                if tracked_ts is None:
                    baseline = max(_server_boot_at, latest_punch_event_ts)
                    _last_active_at[emp_id] = baseline
                    try:
                        await set_cache(f"{_PRESENCE_CACHE_PREFIX}{emp_id}", baseline, expire_seconds=86400)
                    except Exception:
                        pass
                    tracked_ts = baseline
                if (now_ts - tracked_ts) < threshold_sec:
                    continue

        end_ts = max(latest_punch_in_ts, min(now_ts, tracked_ts if tracked_ts is not None else now_ts))
        if is_stale_past_day:
            end_of_att_day = _parse_ist_timestamp(att_date, "23:59", end_ts)
            end_ts = max(punch_in_ts, min(end_ts, end_of_att_day))

        end_dt_ist = datetime.fromtimestamp(end_ts, tz=_IST)
        check_out_hhmm = end_dt_ist.strftime("%H:%M")

        new_punches = copy.deepcopy(punches)
        active_job_entries: List[Tuple[str, Optional[float], float]] = []

        for idx in open_indices:
            p_item = new_punches[idx]
            p_in_ts = _parse_ist_timestamp(att_date, p_item.get("in") or first_open_in, punch_in_ts)
            j_id = p_item.get("jobId")
            j_start_ms = p_item.get("jobStartedAt")
            if j_id:
                active_job_entries.append((str(j_id), j_start_ms, p_in_ts))
            p_item["out"] = check_out_hhmm
            p_item["jobId"] = None
            p_item["jobStartedAt"] = None

        att_updates: Dict[str, Any] = {
            "punches": new_punches,
            "check_out": check_out_hhmm,
            "work_hours": _compute_work_hours(new_punches),
        }
        if not att.get("check_in") and new_punches and isinstance(new_punches[0], dict):
            att_updates["check_in"] = new_punches[0].get("in") or ""

        await update_doc(db, COLL_ATTENDANCE, {"id": att["id"]}, att_updates, entity="attendance")

        # Pause any running job & record WorkLog just like frontend performAutoPunchOut
        for job_id, job_start_ms, p_in_ts in active_job_entries:
            start_ts = p_in_ts
            if job_start_ms is not None:
                try:
                    start_ts = float(job_start_ms) / 1000.0
                except (TypeError, ValueError):
                    pass
            elapsed_sec = max(0, int(end_ts - start_ts))

            job_title = "General Work"
            if job_id in _BUILTIN_ACTIVITY_TITLES:
                job_title = _BUILTIN_ACTIVITY_TITLES[job_id]
            elif job_id in field_duties_map:
                job_title = str(field_duties_map[job_id].get("name") or "Field Duty")
            else:
                job_obj = await find_one_doc(db, COLL_JOBS, {"id": job_id}, entity="job")
                if job_obj:
                    job_title = job_obj.get("title") or "Job Work"
                    if (job_obj.get("status") or "") in ("Progress", "In Progress"):
                        await update_doc(
                            db,
                            COLL_JOBS,
                            {"id": job_id},
                            {
                                "trackedTime": float(job_obj.get("trackedTime") or 0.0) + float(elapsed_sec),
                                "status": "Pending",
                                "startedAt": None,
                            },
                            entity="job",
                        )
                        jobs_updated = True
                elif job_id.startswith("activity-") or job_id.startswith("fd-"):
                    job_title = "Field Duty"

            if elapsed_sec > 0 or job_id != "manager-shift":
                work_log_doc = {
                    "id": f"wl-{uuid.uuid4().hex[:10]}",
                    "staff_id": emp_id,
                    "staff_name": emp.get("name") or "",
                    "job_id": job_id,
                    "job_title": job_title,
                    "date": att_date,
                    "start_time": start_ts * 1000.0,
                    "end_time": end_ts * 1000.0,
                    "duration": float(elapsed_sec),
                    "hours": round(elapsed_sec / 3600.0, 4),
                    "description": "Auto punch-out by server (inactivity/offline)",
                    "created_at": utc_now(),
                }
                await insert_doc(db, COLL_WORKLOGS, work_log_doc, entity="work log")
                jobs_updated = True

        punched_out_count += 1
        notified_users.append((aliases, check_out_hhmm))

    if punched_out_count > 0:
        await invalidate_cache("cache:attendance")
        new_ver = bump_sync_version("attendance")
        if jobs_updated:
            await invalidate_cache("cache:jobs")
            new_ver = bump_sync_version("jobs")

        try:
            for user_aliases, out_hhmm in notified_users:
                await manager.send_to_identifiers(
                    {
                        "type": "auto_punched_out",
                        "checkOut": out_hhmm,
                        "reason": "inactivity_timeout",
                    },
                    user_aliases,
                )
            await manager.broadcast({"type": "data_sync", "version": new_ver, "module": "attendance"})
        except Exception:
            pass

        logger.info("Server auto-punched out %s inactive/offline attendance session(s).", punched_out_count)

    return punched_out_count
