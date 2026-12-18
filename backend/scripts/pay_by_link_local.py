"""Loopback-only bridge for the EPIC development frontend. No Docker writes."""
import hashlib
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import subprocess
from urllib.parse import urlsplit

PREVIEW = "/sandbox/pay-by-link/preview"
CONTAINER = "epic-backend-sandbox"
SOURCE = Path(__file__).resolve().parents[1] / "app" / "pay_by_link_sandbox.py"
# Only run the reviewed preview module. Never interpret HTTP input as Python.
RUNNER = """
import asyncio, json, sys
data = json.loads(sys.stdin.readline())
events = []
async def receive():
    return dict(type='http.request', body=data['body'].encode(), more_body=False)
async def send(event):
    events.append(event)
asyncio.run(app(dict(type='http', asgi=dict(version='3.0'), method='POST',
    scheme='http', path='/sandbox/pay-by-link/preview', query_string=b'',
    http_version='1.1', headers=[(b'authorization',data['auth'].encode()),
    (b'content-type', b'application/json')]), receive, send))
print(json.dumps([events[0]['status'],json.loads(events[1]['body'])]))
"""


def local(method, path, body=b"", headers=None):
    conn = http.client.HTTPConnection("127.0.0.1", 8001, timeout=30)
    try:
        conn.request(method, path, body, headers or {})
        response = conn.getresponse()
        if response.getheader("X-EPIC-Environment") != "sandbox":
            raise ValueError("Unexpected environment")
        return response.status, response.read(), response.getheader("Content-Type")
    finally:
        conn.close()


def simulate(body, auth):
    source = SOURCE.read_text(encoding="utf-8")
    if hashlib.sha256(source.encode()).hexdigest() != "b36997d717eccf8b6a37126896c927b19f251b4f7a923a177ecbf8008c4aa5d5":
        raise ValueError("Unexpected simulation module")
    # Keep the bearer token off the command line and out of logs.
    packet = json.dumps(dict(auth=auth, body=body.decode()))
    result = subprocess.run(
        ["docker", "exec", "-i", CONTAINER, "python", "-B", "-c", source + RUNNER],
        input=packet.encode(), capture_output=True, timeout=13, check=True,
    )
    status, data = json.loads(result.stdout.splitlines()[-1])
    return status, json.dumps(data).encode(), "application/json"


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def serve(self):
        if self.headers.get("Host") != "127.0.0.1:8003" or self.headers.get("Origin"):
            return self.send_error(403)
        path = urlsplit(self.path).path
        if not self.path.startswith("/") or self.path.startswith("//"):
            return self.send_error(400)
        if self.command == "POST" and path not in (PREVIEW, "/auth/login"):
            return self.send_error(405)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 <= length <= 16384 or self.headers.get("Transfer-Encoding"):
                return self.send_error(413)
            body = self.rfile.read(length)
            if path == PREVIEW and self.command == "POST":
                status, result, mime = simulate(body, self.headers.get("Authorization", ""))
            else:
                headers = {k: self.headers[k] for k in ("Authorization", "Content-Type", "Accept")
                           if k in self.headers}
                status, result, mime = local(self.command, self.path, body, headers)
        except Exception as exc:
            print("Local error:", type(exc).__name__, flush=True)
            return self.send_error(502)
        print(self.command, path, status, flush=True)
        self.send_response(status)
        self.send_header("Content-Type", mime or "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(result)))
        self.send_header("X-EPIC-Environment", "sandbox")
        self.end_headers()
        self.wfile.write(result)

    do_GET = do_POST = serve


if __name__ == "__main__":
    if local("GET", "/health")[0] != 200:
        raise SystemExit("Verifique o sandbox na porta 8001.")
    if simulate(b"{}", "")[0] != 401:
        raise SystemExit("Falhou o controlo de acesso.")
    with ThreadingHTTPServer(("127.0.0.1", 8003), Handler) as server:
        print("OK: sandbox 8001 confirmado. Sem login: 401. Pay by Link em 8003.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
