"""One local operator, one SMS request at a time. No retries or SMSUP."""
import calendar
import sqlite3
from contextlib import closing
import phonenumbers as numbers
import hashlib
import http.client
import json
import re
import secrets
import threading
import time
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from uuid import uuid4

HOST = "api.prod.easypay.pt"


def expiry(day):
    # Lisbon at end of day: summer time from last Sunday in March until October.
    def last_sunday(month):
        end = day.replace(month=month, day=calendar.monthrange(day.year, month)[1])
        return end - timedelta(days=(end.weekday() + 1) % 7)
    hour = 22 if last_sunday(3) <= day < last_sunday(10) else 23
    return f"{day}T{hour}:59:59Z"


def mobile(raw, region):
    if not isinstance(region, str) or region not in numbers.SUPPORTED_REGIONS:
        raise ValueError
    compact = re.sub(r"[ ().-]", "", raw)
    if compact.startswith("00"):
        compact = "+" + compact[2:]
    if not re.fullmatch(r"[+]?[0-9]{5,15}", compact):
        raise ValueError
    try:
        number = numbers.parse(compact, region)
    except numbers.NumberParseException:
        raise ValueError from None
    if not numbers.is_valid_number_for_region(number, region) or numbers.number_type(number) not in (
            numbers.PhoneNumberType.MOBILE, numbers.PhoneNumberType.FIXED_LINE_OR_MOBILE):
        raise ValueError
    return numbers.format_number(number, numbers.PhoneNumberFormat.E164)


def history(directory, account, entry=None):
    if not account:
        raise ValueError
    scope = hashlib.sha256(account.encode()).hexdigest()
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    with closing(sqlite3.connect(directory / "recent.sqlite3")) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS recent (id INTEGER PRIMARY KEY, scope TEXT, item TEXT)")
        if entry is not None:
            db.execute("INSERT INTO recent(scope,item) VALUES (?,?)", (scope, json.dumps(entry)))
            db.execute("DELETE FROM recent WHERE scope=? AND id NOT IN "
                       "(SELECT id FROM recent WHERE scope=? ORDER BY id DESC LIMIT 10)", (scope, scope))
        return [json.loads(row[0]) for row in db.execute(
            "SELECT item FROM recent WHERE scope=? ORDER BY id DESC LIMIT 10", (scope,))]


def normalize(data):
    fields = {"member", "name", "phone", "amount", "expires", "description"}
    if not isinstance(data, dict) or set(data) - {"country"} != fields | {"methods"}:
        raise ValueError
    for field in fields:
        val = data[field]
        if not isinstance(val, str) or not val.isprintable() or not val.strip():
            raise ValueError
    d = {k: data[k].strip() for k in fields}
    d["member"] = d["member"].upper()
    if not re.fullmatch("[A-Z]?[0-9]{1,15}", d["member"]) or len(d["name"]) > 100 or len(d["description"]) > 120:
        raise ValueError
    d["country"] = data.get("country", "PT")
    d["phone"] = mobile(d["phone"], d["country"])
    d["amount"] = d["amount"].removesuffix("€").strip()
    if not re.fullmatch(r"[0-9]{1,7}([.,][0-9]{1,2})?", d["amount"]):
        raise ValueError
    amount = Decimal(d["amount"].replace(",", "."))
    if amount <= Decimal("0.50"):
        raise ValueError
    d["amount"] = f"{amount:.2f}"
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", d["expires"]):
        raise ValueError
    day = date.fromisoformat(d["expires"])
    if day.year > 2037 or datetime.fromisoformat(expiry(day)) <= datetime.now(timezone.utc):
        raise ValueError
    if data["methods"] not in (["MB"], ["MBW"], ["MBW", "MB"], ["MB", "MBW"]):
        raise ValueError
    d["methods"] = sorted(data["methods"])
    return d


def payload(d, key):
    return dict(type="SINGLE", expiration_time=expiry(date.fromisoformat(d["expires"])),
                customer=dict(name=d["name"], phone=d["phone"], language="PT"),
                communication_channels=["SMS"],
                payment=dict(single=dict(requested_amount=d["amount"]), methods=d["methods"],
                             capture=dict(descriptive=d["description"], key=key)))


def create(config, body, *, keep_id=False):
    headers = {"AccountId": config["EASYPAY_ACCOUNT_ID"], "ApiKey": config["EASYPAY_API_KEY"],
               "Accept": "application/json", "Content-Type": "application/json"}
    conn = http.client.HTTPSConnection(HOST, timeout=40)
    try:
        conn.request("POST", "/2.0/link", json.dumps(body).encode(), headers)
        res = conn.getresponse()
        if res.status in (400, 401, 403, 422):
            return 422, {"error": "refused", "http": res.status}
        if res.status == 201:
            record = json.loads(res.read(262144))
            if isinstance(record.get("id"), str) and record["id"].strip():
                result = {"created": True, "sms": record.get("communication_channels") == ["SMS"]}
                if keep_id:
                    result["provider_id"] = record["id"]
                return 200, result
        return 502, {"error": "unknown"}
    finally:
        conn.close()


class Sms:
    def __init__(self, directory, live=False):
        self.directory = directory
        self.live = live
        self.pending = None
        self.lock = threading.Lock()

    def handle(self, auth, data, config):
        if not isinstance(data, dict):
            return 422, {}
        if data == {"access": True}:
            return 200, {"allowed": True}
        if data == {"recent": True}:
            result = {"countries": {r: numbers.country_code_for_region(r)
                                    for r in sorted(numbers.SUPPORTED_REGIONS)}, "live": self.live}
            try:
                result["items"] = history(self.directory, config().get("EASYPAY_ACCOUNT_ID"))
            except (ValueError, sqlite3.Error, OSError):
                result["items"] = None
            return 200, result
        if not self.lock.acquire(False):
            return 409, {"error": "busy"}
        try:
            if set(data) == {"prepare"}:
                self.pending = None
                d = normalize(data["prepare"])
                if not self.live:
                    return 200, {"mode": "simulation", "review": d}
                token = secrets.token_hex(16)
                self.pending = (auth, token, d, time.monotonic() + 180)
                return 200, {"mode": "live", "review": d, "token": token}
            if not self.live or not self.pending or set(data) != {"token", "confirm", "review"}:
                return 403, {}
            owner, token, d, deadline = self.pending
            if owner != auth or data["token"] != token:
                return 403, {}
            self.pending = None
            if data["confirm"] is not True or data["review"] != d or time.monotonic() >= deadline:
                return 403, {"error": "expired"}
            d = normalize(d)
            cfg = config()
            if ((cfg.get("EASYPAY_API_URL") or "").rstrip("/") != "https://" + HOST + "/2.0"
                    or not cfg.get("EASYPAY_API_KEY") or not cfg.get("EASYPAY_ACCOUNT_ID")):
                return 503, {"error": "config"}
            # Reserve before network I/O. Survives restart even on ambiguous timeouts.
            fingerprint = "|".join([cfg["EASYPAY_ACCOUNT_ID"], d["member"], d["amount"], d["expires"]])
            marker = self.directory / hashlib.sha256(fingerprint.encode()).hexdigest()
            key = "EPIC-" + uuid4().hex
            try:
                self.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
                with marker.open("x", encoding="ascii") as f:
                    f.write(key)
            except FileExistsError:
                return 409, {"error": "duplicate"}
            try:
                status, result = create(cfg, payload(d, key))
                if result.get("error") == "refused":
                    marker.unlink()
                if result.get("created"):
                    try:
                        history(self.directory, cfg["EASYPAY_ACCOUNT_ID"], {
                            "at": datetime.now(timezone.utc).isoformat(),
                            "member": d["member"], "amount": d["amount"], "expires": d["expires"],
                            "methods": d["methods"], "sms": result["sms"],
                            "phone": f"+{numbers.country_code_for_region(d['country'])} ••• {d['phone'][-3:]}",
                        })
                    except (ValueError, sqlite3.Error, OSError):
                        result["historyFailed"] = True
                return status, result
            except Exception:
                return 502, {"error": "unknown"}
        except (ValueError, TypeError):
            return 422, {}
        finally:
            self.lock.release()
