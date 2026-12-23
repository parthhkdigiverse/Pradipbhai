import copy
import logging
import time
import uuid
from datetime import datetime, time as dt_time, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import flag_modified

from app.cache import get_cache, get_redis_client, invalidate_cache, set_cache
from app.models.attendance import Attendance
from app.models.job import Job
from app.models.setting import SystemSetting
from app.models.staff import Staff
from app.models.worklog import WorkLog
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


def _is_field_duty_job_id(job_id: Optional[str]) -> bool:
    if not job_id:
        return False
    jid = str(job_id).strip()
    return jid.startswith("activity-") or jid.startswith("fd-")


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
    try:
        await set_cache(f"{_PRESENCE_CACHE_PREFIX}{clean_id}", effective, expire_seconds=86400)
    except Exception:
        pass


async def get_effective_last_active(staff_id: str) -> Optional[float]:
    clean_id = str(staff_id or "").strip()
    if not clean_id:
        return None
    ram_ts = _last_active_at.get(clean_id)
    cached_ts: Optional[float] = None
    try:
        cached = await get_cache(f"{_PRESENCE_CACHE_PREFIX}{clean_id}")
        if cached is not None:
            cached_ts = float(cached)
    except Exception:
        pass
    # Prefer whichever timestamp is newer so multi-worker/reconnected heartbeats aren't shadowed by stale RAM
    if ram_ts is not None and cached_ts is not None:
        best = max(ram_ts, cached_ts)
        _last_active_at[clean_id] = best
        return best
    if cached_ts is not None:
        _last_active_at[clean_id] = cached_ts
        return cached_ts
    return ram_ts


async def sync_server_inactivity_punch_outs(
    db: AsyncSession,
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
    if now_ist is None:
        try:
            redis_client = await get_redis_client()
            if redis_client is not None:
                lock_acquired = bool(await redis_client.set(lock_key, "1", nx=True, ex=40))
                if not lock_acquired:
                    return 0
        except Exception:
            redis_client = None

    try:
        return await _run_sync_server_inactivity_punch_outs(db, now_ist=now_ist)
    finally:
        if lock_acquired and redis_client is not None:
            try:
                await redis_client.delete(lock_key)
            except Exception:
                pass


async def _run_sync_server_inactivity_punch_outs(
    db: AsyncSession,
    *,
    now_ist: Optional[datetime] = None,
) -> int:
    from app.api.chat import expand_identifiers, manager

    setting_res = await db.execute(select(SystemSetting).where(SystemSetting.id == "default"))
    setting = setting_res.scalar_one_or_none()
    enabled = True if setting is None else bool(setting.inactivity_timeout_enabled)
    if not enabled:
        return 0

    raw_timeout = setting.inactivity_timeout_minutes if setting and setting.inactivity_timeout_minutes else _DEFAULT_INACTIVITY_MINUTES
    timeout_minutes = max(1, min(180, int(raw_timeout)))
    threshold_sec = timeout_minutes * 60 + _DISCONNECT_GRACE_SECONDS

    current_ist = now_ist or datetime.now(_IST)
    now_ts = current_ist.timestamp()
    today_str = current_ist.date().isoformat()
    yesterday_str = (current_ist.date() - timedelta(days=1)).isoformat()

    staff_res = await db.execute(select(Staff))
    staff_map: Dict[str, Staff] = {}
    for emp in staff_res.scalars().all():
        if (emp.status or "Active").strip().lower() == "inactive":
            continue
        if (emp.role or "Employee").strip().lower() == "admin":
            continue
        staff_map[emp.id] = emp

    if not staff_map:
        return 0

    att_res = await db.execute(
        select(Attendance).where(
            Attendance.date.in_([yesterday_str, today_str]),
            Attendance.status.notin_(["Absent", "Leave", "Holiday"]),
        )
    )
    records = att_res.scalars().all()

    punched_out_count = 0
    jobs_updated = False
    notified_users: List[Tuple[set[str], str]] = []

    for att in records:
        punches = att.punches
        if not isinstance(punches, list) or len(punches) == 0:
            continue

        open_indices = [idx for idx, p in enumerate(punches) if isinstance(p, dict) and not p.get("out")]
        if not open_indices:
            continue

        emp = staff_map.get(att.staff_id or "")
        if not emp:
            continue

        # Exempt active Field / Courier Duty sessions (users are away from their PC intentionally)
        if any(_is_field_duty_job_id(punches[idx].get("jobId")) for idx in open_indices):
            continue

        aliases = expand_identifiers(emp.id, emp.email, emp.role)
        is_ws_online = any(manager.active_connections.get(a) for a in aliases)
        tracked_ts = await get_effective_last_active(emp.id)

        first_open_in = punches[open_indices[0]].get("in") or att.check_in
        latest_open_in = punches[open_indices[-1]].get("in") or first_open_in
        punch_in_ts = _parse_ist_timestamp(att.date, first_open_in, now_ts)
        latest_punch_in_ts = _parse_ist_timestamp(att.date, latest_open_in, punch_in_ts)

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

        is_stale_past_day = att.date < today_str

        # Never carry over an older closed session's idle timestamp onto a newer punch-in
        if not is_stale_past_day and tracked_ts is not None and tracked_ts < latest_punch_event_ts:
            tracked_ts = latest_punch_event_ts
            _last_active_at[emp.id] = tracked_ts

        # Same-day session younger than the timeout threshold cannot be timed out yet
        if not is_stale_past_day and (now_ts - latest_punch_event_ts) < threshold_sec:
            continue

        if is_ws_online:
            # Connected client: only trigger server-side timeout if client reports idle or stopped sending heartbeats
            if emp.id not in _heartbeat_capable or tracked_ts is None:
                continue
            if (now_ts - tracked_ts) < threshold_sec:
                continue
        else:
            # Offline / shutdown / app closed
            if is_stale_past_day:
                # Open punch from yesterday while offline: close immediately
                if tracked_ts is None:
                    shift_end_mins = _parse_hhmm_minutes(emp.office_end_time)
                    shift_end_hhmm = (
                        f"{shift_end_mins // 60:02d}:{shift_end_mins % 60:02d}"
                        if shift_end_mins is not None
                        else "18:00"
                    )
                    shift_end_ts = _parse_ist_timestamp(att.date, shift_end_hhmm, punch_in_ts)
                    tracked_ts = max(punch_in_ts, shift_end_ts)
            else:
                if tracked_ts is None:
                    # Baseline from server boot (or punch-in if later) so active clients reconnecting on boot are spared
                    baseline = max(_server_boot_at, latest_punch_event_ts)
                    _last_active_at[emp.id] = baseline
                    try:
                        await set_cache(f"{_PRESENCE_CACHE_PREFIX}{emp.id}", baseline, expire_seconds=86400)
                    except Exception:
                        pass
                    tracked_ts = baseline
                if (now_ts - tracked_ts) < threshold_sec:
                    continue

        # Compute clamped punch-out timestamp
        end_ts = max(latest_punch_in_ts, min(now_ts, tracked_ts if tracked_ts is not None else now_ts))
        if is_stale_past_day:
            end_of_att_day = _parse_ist_timestamp(att.date, "23:59", end_ts)
            end_ts = max(punch_in_ts, min(end_ts, end_of_att_day))

        end_dt_ist = datetime.fromtimestamp(end_ts, tz=_IST)
        check_out_hhmm = end_dt_ist.strftime("%H:%M")

        new_punches = copy.deepcopy(punches)
        active_job_entries: List[Tuple[str, Optional[float], float]] = []

        for idx in open_indices:
            p_item = new_punches[idx]
            p_in_ts = _parse_ist_timestamp(att.date, p_item.get("in") or first_open_in, punch_in_ts)
            j_id = p_item.get("jobId")
            j_start_ms = p_item.get("jobStartedAt")
            if j_id:
                active_job_entries.append((str(j_id), j_start_ms, p_in_ts))
            p_item["out"] = check_out_hhmm
            p_item["jobId"] = None
            p_item["jobStartedAt"] = None

        att.punches = new_punches
        flag_modified(att, "punches")
        if not att.check_in and new_punches and isinstance(new_punches[0], dict):
            att.check_in = new_punches[0].get("in") or ""
        att.check_out = check_out_hhmm
        att.work_hours = _compute_work_hours(new_punches)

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
            if job_id == "manager-shift":
                job_title = "Management & Supervision"
            else:
                job_res = await db.execute(select(Job).where(Job.id == job_id))
                job_obj = job_res.scalar_one_or_none()
                if job_obj:
                    job_title = job_obj.title or "Job Work"
                    if (job_obj.status or "") in ("Progress", "In Progress"):
                        job_obj.trackedTime = float(job_obj.trackedTime or 0.0) + float(elapsed_sec)
                        job_obj.status = "Pending"
                        job_obj.startedAt = None
                        jobs_updated = True

            if elapsed_sec > 0 or job_id != "manager-shift":
                work_log = WorkLog(
                    id=f"wl-{uuid.uuid4().hex[:10]}",
                    staff_id=emp.id,
                    staff_name=emp.name,
                    job_id=job_id,
                    job_title=job_title,
                    date=att.date,
                    start_time=start_ts * 1000.0,
                    end_time=end_ts * 1000.0,
                    duration=float(elapsed_sec),
                    hours=round(elapsed_sec / 3600.0, 4),
                    description="Auto punch-out by server (inactivity/offline)",
                )
                db.add(work_log)
                jobs_updated = True

        punched_out_count += 1
        notified_users.append((aliases, check_out_hhmm))

    if punched_out_count > 0:
        await db.commit()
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
