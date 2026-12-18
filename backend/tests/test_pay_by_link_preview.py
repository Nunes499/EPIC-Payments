"""Isolated ASGI checks. Run in a disposable process without network."""
import asyncio
import json
from datetime import date, timedelta
from types import SimpleNamespace

from app.api.dependencies import get_current_user
from app.main import app

path = "/sandbox/pay-by-link/preview"
if any(getattr(route, "path", "") == path for route in app.routes):
    raise RuntimeError("Sandbox route present in standard app")
from app.pay_by_link_sandbox import app as sandbox

sample = dict(member="A200", amount="5.00", methods=["MBW", "MB"],
              expires=str(date.today() + timedelta(days=2)))


async def check(role, expected, **changes):
    if role:
        sandbox.dependency_overrides[get_current_user] = lambda: SimpleNamespace(role=role)
    body = json.dumps({**sample, **changes}).encode()
    events = []

    async def receive():
        return {"type": "http.request", "body": body, "more_body": False}

    async def send(event):
        events.append(event)

    try:
        await sandbox({"type": "http", "asgi": {"version": "3.0"},
                       "method": "POST", "scheme": "http", "path": path,
                       "query_string": b"", "http_version": "1.1",
                       "headers": [(b"content-type", b"application/json")]},
                      receive, send)
    finally:
        sandbox.dependency_overrides.pop(get_current_user, None)
    if events[0]["status"] != expected:
        raise AssertionError((role, expected, events[0]["status"]))
    if expected == 200:
        result = json.loads(events[1]["body"])
        assert result["sent"] is False and result["link_created"] is False
        assert result["amount"] == "5.00" and result["mode"] == "simulation"
        assert result["methods"] == changes.get("methods", sample["methods"])
        return result["channels_preview"]


async def run():
    await check(None, 401)
    await check("collaborator", 403)
    for channel, channels in [("NONE", []), ("SMS", ["SMS"]),
                              ("EMAIL", ["EMAIL"]), ("BOTH", ["SMS", "EMAIL"])]:
        actual = await check("admin", 200, channel=channel)
        assert actual == channels
    for method in ["MB", "MBW"]:
        await check("admin", 200, methods=[method])
    for invalid in [dict(amount="0"), dict(amount="1.001"), dict(methods=[]),
                    dict(methods=["MB", "MB"]), dict(methods=["CC"]),
                    dict(expires="2000-01-01"), dict(phone="invalid"),
                    dict(channel="OTHER"), dict(member="ABC")]:
        await check("admin", 422, **invalid)
    print("OK: 17 testes. Sem SMS, links reais ou pagamentos.")


if __name__ == "__main__":
    asyncio.run(run())
