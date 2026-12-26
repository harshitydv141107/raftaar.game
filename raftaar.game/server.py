"""Run with python3 server.py on the computer displaying the race."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from threading import Condition
import json
import math
import mimetypes
import os
import secrets
import shutil
import socket
import ssl
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
SSL_DIR = ROOT / '.ssl'
PIN = str(1000 + secrets.randbelow(9000))
TOKEN = secrets.token_urlsafe(24)
PUBLIC = {'phone.html', 'pair.js', 'style.css'}
DESKTOP = {'index.html', 'game.js', 'engine.js', 'cover.jpg', 'alpine.js', 'trees.js'} | {f'c{i}.js' for i in range(5)}
updates = Condition()
version = 0
controls = b'{}'


def find_openssl():
    found = shutil.which('openssl')
    if found:
        return found
    for path in (
        r'C:\Program Files\Git\mingw64\bin\openssl.exe',
        r'C:\Program Files\Git\usr\bin\openssl.exe',
        r'C:\Program Files (x86)\Git\mingw64\bin\openssl.exe',
        r'C:\Program Files (x86)\Git\usr\bin\openssl.exe',
    ):
        if os.path.exists(path):
            return path
    return None


def ensure_cert(ip):
    SSL_DIR.mkdir(exist_ok=True)
    cert = SSL_DIR / 'cert.pem'
    key = SSL_DIR / 'key.pem'
    ip_file = SSL_DIR / 'ip.txt'
    if cert.exists() and key.exists() and ip_file.exists() and ip_file.read_text().strip() == ip:
        return cert, key
    openssl = find_openssl()
    if not openssl:
        raise RuntimeError('OpenSSL not found. Install Git for Windows or OpenSSL to use --https.')
    cfg = SSL_DIR / 'openssl.cnf'
    cfg.write_text(
        f"""[req]
distinguished_name = dn
x509_extensions = ext
prompt = no

[dn]
CN = {ip}

[ext]
subjectAltName = DNS:localhost,IP:127.0.0.1,IP:{ip}
basicConstraints = CA:FALSE
keyUsage = digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
""",
        encoding='utf-8',
    )
    subprocess.run(
        [
            openssl, 'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
            '-keyout', str(key), '-out', str(cert),
            '-days', '365', '-config', str(cfg),
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    ip_file.write_text(ip, encoding='utf-8')
    return cert, key


def local_ip():
    if sys.platform == 'darwin':
        for interface in ['en0', 'en1', 'en2']:
            result = subprocess.run(['/usr/sbin/ipconfig', 'getifaddr', interface], capture_output=True, text=True)
            if result.returncode == 0 and result.stdout.strip():
                return result.stdout.strip()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        try:
            sock.connect(('192.0.2.1', 80))
            return sock.getsockname()[0]
        except OSError:
            return '127.0.0.1'


class RaceServer(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *args):
        pass

    def respond(self, data, kind='text/plain', code=200):
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        url = urlsplit(self.path)
        name = url.path[1:] or 'index.html'
        local = self.client_address[0] in ('127.0.0.1', '::1')
        if name in PUBLIC or (local and name in DESKTOP):
            self.respond((ROOT / name).read_bytes(), mimetypes.guess_type(name)[0] or 'application/octet-stream')
        elif local and name == 'session':
            self.respond(json.dumps(dict(pin=PIN, link=link, token=TOKEN)).encode(), 'application/json')
        elif local and name == 'events' and parse_qs(url.query).get('token') == [TOKEN]:
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Connection', 'close')
            self.end_headers()
            seen = version
            try:
                self.wfile.write(b': connected\n\n')
                self.wfile.flush()
                while True:
                    with updates:
                        changed = updates.wait_for(lambda: version != seen, timeout=3)
                        seen = version
                        packet = b'data: ' + controls if changed else b': idle'
                    self.wfile.write(packet + b'\n\n')
                    self.wfile.flush()
            except OSError:
                return
        else:
            self.send_error(404)

    def do_POST(self):
        global controls, version
        url = urlsplit(self.path)
        if url.path != '/control' or parse_qs(url.query).get('pin') != [PIN]:
            self.send_error(403)
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 256:
                raise ValueError
            data = json.loads(self.rfile.read(length))
            steer = float(data['steer'])
            if not math.isfinite(steer):
                raise ValueError
            with updates:
                controls = json.dumps(dict(steer=max(-1,min(1,steer)), boost=data.get('boost') is True,
                                           brake=data.get('brake') is True)).encode()
                version += 1
                updates.notify_all()
            self.respond(b'ok')
        except (ValueError, KeyError, TypeError):
            self.send_error(400)


if __name__ == '__main__':
    use_https = '--https' in sys.argv
    ip = local_ip()
    with ThreadingHTTPServer(('0.0.0.0', 0), RaceServer) as server:
        scheme = 'http'
        if use_https:
            cert, key = ensure_cert(ip)
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.load_cert_chain(certfile=str(cert), keyfile=str(key))
            server.socket = ctx.wrap_socket(server.socket, server_side=True)
            scheme = 'https'
        port = server.server_port
        query = f'pin={PIN}&mode=local' if use_https else f'pin={PIN}'
        link = f'{scheme}://{ip}:{port}/phone.html?{query}'
        desktop = f'{scheme}://127.0.0.1:{port}/'
        print('Open on the computer:', desktop, flush=True)
        print('Phone on the same Wi-Fi:', link, flush=True)
        if use_https:
            print('Note: Self-signed cert -> tap Advanced -> Proceed on both computer and phone.', flush=True)
        print('Keep this window open. Press Ctrl+C to stop.')
        if sys.platform == 'darwin':
            subprocess.Popen(['open', desktop])
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
