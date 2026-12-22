"""Shared authenticated operations. The DB owns confirmation and duplicate prevention."""
import hashlib
import json
import secrets
import time
from datetime import datetime, timezone

from sqlalchemy import (Column, Integer, String, Table, MetaData, Text,
                        select, update, delete, insert, Index)
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from . import pay_by_link_sms as api

meta = MetaData()
links = Table("epic_sms_links", meta,
    Column("id", Integer, primary_key=True),
    Column("scope", String(64), nullable=False),
    Column("owner", Integer, nullable=False),
    Column("session_hash", String(64)),
    Column("token_hash", String(64), unique=True),
    Column("deadline", Integer), Column("order_hash", String(64)),
    Column("status", String(16), nullable=False),
    Column("guard", String(64), unique=True),
    Column("payment_key", String(50), unique=True),
    Column("provider_id", Text), Column("summary", Text),
    Column("created", String(40)))
Index("ix_epic_links_recent", links.c.scope, links.c.status, links.c.created)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def allowed(user, mode, ids):
    return (mode in ("preview", "live") and user.is_active and
            (user.role == "admin" or (user.role == "collaborator" and
             (ids.strip() == "all" or str(user.id) in {x.strip() for x in ids.split(",")}))))


def execute(db, user, session, data, cfg, live):
    account = cfg.get("EASYPAY_ACCOUNT_ID") or ""
    if live and (not account or not cfg.get("EASYPAY_API_KEY") or
                 (cfg.get("EASYPAY_API_URL") or "").rstrip("/") != "https://" + api.HOST + "/2.0"):
        return 503, {"error":"config"}
    scope = digest(("live:" if live else "preview:") + account)
    owner, operator = user.id, user.name
    cols = links.c
    now = int(time.time())
    if data == {"recent": True}:
        items = db.scalars(select(cols.summary).where(cols.scope == scope,
            cols.status == "created").order_by(cols.created.desc(), cols.id.desc()).limit(10))
        return 200, {"countries": {r: api.numbers.country_code_for_region(r)
                         for r in sorted(api.numbers.SUPPORTED_REGIONS)},
                     "items": [json.loads(row) for row in items], "live":live, "shared":True}
    if set(data) == {"prepare"}:
        try:
            d = api.normalize(data["prepare"])
        except (ValueError, TypeError):
            return 422, {}
        if not live:
            return 200, {"mode":"simulation","review":d}
        token = secrets.token_urlsafe(32)
        # Store only a digest of the reviewed order. The client must return the same order.
        db.execute(delete(links).where(cols.status=="review", cols.deadline<=now))
        db.execute(insert(links).values(scope=scope, owner=owner, session_hash=digest(session),
            token_hash=digest(token), deadline=now+180, status="review",
            order_hash=digest(json.dumps(d,sort_keys=True))))
        db.commit()
        return 200, {"mode":"live","review":d,"token":token}
    if (not live or set(data) != {"token","confirm","review"} or data["confirm"] is not True
            or not isinstance(data["token"],str) or not 1 <= len(data["token"]) <= 100):
        return 403, {}
    try:
        d = api.normalize(data["review"])
    except (ValueError, TypeError):
        return 422, {}
    guard = digest("|".join([scope,d["member"],d["amount"],d["expires"]]))
    key = "EPIC-" + api.uuid4().hex
    try:
        claimed = db.execute(update(links).where(
            cols.scope==scope, cols.owner==owner, cols.session_hash==digest(session),
            cols.token_hash==digest(data["token"]), cols.deadline>now, cols.status=="review",
            cols.order_hash==digest(json.dumps(d,sort_keys=True))).values(
                status="pending", guard=guard, order_hash=None, session_hash=None,
                payment_key=key, token_hash=None))
        if claimed.rowcount != 1:
            db.rollback()
            return 403, {"error":"expired"}
        db.commit()
    except IntegrityError:
        db.rollback()
        return 409, {"error":"duplicate"}
    # Never retry automatically. A crash or timeout leaves the reservation in place.
    try:
        status, result = api.create(cfg, api.payload(d,key), keep_id=True)
    except Exception:
        status, result = 502, {"error":"unknown"}
    values = {"status":"unknown"}
    if result.get("created"):
        stamp = datetime.now(timezone.utc).isoformat()
        values = dict(status="created", provider_id=result.pop("provider_id"), created=stamp,
            summary=json.dumps(dict(at=stamp, operator=operator, member=d["member"],
                name=d["name"], amount=d["amount"], expires=d["expires"], methods=d["methods"],
                phone=f"+{api.numbers.country_code_for_region(d['country'])} ••• {d['phone'][-3:]}",
                sms=result["sms"])))
    elif result.get("error") == "refused":
        values = dict(status="refused",guard=None)
    try:
        db.execute(update(links).where(cols.payment_key==key).values(**values))
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        result["historyFailed"] = True
    return status, result
