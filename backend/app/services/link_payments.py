"""One payment row per confirmed EPIC link. No payment creation or SMS here."""
from datetime import date, datetime, timezone
from decimal import Decimal, InvalidOperation
import json
import os
from uuid import UUID

import requests
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.core.config import settings
from app.models import PaymentReference as Ref
from app.services import easypay_service as ep
from app.services.pay_by_link_shared import links, digest
from app.services.pay_by_link_sms import expiry, HOST

LINKS = ("link", "link_mb", "link_mbw")


def scope():
    return digest("live:" + settings.easypay_account_id)


def sync_links(db):
    """Include older shared history and recover a missed projection after a crash."""
    if os.getenv("EPIC_LINK_MODE") != "live" or not settings.easypay_account_id:
        return
    c = links.c
    rows = db.execute(select(c.payment_key, c.summary, c.created)
        .where(c.status == "created", c.scope == scope(), c.provider_id.is_not(None),
               c.payment_key.is_not(None), c.summary.is_not(None),
               ~select(Ref.id).where(Ref.operation_key == c.payment_key).exists())
        .order_by(links.c.id)).all()
    if not rows:
        return
    values = []
    for row in rows:
        d = json.loads(row.summary)
        at = datetime.fromisoformat(row.created)
        values.append(dict(operation_key=row.payment_key, member_number=d["member"],
            member_name=d["name"], value=Decimal(d["amount"]), creation_status="link",
            payment_status="pending", created_by_name=d["operator"], created_at=at,
            creation_checked_at=at,
            expires_at=datetime.fromisoformat(expiry(date.fromisoformat(d["expires"])))))
    db.execute(insert(Ref.__table__).values(values).on_conflict_do_nothing(
        index_elements=["operation_key"]))
    db.commit()


def fetch_link(provider_id):
    _, _, url = ep._credentials()
    if url != "https://" + HOST + "/2.0":
        raise ep.EasypayError("Conta EasyPay indisponível.")
    response = requests.get(f"{url}/link/{UUID(provider_id)}", headers=ep._headers(),
                            allow_redirects=False, timeout=8)
    if response.status_code != 200:
        raise ep.EasypayError("Não foi possível consultar o link na EasyPay.")
    return response.json()


def find_by_notification(db, payload):
    """For an early event without the EPIC key, resolve it from the merchant API."""
    if os.getenv("EPIC_LINK_MODE") != "live":
        return None
    try:
        pid = str(UUID(payload.id))
    except (ValueError, TypeError):
        return None
    if not db.scalar(select(Ref.id).where(Ref.creation_status.in_(LINKS),
            Ref.easypay_id.is_(None), Ref.payment_status == "pending").limit(1)):
        return None
    try:
        result = ep.get_single_payment(pid)
    except ep.EasypayError as exc:
        if str(exc).startswith("Easypay HTTP 404"):
            return None
        raise
    if not isinstance(result, dict) or result.get("id") != pid:
        return None
    keys = [result.get("key"), result.get("transaction_key")]
    keys = [k for k in keys if isinstance(k, str) and k.startswith("EPIC-")]
    if not keys:
        return None
    return db.scalar(select(Ref).where(Ref.creation_status.in_(LINKS),
                                       Ref.operation_key.in_(keys)).limit(1))


def refresh_link(db, item, parse_time, notification_id=None):
    c = links.c
    provider = db.scalar(select(c.provider_id).where(c.scope == scope(),
        c.payment_key == item.operation_key, c.status == "created"))
    if not provider:
        raise ep.EasypayError("Link não identificado nesta conta.")
    try:
        link = fetch_link(provider)
        pay = link["payment"]
        key = (pay.get("capture") or {}).get("key")
        if (link["type"] != "SINGLE" or UUID(link["id"]) != UUID(provider)
                or (key and key != item.operation_key)
                or Decimal(str(pay["single"]["requested_amount"])) != item.value):
            raise ValueError
        pid = pay.get("id")
        now = datetime.now(timezone.utc)
        data = None
        if not pid and notification_id:
            # If the link endpoint lags, require the exact merchant key on the single.
            pid = str(UUID(notification_id))
            data = ep.get_single_payment(pid)
            if item.operation_key not in (data.get("key"), data.get("transaction_key")):
                raise ep.EasypayError("A EasyPay ainda não associou o pagamento ao link.")
        if not pid:
            if item.easypay_id:
                raise ep.EasypayError("A EasyPay ainda não associou o pagamento ao link.")
            db.refresh(item, with_for_update=True)
            if item.easypay_id or item.payment_status == "paid":
                return False
            state = {"EXPIRED":"expired", "CANCELLED":"voided"}.get(link.get("status"), "pending")
            changed = state != item.payment_status
            item.payment_status, item.checked_at = state, now
            return changed
        pid = str(UUID(pid))
        if data is None:
            data = ep.get_single_payment(pid)
        if notification_id is not None and notification_id.lower() != pid:
            raise ValueError
        if (UUID(data["id"]) != UUID(pid) or Decimal(str(data["value"])) != item.value
                or data.get("currency", "EUR") != "EUR"):
            raise ValueError
        method = data.get("method") or {}
        kind = str(method.get("type") or "").upper()
        state = str(data["payment_status"]).lower()
        if state == "active":
            state = "pending"
        if state not in {"paid","pending","expired","failed","voided","deleted","authorised","error"}:
            raise ValueError
        entity, reference = method.get("entity"), method.get("reference")
        if kind not in {"", "MB", "MBW"}:
            raise ValueError
        if entity and reference and kind != "MBW":
            kind = "MB"
        paid_at = parse_time(data.get("paid_at")) if state == "paid" else None
    except (requests.RequestException, ValueError, KeyError, TypeError, AttributeError,
            InvalidOperation) as exc:
        raise ep.EasypayError("Não foi possível validar o pagamento do link.") from exc
    # Recheck after network I/O so an older pending response cannot undo a payment.
    db.refresh(item, with_for_update=True)
    if item.payment_status == "paid" and (state != "paid" or pid != item.easypay_id):
        return False
    if item.easypay_id != pid:
        item.entity = item.reference = None
        item.creation_status = "link"
    item.easypay_id = pid
    if kind == "MBW":
        item.creation_status = "link_mbw"
        item.entity = item.reference = None
    elif kind == "MB":
        item.creation_status = "link_mb"
        if entity and reference:
            item.entity, item.reference = str(entity), str(reference)
    item.payment_status = state
    item.paid_at = paid_at or item.paid_at
    changed = db.is_modified(item)
    item.checked_at = now
    return changed
