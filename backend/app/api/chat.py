import json
from datetime import datetime
from types import SimpleNamespace
import uuid
from typing import List, Optional, Any, Dict
from fastapi import APIRouter, Depends, HTTPException, Query, status, Response, WebSocket, WebSocketDisconnect
from pydantic import BaseModel
from pymongo import ASCENDING, DESCENDING
from pymongo.asynchronous.database import AsyncDatabase

from app.database import COLL_CHAT, get_db, get_mongo_db
from app.db_utils import delete_doc, find_all_docs, find_one_doc, insert_doc, run_mongo_op, update_doc, utc_now
from app.inactivity import mark_staff_active, record_ws_disconnect
from app.api.deps import get_current_user, resolve_user_from_token, decode_jwt_claims_without_db

router = APIRouter(prefix="/chat", tags=["Chat"])

ADMIN_IDENTIFIERS = {"super-admin", "emp-admin", "admin@alphacreative.com", "admin@alpha.com"}


def expand_identifiers(user_or_contact_id: str, email: Optional[str] = None, role: Optional[str] = None) -> set[str]:
    ids = set()
    s_id = str(user_or_contact_id).strip()
    if s_id:
        ids.add(s_id)
    clean_email = str(email).strip().lower() if email else ""
    if clean_email:
        ids.add(clean_email)
    if s_id in ADMIN_IDENTIFIERS or (clean_email and clean_email in ADMIN_IDENTIFIERS):
        ids.update(ADMIN_IDENTIFIERS)
    return ids


class ConnectionManager:
    def __init__(self):
        self.active_connections: dict[str, List[WebSocket]] = {}

    async def connect(self, websocket: WebSocket, user_id: str, aliases: Optional[set[str]] = None):
        await websocket.accept()
        resolved_aliases = aliases or expand_identifiers(user_id)
        for uid in resolved_aliases:
            if uid not in self.active_connections:
                self.active_connections[uid] = []
            if websocket not in self.active_connections[uid]:
                self.active_connections[uid].append(websocket)

    def disconnect(self, websocket: WebSocket, user_id: str, aliases: Optional[set[str]] = None):
        resolved_aliases = aliases or expand_identifiers(user_id)
        for uid in resolved_aliases:
            if uid in self.active_connections:
                if websocket in self.active_connections[uid]:
                    self.active_connections[uid].remove(websocket)
                if not self.active_connections[uid]:
                    del self.active_connections[uid]

    def get_online_identifiers(self) -> List[str]:
        return [uid for uid, conns in self.active_connections.items() if conns]

    async def send_personal_message(self, message: dict, user_id: str):
        if user_id in self.active_connections:
            for connection in list(self.active_connections[user_id]):
                try:
                    await connection.send_json(message)
                except Exception:
                    pass

    async def send_to_identifiers(self, message: dict, user_ids: set[str] | list[str]):
        visited: set[int] = set()
        for uid in user_ids:
            for connection in list(self.active_connections.get(uid, [])):
                conn_id = id(connection)
                if conn_id not in visited:
                    visited.add(conn_id)
                    try:
                        await connection.send_json(message)
                    except Exception:
                        pass

    async def broadcast(self, message: dict):
        visited: set[int] = set()
        for user_id, connections in list(self.active_connections.items()):
            for connection in list(connections):
                conn_id = id(connection)
                if conn_id not in visited:
                    visited.add(conn_id)
                    try:
                        await connection.send_json(message)
                    except Exception:
                        pass


manager = ConnectionManager()

ws_router = APIRouter(prefix="/chat/ws", tags=["Chat WebSockets"])


@ws_router.websocket("/{user_id}")
async def websocket_endpoint(
    websocket: WebSocket,
    user_id: str,
    token: Optional[str] = Query(default=None),
):
    raw_token = (token or "").strip()
    if not raw_token:
        auth_header = websocket.headers.get("authorization", "")
        if auth_header.lower().startswith("bearer "):
            raw_token = auth_header[7:].strip()

    try:
        db = get_mongo_db()
        current_user = await resolve_user_from_token(raw_token, db)
    except HTTPException:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Unauthorized")
        return
    except Exception:
        try:
            claims = decode_jwt_claims_without_db(raw_token)
            current_user = SimpleNamespace(
                id=str(claims.get("sub") or ""),
                email=claims.get("email"),
                role=claims.get("role") or "Employee",
            )
        except HTTPException:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Unauthorized")
            return

    user_aliases = expand_identifiers(
        str(getattr(current_user, "id", "")),
        getattr(current_user, "email", None),
        getattr(current_user, "role", None),
    )
    requested_id = str(user_id).strip()
    normalized_aliases = {a.lower() for a in user_aliases}
    if not requested_id or requested_id.lower() not in normalized_aliases:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Forbidden: user mismatch")
        return

    canon_id = str(getattr(current_user, "id", requested_id))
    await manager.connect(websocket, canon_id, aliases=user_aliases)
    await mark_staff_active(canon_id)
    online_payload = {"type": "presence_update", "onlineUsers": manager.get_online_identifiers()}
    try:
        await websocket.send_json({"type": "presence_snapshot", "onlineUsers": online_payload["onlineUsers"]})
    except Exception:
        pass
    await manager.broadcast(online_payload)
    try:
        while True:
            raw_msg = await websocket.receive_text()
            if not raw_msg:
                continue
            try:
                msg = json.loads(raw_msg)
            except Exception:
                continue
            if isinstance(msg, dict) and msg.get("type") == "activity_heartbeat":
                await mark_staff_active(
                    canon_id,
                    idle_sec=msg.get("idle_sec"),
                    from_heartbeat=True,
                )
    except (WebSocketDisconnect, Exception):
        pass
    finally:
        manager.disconnect(websocket, canon_id, aliases=user_aliases)
        if not any(manager.active_connections.get(a) for a in user_aliases):
            await record_ws_disconnect(canon_id)
        await manager.broadcast({"type": "presence_update", "onlineUsers": manager.get_online_identifiers()})


@router.get("/online-users")
async def get_online_users(_: Any = Depends(get_current_user)):
    return {"onlineUsers": manager.get_online_identifiers()}


class AttachmentSchema(BaseModel):
    name: str
    url: str
    type: str
    size: Optional[str] = None


class ReplyInfoSchema(BaseModel):
    id: Any
    text: str
    senderName: str


class SendMessageSchema(BaseModel):
    text: Optional[str] = ""
    sender: str = "me"
    time: Optional[str] = None
    status: Optional[str] = "sent"
    attachment: Optional[AttachmentSchema] = None
    replyTo: Optional[ReplyInfoSchema] = None


class UpdateMessageSchema(BaseModel):
    text: Optional[str] = None
    reactions: Optional[dict] = None
    isStarred: Optional[bool] = None
    isEdited: Optional[bool] = None


def _iso_dt(val: Any) -> Optional[str]:
    if isinstance(val, datetime):
        return val.isoformat()
    if isinstance(val, str):
        return val
    return None


@router.get("/summary/recent")
async def get_recent_chat_summaries(
    db: AsyncDatabase = Depends(get_db),
    current_user: Any = Depends(get_current_user),
):
    user_id = str(getattr(current_user, "id", ""))
    user_email = str(getattr(current_user, "email", "")).lower().strip()
    user_role = str(getattr(current_user, "role", ""))
    my_ids = list(expand_identifiers(user_id, user_email, user_role))

    records = await find_all_docs(
        db,
        COLL_CHAT,
        {"$or": [{"sender": {"$in": my_ids}}, {"contact_id": {"$in": my_ids}}]},
        sort=[("created_at", DESCENDING)],
        limit=200,
        entity="chat messages",
    )

    async def _agg_unread() -> Dict[str, int]:
        pipeline = [
            {"$match": {"contact_id": {"$in": my_ids}, "status": {"$ne": "read"}}},
            {"$group": {"_id": "$sender", "cnt": {"$sum": 1}}},
        ]
        cursor = await db[COLL_CHAT].aggregate(pipeline)
        rows = await cursor.to_list(length=None)
        return {r["_id"]: int(r["cnt"]) for r in rows if r.get("_id")}

    raw_unread_counts = await run_mongo_op(_agg_unread, entity="chat unread summary")

    summary: dict = {}
    for m in records:
        other_party = m.get("contact_id") if m.get("sender") in my_ids else m.get("sender")
        if other_party in ADMIN_IDENTIFIERS:
            other_party = "emp-admin"
        if other_party and other_party not in summary:
            unread_cnt = 0
            if other_party == "emp-admin":
                for adm_id in ADMIN_IDENTIFIERS:
                    unread_cnt += raw_unread_counts.get(adm_id, 0)
            else:
                unread_cnt = raw_unread_counts.get(other_party, 0)

            att = m.get("attachment")
            summary[other_party] = {
                "lastMessage": m.get("text") or (att.get("name", "Attachment") if isinstance(att, dict) else "Message"),
                "time": m.get("time") or "",
                "createdAt": _iso_dt(m.get("created_at")),
                "sender": "me" if m.get("sender") in my_ids else "them",
                "unread": unread_cnt,
            }
    return summary


def _serialize_message(m: Dict[str, Any], my_ids: set[str] | list[str]) -> dict:
    is_me = (m.get("sender") in my_ids) or (m.get("sender") == "me")
    return {
        "id": m["id"],
        "text": m.get("text") or "",
        "sender": "me" if is_me else "them",
        "time": m.get("time"),
        "createdAt": _iso_dt(m.get("created_at")),
        "status": m.get("status"),
        "attachment": m.get("attachment"),
        "replyTo": m.get("reply_to"),
        "reactions": m.get("reactions") or {},
        "isStarred": m.get("is_starred", False),
        "isForwarded": m.get("is_forwarded", False),
        "isEdited": m.get("is_edited", False),
    }


async def _mark_incoming_read_and_notify(
    db: AsyncDatabase,
    my_ids: list[str],
    target_ids: list[str],
    reader_id: str,
) -> None:
    try:
        res = await db[COLL_CHAT].update_many(
            {
                "sender": {"$in": target_ids},
                "contact_id": {"$in": my_ids},
                "status": {"$ne": "read"},
            },
            {"$set": {"status": "read"}},
        )
        if res.modified_count and res.modified_count > 0:
            await manager.send_to_identifiers(
                {"type": "messages_read", "contactId": reader_id, "altContactIds": my_ids},
                target_ids,
            )
    except Exception:
        pass


@router.post("/{contact_id}/read")
async def mark_chat_read(
    contact_id: str,
    db: AsyncDatabase = Depends(get_db),
    current_user: Any = Depends(get_current_user),
):
    user_id = str(getattr(current_user, "id", ""))
    user_email = str(getattr(current_user, "email", "")).lower().strip()
    user_role = str(getattr(current_user, "role", ""))

    my_ids = list(expand_identifiers(user_id, user_email, user_role))
    target_ids = list(expand_identifiers(contact_id))
    await _mark_incoming_read_and_notify(db, my_ids, target_ids, user_id or user_email)
    return {"ok": True}


@router.get("/{contact_id}")
async def get_chat_messages(
    contact_id: str,
    response: Response,
    db: AsyncDatabase = Depends(get_db),
    current_user: Any = Depends(get_current_user),
):
    response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
    response.headers["Pragma"] = "no-cache"
    response.headers["Expires"] = "0"
    user_id = str(getattr(current_user, "id", ""))
    user_email = str(getattr(current_user, "email", "")).lower().strip()
    user_role = str(getattr(current_user, "role", ""))

    my_ids = list(expand_identifiers(user_id, user_email, user_role))
    target_ids = list(expand_identifiers(contact_id))

    await _mark_incoming_read_and_notify(db, my_ids, target_ids, user_id or user_email)

    records = await find_all_docs(
        db,
        COLL_CHAT,
        {
            "$or": [
                {"sender": {"$in": my_ids}, "contact_id": {"$in": target_ids}},
                {"sender": {"$in": target_ids}, "contact_id": {"$in": my_ids}},
            ]
        },
        sort=[("created_at", ASCENDING)],
        entity="chat messages",
    )
    return [_serialize_message(m, my_ids) for m in records]


@router.post("/{contact_id}", status_code=status.HTTP_201_CREATED)
async def create_chat_message(
    contact_id: str,
    payload: SendMessageSchema,
    db: AsyncDatabase = Depends(get_db),
    current_user: Any = Depends(get_current_user),
):
    msg_id = f"msg-{uuid.uuid4().hex[:10]}"
    user_id = str(getattr(current_user, "id", ""))
    user_email = str(getattr(current_user, "email", "")).lower().strip()
    user_role = str(getattr(current_user, "role", ""))

    sender_id = user_id or user_email
    my_ids = list(expand_identifiers(user_id, user_email, user_role))
    target_ids = list(expand_identifiers(contact_id))

    doc = {
        "id": msg_id,
        "contact_id": str(contact_id),
        "text": payload.text,
        "sender": sender_id,
        "time": payload.time,
        "status": payload.status or "sent",
        "attachment": payload.attachment.model_dump() if payload.attachment else None,
        "reply_to": payload.replyTo.model_dump() if payload.replyTo else None,
        "reactions": {},
        "is_starred": False,
        "is_forwarded": False,
        "is_edited": False,
        "created_at": utc_now(),
    }
    msg = await insert_doc(db, COLL_CHAT, doc, entity="chat message")

    msg_dict = {
        "id": msg["id"],
        "text": msg.get("text") or "",
        "sender": "them",
        "time": msg.get("time"),
        "createdAt": _iso_dt(msg.get("created_at")),
        "status": msg.get("status"),
        "attachment": msg.get("attachment"),
        "replyTo": msg.get("reply_to"),
        "reactions": msg.get("reactions") or {},
        "isStarred": msg.get("is_starred", False),
        "isForwarded": msg.get("is_forwarded", False),
        "isEdited": msg.get("is_edited", False),
    }

    await manager.send_to_identifiers(
        {"type": "new_message", "contactId": sender_id, "altContactIds": my_ids, "message": msg_dict},
        target_ids,
    )

    msg_dict_me = {**msg_dict, "sender": "me"}
    await manager.send_to_identifiers(
        {"type": "new_message", "contactId": str(contact_id), "altContactIds": target_ids, "message": msg_dict_me},
        my_ids,
    )

    return msg_dict_me


@router.put("/message/{msg_id}")
async def update_chat_message(
    msg_id: str,
    payload: UpdateMessageSchema,
    db: AsyncDatabase = Depends(get_db),
    current_user: Any = Depends(get_current_user),
):
    msg = await find_one_doc(db, COLL_CHAT, {"id": str(msg_id)}, entity="chat message")
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found")

    user_id = str(getattr(current_user, "id", ""))
    user_email = str(getattr(current_user, "email", "")).lower().strip()
    user_role = str(getattr(current_user, "role", ""))
    my_ids = expand_identifiers(user_id, user_email, user_role)

    sender_aliases = expand_identifiers(msg["sender"])
    contact_aliases = expand_identifiers(str(msg["contact_id"]))

    is_sender = msg["sender"] in my_ids or bool(my_ids & sender_aliases)
    is_participant = is_sender or (str(msg["contact_id"]) in my_ids) or bool(my_ids & contact_aliases)

    if not is_participant:
        raise HTTPException(status_code=403, detail="Not authorized to update this message")
    if payload.text is not None and not is_sender:
        raise HTTPException(status_code=403, detail="Only the sender can edit a message")

    updates: Dict[str, Any] = {}
    if payload.text is not None:
        updates["text"] = payload.text
        updates["is_edited"] = True
    if payload.reactions is not None:
        updates["reactions"] = payload.reactions
    if payload.isStarred is not None:
        updates["is_starred"] = payload.isStarred

    msg = await update_doc(db, COLL_CHAT, {"id": str(msg_id)}, updates, entity="chat message")

    base_dict = {
        "id": msg["id"],
        "text": msg.get("text") or "",
        "time": msg.get("time"),
        "createdAt": _iso_dt(msg.get("created_at")),
        "status": msg.get("status"),
        "attachment": msg.get("attachment"),
        "replyTo": msg.get("reply_to"),
        "reactions": msg.get("reactions") or {},
        "isStarred": msg.get("is_starred", False),
        "isForwarded": msg.get("is_forwarded", False),
        "isEdited": msg.get("is_edited", False),
    }

    msg_for_sender = {**base_dict, "sender": "me"}
    msg_for_receiver = {**base_dict, "sender": "them"}

    await manager.send_to_identifiers(
        {
            "type": "update_message",
            "contactId": msg["sender"],
            "altContactIds": list(sender_aliases),
            "message": msg_for_receiver,
        },
        contact_aliases,
    )
    await manager.send_to_identifiers(
        {
            "type": "update_message",
            "contactId": str(msg["contact_id"]),
            "altContactIds": list(contact_aliases),
            "message": msg_for_sender,
        },
        sender_aliases,
    )

    return msg_for_sender if is_sender else msg_for_receiver


@router.delete("/message/{msg_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_chat_message(
    msg_id: str,
    db: AsyncDatabase = Depends(get_db),
    current_user: Any = Depends(get_current_user),
):
    msg = await find_one_doc(db, COLL_CHAT, {"id": str(msg_id)}, entity="chat message")
    if not msg:
        raise HTTPException(status_code=404, detail="Message not found")

    user_id = str(getattr(current_user, "id", ""))
    user_email = str(getattr(current_user, "email", "")).lower().strip()
    user_role = str(getattr(current_user, "role", ""))
    my_ids = expand_identifiers(user_id, user_email, user_role)

    sender_aliases = expand_identifiers(msg["sender"])
    if msg["sender"] not in my_ids and not (my_ids & sender_aliases):
        raise HTTPException(status_code=403, detail="Only the sender can delete this message")

    sender = msg["sender"]
    contact_id = str(msg["contact_id"])
    contact_aliases = expand_identifiers(contact_id)

    await delete_doc(db, COLL_CHAT, {"id": str(msg_id)}, entity="chat message")

    await manager.send_to_identifiers(
        {"type": "delete_message", "contactId": sender, "altContactIds": list(sender_aliases), "messageId": msg_id},
        contact_aliases,
    )
    await manager.send_to_identifiers(
        {"type": "delete_message", "contactId": contact_id, "altContactIds": list(contact_aliases), "messageId": msg_id},
        sender_aliases,
    )
