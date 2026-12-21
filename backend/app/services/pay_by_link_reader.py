"""Read-only conversion of EasyPay SINGLE links. No database or credentials."""
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from uuid import UUID


@dataclass(frozen=True)
class LinkRow:
    link_id: UUID
    payment_id: UUID | None
    link_status: str
    amount: Decimal
    expires_utc: datetime
    methods: tuple[str, ...]
    channels: tuple[str, ...]

    @property
    def next_check(self):
        if self.payment_id:
            return "CHECK_PAYMENT"
        if self.link_status == "ACTIVE":
            return "WAIT_FOR_PAYMENT_ID"
        if self.link_status in ("EXPIRED", "CANCELLED"):
            return "CLOSED_WITHOUT_PAYMENT_ID"
        return "REVIEW"


def _codes(values):
    if not isinstance(values, list) or not all(isinstance(v, str) and v for v in values):
        raise ValueError("Invalid codes")
    return tuple(dict.fromkeys(values))


def parse_link(row):
    """The link status is never proof of payment, including FINALIZED."""
    try:
        if row["type"] != "SINGLE":
            raise ValueError
        payment = row["payment"]
        raw = payment["single"]["requested_amount"]
        if not isinstance(raw, str):
            raise ValueError
        amount = Decimal(raw)
        if not amount.is_finite() or amount <= 0 or amount.quantize(Decimal("0.01")) != amount:
            raise ValueError
        expires = datetime.fromisoformat(row["expiration_time"])
        if expires.tzinfo is None:
            raise ValueError
        status = row["status"]
        if status not in ("ACTIVE", "FINALIZED", "EXPIRED", "CANCELLED"):
            status = "UNKNOWN"
        pid = payment.get("id")
        return LinkRow(
            UUID(str(row["id"])), None if pid is None else UUID(str(pid)),
            status, amount, expires.astimezone(timezone.utc),
            _codes(payment["methods"]), _codes(row.get("communication_channels", [])),
        )
    except (ValueError, KeyError, TypeError, AttributeError, InvalidOperation, OverflowError):
        raise ValueError("Invalid SINGLE link response") from None


def read_links(fetch_page, *, limit=25, max_pages=20):
    """Inject a GET /link page reader. Fail on incomplete or inconsistent results."""
    if not 1 <= limit <= 100 or max_pages < 1:
        raise ValueError("Invalid pagination")
    result, cursors = {}, set()
    query = {"limit": limit}
    for _ in range(max_pages):
        page = fetch_page(query.copy())
        if not isinstance(page, dict) or not isinstance(page.get("data"), list):
            raise ValueError("Invalid data")
        for item in page["data"]:
            link = parse_link(item)
            if result.setdefault(link.link_id, link) != link:
                raise ValueError("Conflicting link snapshots")
        meta = page.get("metadata")
        if not isinstance(meta, dict) or "next_cursor" not in meta:
            raise ValueError("Missing cursor")
        cursor = meta["next_cursor"]
        if cursor is None or cursor == "":
            return list(result.values())
        if not isinstance(cursor, str) or cursor in cursors:
            raise ValueError("Invalid cursor")
        cursors.add(cursor)
        query["cursor"] = cursor
    raise ValueError("Incomplete pagination")
