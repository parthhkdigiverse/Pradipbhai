import logging
import re
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Dict, List, Optional, Sequence, Tuple, TypeVar
from fastapi import HTTPException
from pymongo import ReturnDocument
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import (
    AutoReconnect,
    ConnectionFailure,
    DuplicateKeyError,
    PyMongoError,
    ServerSelectionTimeoutError,
)

from app.database import COLL_META, META_NAMESPACES

logger = logging.getLogger(__name__)
T = TypeVar("T")

PROJECTION_NO_ID: Dict[str, int] = {"_id": 0, "_ns": 0}


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def ci_exact_regex(value: str) -> Dict[str, str]:
    """Case-insensitive trimmed exact match filter for MongoDB."""
    return {"$regex": rf"^\s*{re.escape(value.strip())}\s*$", "$options": "i"}


def ci_contains_regex(value: str) -> Dict[str, str]:
    """Case-insensitive substring match filter for MongoDB."""
    return {"$regex": re.escape(value), "$options": "i"}


def _resolve_target(
    db: AsyncDatabase,
    collection: str,
    query: Optional[Dict[str, Any]] = None,
) -> Tuple[Any, Dict[str, Any], Optional[str]]:
    """Map logical collection names to either dedicated collections or the shared `crm_meta` collection."""
    base_query = dict(query or {})
    if collection in META_NAMESPACES:
        if any(k.startswith("$") for k in base_query):
            scoped_query: Dict[str, Any] = {"$and": [{"_ns": collection}, base_query]}
        else:
            scoped_query = {"_ns": collection, **base_query}
        return db[COLL_META], scoped_query, collection
    return db[collection], base_query, None


def _handle_pymongo_error(
    exc: PyMongoError,
    *,
    entity: str = "record",
    conflict_detail: Optional[str] = None,
    conflict_status: int = 400,
) -> HTTPException:
    if isinstance(exc, DuplicateKeyError):
        logger.warning("Duplicate key saving %s: %s", entity, exc)
        return HTTPException(
            status_code=conflict_status,
            detail=conflict_detail or f"Could not save {entity} due to duplicate or conflicting data.",
        )
    if isinstance(exc, (ConnectionFailure, ServerSelectionTimeoutError, AutoReconnect)):
        logger.warning("MongoDB transient connection error for %s: %s", entity, exc)
        return HTTPException(
            status_code=503,
            detail="Database connection was interrupted. Please try again.",
        )
    logger.exception("MongoDB error for %s: %s", entity, exc)
    return HTTPException(
        status_code=500,
        detail="Database error occurred while processing the request.",
    )


async def run_mongo_op(
    operation: Callable[[], Awaitable[T]],
    *,
    entity: str = "record",
    conflict_detail: Optional[str] = None,
    conflict_status: int = 400,
) -> T:
    """Execute a MongoDB async operation with clean error mapping and a single transient reconnect retry."""
    try:
        return await operation()
    except HTTPException:
        raise
    except (ConnectionFailure, ServerSelectionTimeoutError, AutoReconnect) as exc:
        logger.warning("Transient MongoDB error for %s, retrying once: %s", entity, exc)
        try:
            return await operation()
        except HTTPException:
            raise
        except PyMongoError as retry_exc:
            raise _handle_pymongo_error(
                retry_exc,
                entity=entity,
                conflict_detail=conflict_detail,
                conflict_status=conflict_status,
            ) from retry_exc
    except PyMongoError as exc:
        raise _handle_pymongo_error(
            exc,
            entity=entity,
            conflict_detail=conflict_detail,
            conflict_status=conflict_status,
        ) from exc


async def find_one_doc(
    db: AsyncDatabase,
    collection: str,
    query: Dict[str, Any],
    *,
    entity: str = "record",
) -> Optional[Dict[str, Any]]:
    coll, scoped_query, _ = _resolve_target(db, collection, query)
    return await run_mongo_op(
        lambda: coll.find_one(scoped_query, PROJECTION_NO_ID),
        entity=entity,
    )


async def find_all_docs(
    db: AsyncDatabase,
    collection: str,
    query: Optional[Dict[str, Any]] = None,
    *,
    sort: Optional[Sequence[Tuple[str, int]]] = None,
    skip: int = 0,
    limit: Optional[int] = None,
    entity: str = "records",
) -> List[Dict[str, Any]]:
    coll, scoped_query, _ = _resolve_target(db, collection, query)

    async def _op() -> List[Dict[str, Any]]:
        cursor = coll.find(scoped_query, PROJECTION_NO_ID)
        if sort:
            cursor = cursor.sort(list(sort))
        if skip > 0:
            cursor = cursor.skip(skip)
        if limit is not None:
            cursor = cursor.limit(limit)
        return await cursor.to_list(length=limit if limit is not None else None)

    return await run_mongo_op(_op, entity=entity)


async def count_docs(
    db: AsyncDatabase,
    collection: str,
    query: Optional[Dict[str, Any]] = None,
    *,
    entity: str = "records",
) -> int:
    coll, scoped_query, _ = _resolve_target(db, collection, query)
    return await run_mongo_op(
        lambda: coll.count_documents(scoped_query),
        entity=entity,
    )


async def insert_doc(
    db: AsyncDatabase,
    collection: str,
    doc: Dict[str, Any],
    *,
    pk_field: str = "id",
    entity: str = "record",
    conflict_detail: Optional[str] = None,
    conflict_status: int = 400,
) -> Dict[str, Any]:
    coll, _, ns = _resolve_target(db, collection)
    payload = dict(doc)
    pk_val = payload.get(pk_field)
    if ns is not None:
        payload["_ns"] = ns
        if pk_val is not None:
            payload["_id"] = f"{ns}:{pk_val}"
    elif pk_val is not None:
        payload["_id"] = pk_val

    async def _op() -> Dict[str, Any]:
        await coll.insert_one(payload)
        out = dict(payload)
        out.pop("_id", None)
        out.pop("_ns", None)
        return out

    return await run_mongo_op(
        _op,
        entity=entity,
        conflict_detail=conflict_detail,
        conflict_status=conflict_status,
    )


async def update_doc(
    db: AsyncDatabase,
    collection: str,
    query: Dict[str, Any],
    updates: Dict[str, Any],
    *,
    entity: str = "record",
    conflict_detail: Optional[str] = None,
    conflict_status: int = 400,
) -> Optional[Dict[str, Any]]:
    clean_updates = {k: v for k, v in updates.items() if k not in ("_id", "_ns")}
    if not clean_updates:
        return await find_one_doc(db, collection, query, entity=entity)

    coll, scoped_query, _ = _resolve_target(db, collection, query)
    return await run_mongo_op(
        lambda: coll.find_one_and_update(
            scoped_query,
            {"$set": clean_updates},
            projection=PROJECTION_NO_ID,
            return_document=ReturnDocument.AFTER,
        ),
        entity=entity,
        conflict_detail=conflict_detail,
        conflict_status=conflict_status,
    )


async def upsert_doc(
    db: AsyncDatabase,
    collection: str,
    query: Dict[str, Any],
    updates: Dict[str, Any],
    *,
    pk_field: str = "id",
    pk_value: Optional[str] = None,
    entity: str = "record",
) -> Optional[Dict[str, Any]]:
    coll, scoped_query, ns = _resolve_target(db, collection, query)
    clean_updates = {k: v for k, v in updates.items() if k not in ("_id", "_ns")}
    on_insert: Dict[str, Any] = {}
    pk_val = pk_value or clean_updates.get(pk_field) or query.get(pk_field)
    if ns is not None:
        clean_updates["_ns"] = ns
        if pk_val is not None:
            on_insert["_id"] = f"{ns}:{pk_val}"
    elif pk_val is not None:
        on_insert["_id"] = pk_val

    update_ops: Dict[str, Any] = {"$set": clean_updates}
    if on_insert:
        update_ops["$setOnInsert"] = on_insert

    return await run_mongo_op(
        lambda: coll.find_one_and_update(
            scoped_query,
            update_ops,
            upsert=True,
            projection=PROJECTION_NO_ID,
            return_document=ReturnDocument.AFTER,
        ),
        entity=entity,
    )


async def insert_if_absent_doc(
    db: AsyncDatabase,
    collection: str,
    query: Dict[str, Any],
    doc: Dict[str, Any],
    *,
    pk_field: str = "id",
    entity: str = "record",
) -> Tuple[Optional[Dict[str, Any]], bool]:
    """
    Atomically insert `doc` only if no document matches `query`.
    Returns `(doc, True)` when newly inserted, or `(existing_doc, False)` when already present.
    """
    coll, scoped_query, ns = _resolve_target(db, collection, query)
    on_insert = {k: v for k, v in doc.items() if k not in ("_id", "_ns")}
    pk_val = on_insert.get(pk_field)
    if ns is not None:
        on_insert["_ns"] = ns
        if pk_val is not None:
            on_insert["_id"] = f"{ns}:{pk_val}"
    elif pk_val is not None:
        on_insert["_id"] = pk_val

    try:
        prev = await run_mongo_op(
            lambda: coll.find_one_and_update(
                scoped_query,
                {"$setOnInsert": on_insert},
                upsert=True,
                projection=PROJECTION_NO_ID,
                return_document=ReturnDocument.BEFORE,
            ),
            entity=entity,
            conflict_status=409,
        )
    except HTTPException as exc:
        if exc.status_code == 409:
            existing = await find_one_doc(db, collection, query, entity=entity)
            if existing is None and pk_val is not None:
                existing = await find_one_doc(db, collection, {pk_field: pk_val}, entity=entity)
            return existing, False
        raise

    if prev is None:
        out = dict(on_insert)
        out.pop("_id", None)
        out.pop("_ns", None)
        return out, True
    return prev, False


async def update_many_docs(
    db: AsyncDatabase,
    collection: str,
    query: Dict[str, Any],
    updates: Dict[str, Any],
    *,
    entity: str = "records",
) -> int:
    coll, scoped_query, _ = _resolve_target(db, collection, query)
    clean_updates = {k: v for k, v in updates.items() if k not in ("_id", "_ns")}
    res = await run_mongo_op(
        lambda: coll.update_many(scoped_query, {"$set": clean_updates}),
        entity=entity,
    )
    return int(res.modified_count)


async def delete_doc(
    db: AsyncDatabase,
    collection: str,
    query: Dict[str, Any],
    *,
    entity: str = "record",
) -> bool:
    coll, scoped_query, _ = _resolve_target(db, collection, query)
    res = await run_mongo_op(
        lambda: coll.delete_one(scoped_query),
        entity=entity,
    )
    return bool(res.deleted_count > 0)


async def delete_many_docs(
    db: AsyncDatabase,
    collection: str,
    query: Optional[Dict[str, Any]] = None,
    *,
    entity: str = "records",
) -> int:
    coll, scoped_query, _ = _resolve_target(db, collection, query)
    res = await run_mongo_op(
        lambda: coll.delete_many(scoped_query),
        entity=entity,
    )
    return int(res.deleted_count)
