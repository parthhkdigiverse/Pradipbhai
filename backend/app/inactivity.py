import asyncio
import copy
import hashlib
import json
import logging
import math
import os
import re
import tempfile
import time
import uuid
from datetime import date as dt_date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

try:
    import fcntl  # type: ignore
except ImportError:  # Windows does not provide fcntl
    fcntl = None

from pymongo.asynchronous.database import AsyncDatabase

from app.cache import get_cache, get_redis_client, invalidate_cache, set_cache
from app.database import (
    COLL_ATTENDANCE,
    COLL_DAILY_PROGRESS,
    COLL_FIELD_DUTIES,
    COLL_JOBS,
    COLL_SETTINGS,
    COLL_STAFF,
    COLL_WORKLOGS,
)
from app.db_utils import ci_exact_regex, find_all_docs, find_one_doc, insert_doc, insert_if_absent_doc, update_doc, utc_now
from app.sync_state import bump_sync_version

logger = logging.getLogger(__name__)

_IST = timezone(timedelta(hours=5, minutes=30))
_PRESENCE_CACHE_PREFIX = "presence:last_active:"
_DEFAULT_INACTIVITY_MINUTES = 15
_DEFAULT_MAX_SHIFT_HOURS = 12
_HARD_FORGOTTEN_SHIFT_CAP_SECONDS = 16 * 3600
_DISCONNECT_GRACE_SECONDS = 65  # Allow client's 60s warning modal / brief reconnects first
_MIN_HEARTBEAT_GAP_SECONDS = 4.0

_server_boot_at: float = time.time()
_last_active_at: Dict[str, float] = {}
_last_heartbeat_rx_at: Dict[str, float] = {}
_heartbeat_capable: Set[str] = set()
_last_cache_persist: Dict[str, float] = {}
_PRESENCE_FILE_DIR = os.path.join(tempfile.gettempdir(), "alpha_presence")
_local_async_lock = asyncio.Lock()
_key_async_locks: Dict[str, asyncio.Lock] = {}
_dp_sync_locks: Dict[str, asyncio.Lock] = {}


def _get_key_async_lock(lock_key: str) -> asyncio.Lock:
    lock = _key_async_locks.get(lock_key)
    if lock is None:
        lock = asyncio.Lock()
        _key_async_locks[lock_key] = lock
    return lock


def _get_dp_sync_lock(date_str: str, emp_name: str) -> asyncio.Lock:
    key = f"{date_str}:{emp_name.strip().lower()}"
    lock = _dp_sync_locks.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _dp_sync_locks[key] = lock
    return lock

# Whole-word matching avoids false exemptions on words like "Website", "Banking", or "Composite".
_DESK_PATTERN = re.compile(
    r"\b(?:research|lead|leads|analysis|design|designing|data\s*entry|admin|office|website|maintenance|update|print\s*work|composite|editing|seo|development)\b",
    re.IGNORECASE,
)
_OUTDOOR_PATTERN = re.compile(
    r"\b(?:courier|pickup|pick-up|drop-off|dropoff|outdoor|client\s*visit|site\s*visit|field\s*duty|out[- ]of[- ]office|delivery)\b"
    r"|\bbank\s*(?:visit|work|deposit|errand)\b",
    re.IGNORECASE,
)
_BUILTIN_ACTIVITY_TITLES = {
    "in-office-research": "🔍 Research",
    "activity-courier-drop": "📦 Courier Drop-off",
    "activity-courier-collect": "📦 Courier Collection / Pickup",
    "activity-outdoor-visit": "🚗 Client Visit / Outdoor Duty",
    "manager-shift": "Management & Supervision",
}


def _acquire_file_lock(lock_path: str) -> Any:
    """Cross-platform non-blocking advisory lock (fcntl on POSIX, exclusive create on Windows)."""
    os.makedirs(os.path.dirname(lock_path), exist_ok=True)
    if fcntl is not None:
        fd = open(lock_path, "w", encoding="utf-8")
        try:
            fcntl.flock(fd.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            return ("fcntl", fd, lock_path)
        except BlockingIOError:
            fd.close()
            return None
        except Exception:
            fd.close()
            return None

    # Windows / fallback: O_CREAT | O_EXCL lock file with stale recovery (>120s)
    try:
        if os.path.exists(lock_path) and (time.time() - os.path.getmtime(lock_path)) > 120.0:
            os.remove(lock_path)
    except OSError:
        pass
    try:
        raw_fd = os.open(lock_path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        os.write(raw_fd, str(os.getpid()).encode("ascii", errors="ignore"))
        os.close(raw_fd)
        return ("excl", None, lock_path)
    except FileExistsError:
        return None
    except OSError:
        return None


def _release_file_lock(handle: Any) -> None:
    if not handle:
        return
    kind, fd, lock_path = handle
    if kind == "fcntl" and fd is not None:
        try:
            if fcntl is not None:
                fcntl.flock(fd.fileno(), fcntl.LOCK_UN)
            fd.close()
        except Exception:
            pass
    elif kind == "excl" and lock_path:
        try:
            if os.path.exists(lock_path):
                os.remove(lock_path)
        except OSError:
            pass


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
    name = str(duty.get("name") or "").strip()
    if not name or _DESK_PATTERN.search(name):
        return False
    return bool(_OUTDOOR_PATTERN.search(name))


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
        if in_m is not None and out_m is not None:
            if out_m >= in_m:
                total_mins += out_m - in_m
            else:
                # Support overnight punch segment if ever stored on single day record
                total_mins += (1440 - in_m) + out_m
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
    if from_heartbeat and not force_persist:
        prev_rx = _last_heartbeat_rx_at.get(clean_id, 0.0)
        if (now - prev_rx) < _MIN_HEARTBEAT_GAP_SECONDS:
            return
        _last_heartbeat_rx_at[clean_id] = now

    if idle_sec is not None:
        try:
            idle_val = float(idle_sec)
            if not math.isfinite(idle_val):
                idle_val = 0.0
            idle_val = max(0.0, min(86400.0, idle_val))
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
    # If the client never sent activity heartbeats (e.g. legacy tab), use disconnect time
    # instead of a stale initial-connect timestamp that would wipe out worked hours.
    if clean_id not in _heartbeat_capable:
        effective = now
        _last_active_at[clean_id] = effective
    else:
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


async def _sync_daily_progress_entry(
    db: AsyncDatabase,
    *,
    staff_name: str,
    staff_role: str,
    date_str: str,
    task_title: str,
    duration_sec: int,
) -> Optional[dict]:
    """Ensure Daily Progress captures the completed/auto-closed task and hours without duplicate rows."""
    clean_name = str(staff_name or "").strip()
    clean_task = str(task_title or "").strip()
    if not clean_name or not clean_task or clean_task == "N/A":
        return None

    added_hours = round(max(0.0, duration_sec / 3600.0), 1)
    if duration_sec > 0 and added_hours == 0.0:
        added_hours = 0.1

    dp_lock = _get_dp_sync_lock(date_str, clean_name)
    async with dp_lock:
        det_prog_id = f"prog-{hashlib.sha1(f'{clean_name.lower()}:{date_str}'.encode('utf-8')).hexdigest()[:10]}"
        new_doc = {
            "id": det_prog_id,
            "employee_name": clean_name,
            "role": staff_role or "Employee",
            "date": date_str,
            "submitted_at": datetime.now(_IST).strftime("%H:%M"),
            "tasks_done": [clean_task],
            "tasks_pending": [],
            "hours_logged": added_hours,
            "verification_status": "Pending",
            "rating": 0,
            "created_at": utc_now(),
        }
        prog_doc, inserted = await insert_if_absent_doc(
            db,
            COLL_DAILY_PROGRESS,
            {"date": date_str, "employee_name": ci_exact_regex(clean_name)},
            new_doc,
            entity="daily progress report",
        )
        if inserted or not prog_doc:
            return prog_doc

        curr_done = list(prog_doc.get("tasks_done") or [])
        if clean_task not in curr_done:
            curr_done.append(clean_task)
        curr_hours = float(prog_doc.get("hours_logged") or 0.0)
        new_hours = round(curr_hours + added_hours, 1)
        return await update_doc(
            db,
            COLL_DAILY_PROGRESS,
            {"id": prog_doc["id"]},
            {"tasks_done": curr_done, "hours_logged": new_hours},
            entity="daily progress report",
        )


async def close_open_attendance_session(
    db: AsyncDatabase,
    att: dict,
    emp: dict,
    *,
    end_ts: float,
    worklog_description: str,
    field_duties_map: Dict[str, dict],
) -> Dict[str, Any]:
    """
    Atomically close open punches on `att` at `end_ts` (handling overnight midnight split),
    pause any linked running job, insert one deduplicated WorkLog, and sync Daily Progress.
    """
    punches = att.get("punches")
    if not isinstance(punches, list) or len(punches) == 0:
        return {"closed": False, "jobs_updated": False, "dp_updated": False, "check_out": None}

    open_indices = [idx for idx, p in enumerate(punches) if isinstance(p, dict) and not p.get("out")]
    if not open_indices:
        return {"closed": False, "jobs_updated": False, "dp_updated": False, "check_out": None}

    emp_id = str(emp.get("id") or att.get("staff_id") or "")
    emp_name = str(emp.get("name") or att.get("staff_name") or "")
    emp_role = str(emp.get("role") or "Employee")
    att_date = str(att.get("date") or datetime.now(_IST).date().isoformat()).strip()[:10]
    first_open_in = punches[open_indices[0]].get("in") or att.get("check_in") or "09:00"
    punch_in_ts = _parse_ist_timestamp(att_date, first_open_in, end_ts)

    end_ts = max(punch_in_ts, end_ts)
    end_dt_ist = datetime.fromtimestamp(end_ts, tz=_IST)
    end_date_str = end_dt_ist.date().isoformat()
    check_out_hhmm = end_dt_ist.strftime("%H:%M")

    # Determine whether this session genuinely crossed midnight (overnight shift)
    try:
        att_date_obj = dt_date.fromisoformat(att_date)
    except ValueError:
        att_date_obj = end_dt_ist.date()

    crossed_midnight = end_dt_ist.date() > att_date_obj
    close_on_att_hhmm = "23:59" if crossed_midnight else check_out_hhmm

    new_punches = copy.deepcopy(punches)
    active_job_entries: List[Tuple[str, Optional[float], float]] = []

    for idx in open_indices:
        p_item = new_punches[idx]
        p_in_ts = _parse_ist_timestamp(att_date, p_item.get("in") or first_open_in, punch_in_ts)
        j_id = p_item.get("jobId")
        j_start_ms = p_item.get("jobStartedAt")
        if j_id:
            active_job_entries.append((str(j_id), j_start_ms, p_in_ts))
        p_item["out"] = close_on_att_hhmm
        p_item["jobId"] = None
        p_item["jobStartedAt"] = None

    att_updates: Dict[str, Any] = {
        "punches": new_punches,
        "check_out": close_on_att_hhmm,
        "work_hours": _compute_work_hours(new_punches),
    }
    if not att.get("check_in") and new_punches and isinstance(new_punches[0], dict):
        att_updates["check_in"] = new_punches[0].get("in") or ""

    claimed_att = await update_doc(
        db,
        COLL_ATTENDANCE,
        {
            "id": att["id"],
            "punches": {"$elemMatch": {"$or": [{"out": ""}, {"out": None}, {"out": {"$exists": False}}]}},
        },
        att_updates,
        entity="attendance",
    )
    if not claimed_att:
        return {"closed": False, "jobs_updated": False, "dp_updated": False, "check_out": None}

    # Handle shifts crossing one or more midnights safely without skipping intermediate days
    if crossed_midnight:
        cur_day = att_date_obj + timedelta(days=1)
        while cur_day <= end_dt_ist.date():
            day_str = cur_day.isoformat()
            is_final_day = cur_day == end_dt_ist.date()
            seg_out = check_out_hhmm if is_final_day else "23:59"
            if is_final_day and seg_out == "00:00":
                break
            next_att = await find_one_doc(
                db,
                COLL_ATTENDANCE,
                {"staff_id": emp_id, "date": day_str},
                entity="attendance",
            )
            cont_punch = {"in": "00:00", "out": seg_out, "jobId": None, "jobStartedAt": None}
            if next_att:
                next_punches = copy.deepcopy(next_att.get("punches") or [])
                next_punches.insert(0, cont_punch)
                await update_doc(
                    db,
                    COLL_ATTENDANCE,
                    {"id": next_att["id"]},
                    {
                        "status": next_att.get("status") if next_att.get("status") not in (None, "", "Absent", "Unmarked") else "Present",
                        "check_in": next_att.get("check_in") or "00:00",
                        "check_out": next_att.get("check_out") or seg_out,
                        "punches": next_punches,
                        "work_hours": _compute_work_hours(next_punches),
                    },
                    entity="attendance",
                )
            else:
                await insert_doc(
                    db,
                    COLL_ATTENDANCE,
                    {
                        "id": f"att-ovr-{uuid.uuid4().hex[:8]}",
                        "staff_id": emp_id,
                        "staff_name": emp_name,
                        "date": day_str,
                        "check_in": "00:00",
                        "check_out": seg_out,
                        "work_hours": _compute_work_hours([cont_punch]),
                        "overtime_hours": 0.0,
                        "status": "Present",
                        "punches": [cont_punch],
                        "is_late": False,
                        "late_minutes": 0,
                        "penalty_amount": 0.0,
                        "created_at": utc_now(),
                    },
                    entity="attendance",
                )
            cur_day += timedelta(days=1)

    jobs_updated = False
    dp_updated = False

    if not active_job_entries and emp_role.lower() == "manager":
        active_job_entries.append(("manager-shift", None, punch_in_ts))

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
            # Prevent duplicate WorkLogs deterministically across concurrent retries or close timestamps
            session_key = f"{att['id']}:{job_id}:{int(round(start_ts))}"
            auto_wl_id = f"wl-{hashlib.sha1(session_key.encode('utf-8')).hexdigest()[:12]}"
            existing_wls = await find_all_docs(
                db,
                COLL_WORKLOGS,
                {"staff_id": emp_id, "date": att_date, "job_id": job_id},
                entity="work log",
            )
            already_logged = any(
                w.get("id") == auto_wl_id
                or (w.get("session_key") and w.get("session_key") == session_key)
                or (
                    w.get("start_time") is not None
                    and w.get("end_time") is not None
                    and abs(float(w["start_time"]) - start_ts * 1000.0) <= 60_000.0
                    and abs(float(w["end_time"]) - end_ts * 1000.0) <= 15_000.0
                )
                for w in existing_wls
            )
            if not already_logged:
                work_log_doc = {
                    "id": auto_wl_id,
                    "session_key": session_key,
                    "staff_id": emp_id,
                    "staff_name": emp_name,
                    "job_id": job_id,
                    "job_title": job_title,
                    "date": att_date,
                    "start_time": start_ts * 1000.0,
                    "end_time": end_ts * 1000.0,
                    "duration": float(elapsed_sec),
                    "hours": round(elapsed_sec / 3600.0, 4),
                    "description": worklog_description,
                    "created_at": utc_now(),
                }
                _, wl_inserted = await insert_if_absent_doc(
                    db,
                    COLL_WORKLOGS,
                    {"$or": [{"id": auto_wl_id}, {"session_key": session_key}]},
                    work_log_doc,
                    entity="work log",
                )
                if wl_inserted:
                    jobs_updated = True

        dp_doc = await _sync_daily_progress_entry(
            db,
            staff_name=emp_name,
            staff_role=emp_role,
            date_str=end_date_str if crossed_midnight else att_date,
            task_title=job_title,
            duration_sec=elapsed_sec,
        )
        if dp_doc:
            dp_updated = True

    return {
        "closed": True,
        "jobs_updated": jobs_updated,
        "dp_updated": dp_updated,
        "check_out": check_out_hhmm,
    }


def resolve_forgotten_punch_end_ts(
    emp: dict,
    att_date: str,
    latest_punch_in_ts: float,
    now_ts: float,
    *,
    tracked_ts_same_day: Optional[float] = None,
) -> float:
    """
    Bound an old forgotten open punch to its own calendar date (`att_date`)
    at `office_end_time` (or same-day `tracked_ts`), never stretching across multiple days.
    """
    shift_end_mins = _parse_hhmm_minutes(emp.get("office_end_time"))
    shift_end_hhmm = (
        f"{shift_end_mins // 60:02d}:{shift_end_mins % 60:02d}"
        if shift_end_mins is not None
        else "18:00"
    )
    shift_end_ts = _parse_ist_timestamp(att_date, shift_end_hhmm, latest_punch_in_ts)
    att_eod_ts = _parse_ist_timestamp(att_date, "23:59", latest_punch_in_ts)
    target = shift_end_ts if shift_end_ts >= latest_punch_in_ts else att_eod_ts
    if tracked_ts_same_day is not None and latest_punch_in_ts <= tracked_ts_same_day <= att_eod_ts:
        target = tracked_ts_same_day
    return max(latest_punch_in_ts, min(now_ts, target, att_eod_ts))


async def acquire_sweep_or_punch_lock(
    staff_id: Optional[str] = None,
    *,
    wait_timeout_sec: float = 0.0,
) -> Tuple[Any, Any]:
    """
    Acquire an exclusive per-key lock (in-process asyncio.Lock + Redis NX / file lock).
    When `wait_timeout_sec > 0`, retries cleanly until the lock is obtained or deadline expires.
    Returns `(lock_meta, file_lock)` on success or `(None, None)` when contended/timed out;
    callers MUST NOT proceed if `(None, None)` is returned.
    """
    lock_key = f"lock:autopunch:{staff_id}" if staff_id else "lock:inactivity_sweep"
    async_lock = _get_key_async_lock(lock_key)
    deadline = time.monotonic() + max(0.0, float(wait_timeout_sec))

    while True:
        acquired_local = False
        if not async_lock.locked():
            await async_lock.acquire()
            acquired_local = True
        elif wait_timeout_sec > 0:
            rem = deadline - time.monotonic()
            if rem <= 0:
                return None, None
            try:
                await asyncio.wait_for(async_lock.acquire(), timeout=rem)
                acquired_local = True
            except asyncio.TimeoutError:
                return None, None
        else:
            return None, None

        redis_client = None
        redis_available = False
        redis_acquired = False
        file_lock = None
        lock_token = uuid.uuid4().hex
        try:
            try:
                redis_client = await get_redis_client()
                if redis_client is not None:
                    redis_available = True
                    redis_acquired = bool(await redis_client.set(lock_key, lock_token, nx=True, ex=45))
            except Exception:
                redis_client = None
                redis_available = False
                redis_acquired = False

            if redis_acquired:
                return (
                    {"redis": redis_client, "key": lock_key, "token": lock_token, "async_lock": async_lock},
                    None,
                )

            if not redis_available:
                lock_name = f".{re.sub(r'[^a-zA-Z0-9._-]', '_', staff_id or 'sweep')}.lock"
                file_lock = _acquire_file_lock(os.path.join(_PRESENCE_FILE_DIR, lock_name))
                if file_lock is not None:
                    return (
                        {"redis": None, "key": lock_key, "token": lock_token, "async_lock": async_lock},
                        file_lock,
                    )
        except Exception:
            _release_file_lock(file_lock)

        if acquired_local and async_lock.locked():
            async_lock.release()

        rem = deadline - time.monotonic()
        if rem <= 0:
            return None, None
        await asyncio.sleep(min(0.05, rem))


async def release_sweep_or_punch_lock(redis_info: Any, file_lock: Any) -> None:
    _release_file_lock(file_lock)
    if isinstance(redis_info, dict):
        redis_client = redis_info.get("redis")
        lock_key = redis_info.get("key")
        lock_token = redis_info.get("token")
        if redis_client is not None and lock_key:
            try:
                if lock_token and hasattr(redis_client, "eval"):
                    await redis_client.eval(
                        "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
                        1,
                        lock_key,
                        lock_token,
                    )
                else:
                    await redis_client.delete(lock_key)
            except Exception:
                pass
        async_lock = redis_info.get("async_lock")
        redis_info["async_lock"] = None
        if async_lock is not None and async_lock.locked():
            async_lock.release()
    elif redis_info and isinstance(redis_info, tuple) and redis_info[0] is not None:
        redis_client, lock_key = redis_info
        try:
            await redis_client.delete(lock_key)
        except Exception:
            pass


async def sync_server_inactivity_punch_outs(
    db: AsyncDatabase,
    *,
    now_ist: Optional[datetime] = None,
) -> int:
    """
    Server-side inactivity, offline, and consecutive max-hours auto punch-out sweep.
    Closes ALL unclosed attendance punches (including older backlog records after outages),
    pauses linked running jobs, saves deduplicated WorkLogs, and syncs Daily Progress.
    """
    redis_info = None
    file_lock = None
    if now_ist is None:
        if _local_async_lock.locked():
            return 0
        redis_info, file_lock = await acquire_sweep_or_punch_lock()
        if redis_info is None and file_lock is None:
            return 0

    try:
        async with _local_async_lock:
            return await _run_sync_server_inactivity_punch_outs(db, now_ist=now_ist)
    finally:
        await release_sweep_or_punch_lock(redis_info, file_lock)


async def _run_sync_server_inactivity_punch_outs(
    db: AsyncDatabase,
    *,
    now_ist: Optional[datetime] = None,
) -> int:
    from app.api.chat import expand_identifiers, manager

    setting = await find_one_doc(db, COLL_SETTINGS, {"id": "default"}, entity="system settings")
    inactivity_enabled = True if setting is None else bool(setting.get("inactivity_timeout_enabled", True))
    max_hours_enabled = bool(setting.get("auto_punch_out", False)) if setting else False

    if not inactivity_enabled and not max_hours_enabled:
        return 0

    raw_timeout = (
        setting.get("inactivity_timeout_minutes")
        if setting and setting.get("inactivity_timeout_minutes")
        else _DEFAULT_INACTIVITY_MINUTES
    )
    timeout_minutes = max(1, min(180, int(raw_timeout)))
    threshold_sec = timeout_minutes * 60 + _DISCONNECT_GRACE_SECONDS

    raw_max_hours = (
        setting.get("auto_punch_out_hours_limit")
        if setting and setting.get("auto_punch_out_hours_limit") is not None
        else _DEFAULT_MAX_SHIFT_HOURS
    )
    max_hours_limit = max(1, min(24, int(raw_max_hours)))
    max_shift_sec = max_hours_limit * 3600

    current_ist = now_ist or datetime.now(_IST)
    now_ts = current_ist.timestamp()
    today_str = current_ist.date().isoformat()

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

    # Query ALL attendance documents that still have an unclosed punch (covers multi-day outages)
    records = await find_all_docs(
        db,
        COLL_ATTENDANCE,
        {
            "status": {"$nin": ["Absent", "Leave", "Holiday"]},
            "punches": {"$elemMatch": {"$or": [{"out": ""}, {"out": None}, {"out": {"$exists": False}}]}},
        },
        entity="attendance",
    )

    # Map each employee's newest attendance date (any status) so older unclosed records are never stretched across newer days
    all_recent_atts = await find_all_docs(
        db,
        COLL_ATTENDANCE,
        {"status": {"$nin": ["Absent", "Leave", "Holiday"]}},
        entity="attendance",
    )
    latest_att_date_by_staff: Dict[str, str] = {}
    for row in all_recent_atts:
        sid = str(row.get("staff_id") or "")
        d = str(row.get("date") or "").strip()[:10]
        if sid and d and d > latest_att_date_by_staff.get(sid, ""):
            latest_att_date_by_staff[sid] = d

    punched_out_count = 0
    jobs_updated = False
    dp_updated = False
    notified_users: List[Tuple[set[str], str, str]] = []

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

        att_date = str(att.get("date") or today_str).strip()[:10]
        try:
            att_date_obj = dt_date.fromisoformat(att_date)
        except ValueError:
            att_date_obj = current_ist.date()

        emp_id = emp["id"]
        aliases = expand_identifiers(emp_id, emp.get("email"), emp.get("role"))
        is_ws_online = any(manager.active_connections.get(a) for a in aliases)
        raw_tracked_ts = await get_effective_last_active(emp_id)

        first_open_in = punches[open_indices[0]].get("in") or att.get("check_in")
        latest_open_in = punches[open_indices[-1]].get("in") or first_open_in
        punch_in_ts = _parse_ist_timestamp(att_date, first_open_in, now_ts)
        latest_punch_in_ts = _parse_ist_timestamp(att_date, latest_open_in, punch_in_ts)

        latest_punch_event_ts = latest_punch_in_ts
        last_open_job_ms = punches[open_indices[-1]].get("jobStartedAt")
        if last_open_job_ms is not None:
            try:
                job_started_sec = float(last_open_job_ms) / 1000.0
                if punch_in_ts <= job_started_sec <= now_ts + 60.0:
                    latest_punch_event_ts = max(latest_punch_event_ts, job_started_sec)
            except (TypeError, ValueError):
                pass

        is_outdoor_duty = any(
            _is_outdoor_field_duty(punches[idx].get("jobId"), field_duties_map) for idx in open_indices
        )
        day_age_days = (current_ist.date() - att_date_obj).days
        has_newer_att_day = latest_att_date_by_staff.get(emp_id, "") > att_date
        effective_shift_cap = max_shift_sec if max_hours_enabled else _HARD_FORGOTTEN_SHIFT_CAP_SECONDS

        # Detect forgotten multi-day punches (e.g. 28th left open when today is 30th+, or newer day already exists,
        # or a non-overnight shift exceeded the continuous shift cap without continuous same-session activity)
        tracked_ts_same_day: Optional[float] = None
        if raw_tracked_ts is not None and datetime.fromtimestamp(raw_tracked_ts, tz=_IST).date() == att_date_obj:
            tracked_ts_same_day = raw_tracked_ts

        is_multi_day_forgotten = (
            day_age_days >= 2
            or (day_age_days >= 1 and has_newer_att_day)
            or (day_age_days >= 1 and (now_ts - latest_punch_event_ts) >= effective_shift_cap and not is_ws_online)
            or (
                day_age_days >= 1
                and raw_tracked_ts is not None
                and (raw_tracked_ts - latest_punch_event_ts) >= effective_shift_cap
            )
        )

        # Keep tracked_ts strictly relevant to this session (ignore future-day timestamps on old forgotten records)
        tracked_ts = tracked_ts_same_day if is_multi_day_forgotten else raw_tracked_ts
        if tracked_ts is not None and tracked_ts < latest_punch_event_ts:
            tracked_ts = latest_punch_event_ts
            if not is_multi_day_forgotten:
                _last_active_at[emp_id] = tracked_ts

        # 1. Forgotten multi-day open punches must ALWAYS close strictly on their own `att_date`
        exceeded_max_hours = False
        should_inactivity_close = False
        is_past_day = day_age_days >= 1

        if is_multi_day_forgotten:
            should_inactivity_close = True
        else:
            # 2. Check consecutive max-hours limit (applies to active same-day / genuine overnight sessions)
            if max_hours_enabled and (now_ts - latest_punch_event_ts) >= max_shift_sec:
                exceeded_max_hours = True

            # 3. Check inactivity/offline threshold when enabled
            if not exceeded_max_hours and inactivity_enabled:
                if is_outdoor_duty:
                    if is_past_day and not is_ws_online:
                        shift_end_mins = _parse_hhmm_minutes(emp.get("office_end_time"))
                        shift_end_hhmm = (
                            f"{shift_end_mins // 60:02d}:{shift_end_mins % 60:02d}"
                            if shift_end_mins is not None
                            else "18:00"
                        )
                        shift_end_ts = _parse_ist_timestamp(att_date, shift_end_hhmm, punch_in_ts)
                        if (now_ts - max(tracked_ts or shift_end_ts, shift_end_ts)) >= _DISCONNECT_GRACE_SECONDS:
                            should_inactivity_close = True
                else:
                    if (now_ts - latest_punch_event_ts) >= threshold_sec:
                        if is_ws_online:
                            if emp_id in _heartbeat_capable and tracked_ts is not None and (now_ts - tracked_ts) >= threshold_sec:
                                should_inactivity_close = True
                        else:
                            if tracked_ts is None:
                                if is_past_day:
                                    tracked_ts = resolve_forgotten_punch_end_ts(emp, att_date, latest_punch_in_ts, now_ts)
                                else:
                                    baseline = max(_server_boot_at, latest_punch_event_ts)
                                    _last_active_at[emp_id] = baseline
                                    try:
                                        await set_cache(f"{_PRESENCE_CACHE_PREFIX}{emp_id}", baseline, expire_seconds=86400)
                                    except Exception:
                                        pass
                                    tracked_ts = baseline
                            if (now_ts - tracked_ts) >= threshold_sec:
                                should_inactivity_close = True

        if not exceeded_max_hours and not should_inactivity_close:
            continue

        if is_multi_day_forgotten:
            end_ts = resolve_forgotten_punch_end_ts(
                emp,
                att_date,
                latest_punch_in_ts,
                now_ts,
                tracked_ts_same_day=None if is_outdoor_duty else tracked_ts_same_day,
            )
            desc = "Auto punch-out by server (forgotten earlier shift cleanup)"
            reason_code = "forgotten_shift_cleanup"
        elif exceeded_max_hours:
            end_ts = max(latest_punch_in_ts, min(now_ts, latest_punch_event_ts + max_shift_sec))
            desc = f"Auto punch-out by server (exceeded {max_hours_limit}h consecutive limit)"
            reason_code = "max_hours_limit"
        elif is_outdoor_duty and is_past_day:
            end_ts = resolve_forgotten_punch_end_ts(
                emp,
                att_date,
                latest_punch_in_ts,
                now_ts,
                tracked_ts_same_day=tracked_ts_same_day,
            )
            if tracked_ts is not None and (tracked_ts - latest_punch_event_ts) < effective_shift_cap:
                end_ts = max(end_ts, min(now_ts, tracked_ts))
            desc = "Auto punch-out by server (field duty end-of-shift cleanup)"
            reason_code = "field_shift_cleanup"
        else:
            end_ts = max(latest_punch_in_ts, min(now_ts, tracked_ts if tracked_ts is not None else now_ts))
            desc = "Auto punch-out by server (inactivity/offline)"
            reason_code = "inactivity_timeout"

        emp_lock_r, emp_lock_f = await acquire_sweep_or_punch_lock(emp_id, wait_timeout_sec=1.0)
        if emp_lock_r is None and emp_lock_f is None:
            # Another worker or client auto-punch-out actively holds this staff lock; do not race unlocked
            continue
        try:
            # Re-fetch fresh attendance row under per-employee lock to avoid racing client punch-out
            fresh_att = await find_one_doc(db, COLL_ATTENDANCE, {"id": att["id"]}, entity="attendance") or att
            result = await close_open_attendance_session(
                db,
                fresh_att,
                emp,
                end_ts=end_ts,
                worklog_description=desc,
                field_duties_map=field_duties_map,
            )
        finally:
            await release_sweep_or_punch_lock(emp_lock_r, emp_lock_f)

        if result["closed"]:
            punched_out_count += 1
            if result["jobs_updated"]:
                jobs_updated = True
            if result["dp_updated"]:
                dp_updated = True
            notified_users.append((aliases, str(result["check_out"] or ""), reason_code))

    if punched_out_count > 0:
        await invalidate_cache("cache:attendance")
        new_ver = bump_sync_version("attendance")
        if jobs_updated:
            await invalidate_cache("cache:jobs")
            new_ver = bump_sync_version("jobs")
        if dp_updated:
            await invalidate_cache("cache:daily_progress")
            new_ver = bump_sync_version("daily_progress")

        try:
            for user_aliases, out_hhmm, r_code in notified_users:
                await manager.send_to_identifiers(
                    {
                        "type": "auto_punched_out",
                        "checkOut": out_hhmm,
                        "reason": r_code,
                    },
                    user_aliases,
                )
            await manager.broadcast({"type": "data_sync", "version": new_ver, "module": "attendance"})
        except Exception:
            pass

        logger.info("Server auto-punched out %s attendance session(s).", punched_out_count)

    return punched_out_count
