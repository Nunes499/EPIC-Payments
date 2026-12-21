"""Read-only EasyPay link lookup. Credentials are supplied by the caller."""
import http.client
import json
from urllib.parse import urlencode

if __package__:
    from .pay_by_link_reader import read_links
else:
    from pay_by_link_reader import read_links

HOST = "api.prod.easypay.pt"
BASE = "https://" + HOST + "/2.0"


class LookupError(Exception):
    pass


def lookup_links(config, *, amount, expires_utc):
    """Filter on the server, then require an exact amount and instant locally."""
    if (config.get("EASYPAY_API_URL") or "").rstrip("/") != BASE:
        raise LookupError("URL de producao diferente. Consulta cancelada.")
    if not amount.is_finite() or amount <= 0 or expires_utc.utcoffset() is None:
        raise LookupError("Valor ou validade invalida.")
    headers = {"AccountId": config.get("EASYPAY_ACCOUNT_ID"),
               "ApiKey": config.get("EASYPAY_API_KEY"), "Accept": "application/json"}
    if not all(headers.values()):
        raise LookupError("Credenciais incompletas.")

    from datetime import timedelta, timezone
    from decimal import Decimal
    day = expires_utc.astimezone(timezone.utc).date()
    tomorrow = day + timedelta(days=1)
    cent = Decimal("0.01")
    filters = {
        "amount": f"interval({amount-cent:.2f},{amount+cent:.2f})",
        "expiration_time": f"interval({day}T00:00:00Z,{tomorrow}T00:00:00Z)",
    }

    def fetch(query):
        conn = http.client.HTTPSConnection(HOST, timeout=60)
        try:
            path = "/2.0/link?" + urlencode({**filters, **query})
            conn.request("GET", path, headers=headers)
            response = conn.getresponse()
            if response.status != 200:
                raise LookupError(f"Consulta interrompida. HTTP {response.status}")
            data = response.read(2_000_001)
            if len(data) > 2_000_000:
                raise LookupError("Resposta demasiado grande.")
            return json.loads(data)
        finally:
            conn.close()

    rows = read_links(fetch, limit=25, max_pages=10)
    return [r for r in rows if r.amount == amount and r.expires_utc == expires_utc]
