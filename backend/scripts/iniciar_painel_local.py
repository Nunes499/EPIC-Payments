"""Local admin preview with explicit read-only production lookup. Run from repository root."""
import sys
import base64, hashlib, http.client, json, os, runpy, shutil, socket, subprocess, threading, time
from contextlib import ExitStack
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend" / "app" / "services"))
HOST = '127.0.0.1'
DB, API = 'epic-db-sandbox', 'epic-backend-sandbox'
PREVIEW = '/sandbox/pay-by-link/preview'
seen = threading.Event()
FORWARD = """
import base64,json,sys,requests
x=json.load(sys.stdin)
with requests.Session() as s:
    s.trust_env=False
    r=s.request(x['method'],'http://127.0.0.1:8000'+x['path'],
        data=base64.b64decode(x['body']),headers=x['headers'],timeout=20,allow_redirects=False)
    print(json.dumps([r.status_code,base64.b64encode(r.content).decode(),
        r.headers.get('Content-Type','application/octet-stream')]))
"""

def output(*args, packet=None):
    result = subprocess.run(args,input=packet,capture_output=True,timeout=30)
    if result.returncode:
        raise SystemExit('Falhou: ' + ' '.join(args[:3]) + '. Verifique Docker e Git.')
    return result.stdout.strip()

def verify():
    if output('git','branch','--show-current') != b'wip/testes-easypay-pay-by-link':
        raise SystemExit('Abra a pasta do projeto na branch de testes do Pay by Link.')
    for port in (3001,8001,8003):
        with socket.socket() as sock:
            if sock.connect_ex((HOST,port)) == 0:
                raise SystemExit(f'Porta {port} ocupada. Verifique os terminais.')
    db, api = json.loads(output('docker','inspect',DB,API))
    mode=api['HostConfig']['NetworkMode']
    if not (db['State']['Running'] and api['State']['Running'] and
            db['HostConfig']['NetworkMode']=='none' and mode in
            ('container:'+db['Id'],'container:'+DB)):
        raise SystemExit('Confirme os dois contentores de teste e o isolamento da rede.')
    script=ROOT/'backend/scripts/pay_by_link_local.py'
    if hashlib.sha256(script.read_text(encoding='utf-8').encode()).hexdigest() != '1d841bd83b487c1d20354b0394b9ce552feb53884201bbfd7de7d0c40f92c3c1':
        raise SystemExit('Versao diferente do auxiliar Pay by Link. Verifique o ficheiro.')
    return runpy.run_path(str(script))['simulate']

LOOKUP = "/sandbox/pay-by-link/lookup"
lock = threading.Lock()


def authorize(auth):
    """Only the fixed 5 EUR test case. Never forward a sandbox token to EasyPay."""
    if not auth.startswith("Bearer ") or not auth[7:].strip():
        return 401, {}
    packet = json.dumps(dict(method="GET", path="/auth/me", body="",
                             headers={"Authorization": auth})).encode()
    status, encoded, _ = json.loads(output(
        "docker", "exec", "-i", API, "python", "-B", "-c", FORWARD, packet=packet))
    if status != 200:
        return (401 if status == 401 else 403), {}
    profile = json.loads(base64.b64decode(encoded))
    if profile.get("role") != "admin" or profile.get("is_active") is not True:
        return 403, {}
    return 200, {}


def lookup(auth):
    status, result = authorize(auth)
    if status != 200:
        return status, result
    if not lock.acquire(False):
        return 429, {}
    try:
        from datetime import datetime, timezone
        from decimal import Decimal
        from dotenv import dotenv_values
        from pay_by_link_lookup import lookup_links
        rows = lookup_links(
            dotenv_values(ROOT / "backend" / ".env", interpolate=False),
            amount=Decimal("5.00"),
            expires_utc=datetime(2027, 1, 15, 23, 59, 59, tzinfo=timezone.utc))
        if len(rows) != 1:
            return (404 if not rows else 409), {}
        row = rows[0]
        return 200, dict(
            state=row.link_status, check=row.next_check,
            methods=[m for m in ("MBW", "MB") if m in row.methods],
            channels=[c for c in ("SMS", "EMAIL") if c in row.channels],
            checked=datetime.now(timezone.utc).isoformat())
    finally:
        lock.release()


SMS = "/sandbox/pay-by-link/sms"


def sms_request(auth, body):
    status, result = authorize(auth)
    if status != 200:
        return status, result
    from dotenv import dotenv_values
    try:
        data = json.loads(body)
    except ValueError:
        return 422, {}
    return sms.handle(auth, data, lambda: dotenv_values(ROOT / "backend/.env", interpolate=False))


class Bridge(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def serve(self):
        port=self.server.server_port
        if self.headers.get('Host') != f'{HOST}:{port}' or self.headers.get('Origin'):
            return self.send_error(403)
        if not self.path.startswith('/') or self.path.startswith('//'):
            return self.send_error(400)
        path=urlsplit(self.path).path
        if self.command=='POST' and path not in ('/auth/login',PREVIEW,LOOKUP,SMS):
            return self.send_error(405)
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<=n<=16384 or self.headers.get('Transfer-Encoding'):
                return self.send_error(413)
            body=self.rfile.read(n)
            if path == SMS:
                if port != 8003 or self.command != "POST" or self.path != SMS:
                    return self.send_error(405)
                status, result = sms_request(self.headers.get("Authorization", ""), body)
                data, mime = json.dumps(result).encode(), "application/json"
            elif path == LOOKUP:
                if port != 8003 or self.command != "POST" or self.path != LOOKUP or body != b"{}":
                    return self.send_error(405)
                status, result = lookup(self.headers.get("Authorization", ""))
                data, mime = json.dumps(result).encode(), "application/json"
            elif path==PREVIEW and self.command=='POST':
                status,data,mime=simulate(body,self.headers.get('Authorization',''))
                if status==401: seen.set()
            else:
                headers={k:self.headers[k] for k in ('Content-Type','Authorization','Accept') if k in self.headers}
                packet=json.dumps(dict(method=self.command,path=self.path,headers=headers,
                    body=base64.b64encode(body).decode())).encode()
                status,encoded,mime=json.loads(output('docker','exec','-i',API,'python','-B','-c',FORWARD,packet=packet))
                data=base64.b64decode(encoded)
        except (Exception,SystemExit) as exc:
            print('Erro local:',type(exc).__name__,flush=True)
            return self.send_error(502)
        print(port,self.command,path,status,flush=True)
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('X-EPIC-Environment','sandbox')
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(data)
    do_GET=do_POST=serve

def probe(port,path,post=False):
    conn=http.client.HTTPConnection(HOST,port,timeout=40)
    try:
        if post:
            conn.request('POST',path,b'{}',{'Content-Type':'application/json',
                'Cookie':'epic_payments_session=invalid-sandbox-probe',
                'Origin':'http://127.0.0.1:3001'} if port==3001 else {'Content-Type':'application/json'})
        else:
            conn.request('GET',path)
        resp=conn.getresponse()
        resp.read()
        return resp.status
    finally:
        conn.close()

def check_front():
    for _ in range(60):
        try:
            with socket.create_connection((HOST,3001),timeout=1): break
        except OSError: time.sleep(1)
    else:
        print('Frontend indisponivel na porta 3001.',flush=True)
        return
    try:
        seen.clear()
        code=probe(3001,'/api/backend'+PREVIEW,True)
        if seen.is_set() and code==401:
            print('OK: rota verificada. Abra http://127.0.0.1:3001/pay_by_link',flush=True)
        else:
            print('Rota por confirmar. HTTP',code,'Pedido recebido:',seen.is_set(),flush=True)
    except OSError as exc:
        print('Falha ao testar o frontend:',type(exc).__name__,flush=True)

def main():
    global simulate, sms
    import argparse
    from pay_by_link_sms import Sms
    parser = argparse.ArgumentParser()
    parser.add_argument("--sms-real", action="store_true", help="Ativa confirmacao individual em producao")
    args = parser.parse_args()
    sms = Sms(Path.home() / ".epic-payments" / "sms-links", args.sms_real)
    print("SMS EasyPay: " + ("PRODUCAO com codigo local" if args.sms_real else "SIMULACAO"))
    simulate=verify()
    with ExitStack() as stack:
        for port in (8001,8003):
            server=stack.enter_context(ThreadingHTTPServer((HOST,port),Bridge))
            threading.Thread(target=server.serve_forever,daemon=True).start()
            stack.callback(server.shutdown)
            if probe(port,'/health')!=200 or probe(port,PREVIEW,True)!=401:
                raise SystemExit(f'Falhou o teste local da porta {port}.')
        print('OK: Docker e simulador. A iniciar o frontend...',flush=True)
        env=dict(os.environ,API_URL='http://127.0.0.1:8003',NEXT_PUBLIC_API_URL='http://127.0.0.1:8003')
        env.pop('MIGRATION_GATE_KEY',None)
        threading.Thread(target=check_front,daemon=True).start()
        return subprocess.call([shutil.which('npm.cmd') or 'npm','run','dev:vinext','--','--host',HOST],
                               cwd=ROOT/'frontend',env=env)

if __name__=='__main__':
    try: raise SystemExit(main())
    except KeyboardInterrupt: print('Arranque local interrompido.')
