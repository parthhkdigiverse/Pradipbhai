import logging
from typing import Any, Awaitable, Callable, Iterable, Optional, TypeVar
from fastapi import HTTPException
from sqlalchemy.exc import DataError, DBAPIError, IntegrityError, OperationalError, TimeoutError as SATimeoutError
from sqlalchemy.ext.asyncio import AsyncSession
from app.database import AsyncSessionLocal

logger = logging.getLogger(__name__)
T = TypeVar("T")


async def _safe_rollback(db: AsyncSession) -> None:
    try:
        await db.rollback()
    except Exception:
        pass


def _is_connection_limit_error(exc: Exception) -> bool:
    """Return True when MySQL rejects new connections due to hourly/user quota (errno 1226)."""
    msg = str(exc)
    return "1226" in msg or "max_connections_per_hour" in msg or "max_user_connections" in msg


async def commit_with_handling(
    db: AsyncSession,
    *,
    entity: str = "record",
    refresh_obj: Any = None,
    refresh_objs: Optional[Iterable[Any]] = None,
    conflict_detail: Optional[str] = None,
    conflict_status: int = 400,
) -> None:
    """Commit a transaction with rollback and structured HTTP errors on DB failures."""
    try:
        await db.commit()
        if refresh_obj is not None:
            await db.refresh(refresh_obj)
        if refresh_objs is not None:
            for obj in refresh_objs:
                await db.refresh(obj)
    except IntegrityError as exc:
        await _safe_rollback(db)
        logger.warning("Integrity error saving %s: %s", entity, exc)
        raise HTTPException(
            status_code=conflict_status,
            detail=conflict_detail or f"Could not save {entity} due to invalid or conflicting data.",
        ) from exc
    except DataError as exc:
        await _safe_rollback(db)
        logger.warning("Data error saving %s: %s", entity, exc)
        raise HTTPException(
            status_code=400,
            detail=f"One or more {entity} fields exceed the allowed length or format.",
        ) from exc
    except (OperationalError, DBAPIError) as exc:
        await _safe_rollback(db)
        logger.warning("Database connection error saving %s: %s", entity, exc)
        raise HTTPException(
            status_code=503,
            detail="Database connection was interrupted. Please try again.",
        ) from exc


async def run_read_with_db_retry(
    db: AsyncSession,
    operation: Callable[[AsyncSession], Awaitable[T]],
) -> T:
    """Run a DB read operation, retrying once with a fresh session on transient disconnects."""
    try:
        return await operation(db)
    except HTTPException:
        raise
    except SATimeoutError as exc:
        logger.warning("DB pool timeout on read; skipping retry: %s", exc)
        raise HTTPException(
            status_code=503,
            detail="Database is busy right now. Please try again in a moment.",
        ) from exc
    except (OperationalError, DBAPIError) as exc:
        if _is_connection_limit_error(exc):
            logger.warning("MySQL connection quota reached on read; skipping retry: %s", exc)
            raise HTTPException(
                status_code=503,
                detail="Database connection limit reached temporarily. Please try again shortly.",
            ) from exc
        logger.warning("Transient DB error on read, retrying once: %s", exc)
        await _safe_rollback(db)
        try:
            async with AsyncSessionLocal() as retry_db:
                return await operation(retry_db)
        except HTTPException:
            raise
        except (OperationalError, DBAPIError, SATimeoutError) as retry_exc:
            logger.exception("DB operational error on read retry: %s", retry_exc)
            raise HTTPException(
                status_code=503,
                detail="Database connection was interrupted. Please try again.",
            ) from retry_exc


async def run_with_db_retry(
    db: AsyncSession,
    operation: Callable[[AsyncSession], Awaitable[T]],
    *,
    entity: str = "record",
    conflict_detail: Optional[str] = None,
    conflict_status: int = 400,
) -> T:
    """Run a DB write operation, retrying once with a fresh session on transient disconnects."""
    try:
        return await operation(db)
    except HTTPException:
        raise
    except IntegrityError as exc:
        await _safe_rollback(db)
        logger.warning("Integrity error saving %s: %s", entity, exc)
        raise HTTPException(
            status_code=conflict_status,
            detail=conflict_detail or f"Could not save {entity} due to invalid or conflicting data.",
        ) from exc
    except DataError as exc:
        await _safe_rollback(db)
        logger.warning("Data error saving %s: %s", entity, exc)
        raise HTTPException(
            status_code=400,
            detail=f"One or more {entity} fields exceed the allowed length or format.",
        ) from exc
    except SATimeoutError as exc:
        await _safe_rollback(db)
        logger.warning("DB pool timeout saving %s; skipping retry: %s", entity, exc)
        raise HTTPException(
            status_code=503,
            detail="Database is busy right now. Please try again in a moment.",
        ) from exc
    except (OperationalError, DBAPIError) as exc:
        if _is_connection_limit_error(exc):
            logger.warning("MySQL connection quota reached saving %s; skipping retry: %s", entity, exc)
            raise HTTPException(
                status_code=503,
                detail="Database connection limit reached temporarily. Please try again shortly.",
            ) from exc
        logger.warning("Transient DB error saving %s, retrying once: %s", entity, exc)
        await _safe_rollback(db)
        try:
            async with AsyncSessionLocal() as retry_db:
                return await operation(retry_db)
        except HTTPException:
            raise
        except IntegrityError as retry_int_exc:
            logger.warning("Integrity error on retry saving %s: %s", entity, retry_int_exc)
            raise HTTPException(
                status_code=conflict_status,
                detail=conflict_detail or f"Could not save {entity} due to invalid or conflicting data.",
            ) from retry_int_exc
        except DataError as retry_data_exc:
            logger.warning("Data error on retry saving %s: %s", entity, retry_data_exc)
            raise HTTPException(
                status_code=400,
                detail=f"One or more {entity} fields exceed the allowed length or format.",
            ) from retry_data_exc
        except (OperationalError, DBAPIError, SATimeoutError) as retry_op_exc:
            logger.exception("DB operational error on retry saving %s: %s", entity, retry_op_exc)
            raise HTTPException(
                status_code=503,
                detail="Database connection was interrupted. Please try again.",
            ) from retry_op_exc
