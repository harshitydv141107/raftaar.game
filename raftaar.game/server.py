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

PUBLIC = {
    'phone.html',
    'css/style.css',
    'css/phone.css',
    'js/pair.js',
}

DESKTOP = {
    'index.html',
    'vendor/engine.js',
    'assets/cover.jpg',
    'assets/alpine.js',
    'assets/trees.js',
    'assets/previews/trees.js',
    'js/game/config.js',
    'js/game/graphics.js',
    'js/game/performance.js',
    'js/game/circuit.js',
    'js/game/world.js',
    'js/game/car-detail.js',
    'js/game/assets.js',
    'js/game/effects.js',
    'js/game/hud.js',
    'js/game/main.js',
} | {f'assets/cars/c{i}.js' for i in range(5)} | {
    f'assets/previews/car{i}.png' for i in range(5)
}

MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
}

LOOPBACK_ADDRS = {'127.0.0.1', '::1', '::ffff:127.0.0.1'}

updates = Condition()
version = 0
controls = b'{}'
telemetry = b'{}'
link = ''


def guess_mime(name):
    suffix = Path(name).suffix.lower()
    return MIME_TYPES.get(suffix) or mimetypes.guess_type(name)[0] or 'application/octet-stream'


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
    if cert.exists() and key.exists() and ip_file.exists() and ip_file.read_text(encoding='utf-8').strip() == ip:
        return cert, key
    openssl = find_openssl()
    if not openssl:
        raise RuntimeError('OpenSSL not found. Install Git for Windows or OpenSSL to use --https.')
    san_ips = ['127.0.0.1']
    if ip != '127.0.0.1':
        san_ips.append(ip)
    san = ','.join(['DNS:localhost'] + [f'IP:{addr}' for addr in san_ips])
    cfg = SSL_DIR / 'openssl.cnf'
    cfg.write_text(
        f"""[req]
distinguished_name = dn
x509_extensions = ext
prompt = no

[dn]
CN = {ip}

[ext]
subjectAltName = {san}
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
            result = subprocess.run(
                ['/usr/sbin/ipconfig', 'getifaddr', interface],
                capture_output=True,
                text=True,
            )
            if result.returncode == 0 and result.stdout.strip():
                return result.stdout.strip()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        try:
            sock.connect(('192.0.2.1', 80))
            return sock.getsockname()[0]
        except OSError:
            return '127.0.0.1'


class RaceHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


class RaceServer(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *args):
        pass

    def respond(self, data, kind='text/plain; charset=utf-8', code=200):
        try:
            self.send_response(code)
            self.send_header('Content-Type', kind)
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            if data:
                self.wfile.write(data)
        except OSError:
            return

    def do_GET(self):
        url = urlsplit(self.path)
        name = url.path.lstrip('/') or 'index.html'
        if name == 'favicon.ico':
            self.respond(b'', 'image/x-icon', code=204)
            return
        local = self.client_address[0] in LOOPBACK_ADDRS
        if name in PUBLIC or (local and name in DESKTOP):
            target = (ROOT / name).resolve()
            try:
                target.relative_to(ROOT)
            except ValueError:
                self.send_error(403)
                return
            if not target.is_file():
                self.send_error(404)
                return
            self.respond(target.read_bytes(), guess_mime(name))
        elif local and name == 'session':
            payload = json.dumps({'pin': PIN, 'link': link, 'token': TOKEN}).encode('utf-8')
            self.respond(payload, 'application/json; charset=utf-8')
        elif local and name == 'events':
            token = parse_qs(url.query).get('token', [''])[0]
            if not secrets.compare_digest(token, TOKEN):
                self.send_error(403)
                return
            try:
                self.send_response(200)
                self.send_header('Content-Type', 'text/event-stream; charset=utf-8')
                self.send_header('Cache-Control', 'no-store')
                self.send_header('Connection', 'close')
                self.end_headers()
                seen = version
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
        global controls, version, telemetry
        url = urlsplit(self.path)
        if url.path == '/telemetry':
            token = parse_qs(url.query).get('token', [''])[0]
            if self.client_address[0] not in LOOPBACK_ADDRS or token != TOKEN:
                self.send_error(403)
                return
            try:
                length = int(self.headers.get('Content-Length', '0'))
                if not 0 < length <= 256:
                    raise ValueError
                data = json.loads(self.rfile.read(length))
                telemetry = json.dumps({
                    'racing': data.get('racing') is True,
                    'paused': data.get('paused') is True,
                    'speed': int(data['speed']),
                    'nitro': int(data['nitro']),
                }).encode('utf-8')
                self.respond(b'ok')
            except (AttributeError, ValueError, TypeError, KeyError, OverflowError):
                self.send_error(400)
            return
        pin = parse_qs(url.query).get('pin', [''])[0]
        if url.path != '/control' or not secrets.compare_digest(pin, PIN):
            self.send_error(403)
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 256:
                raise ValueError('Invalid content length')
            data = json.loads(self.rfile.read(length))
            steer = float(data['steer'])
            if not math.isfinite(steer):
                raise ValueError('Non-finite steer value')
            payload = json.dumps({
                'steer': max(-1.0, min(1.0, steer)),
                'pause': int(data.get('pause') or 0),
                'rtt': data.get('rtt') if isinstance(data.get('rtt'), (float, int)) and 0 <= data['rtt'] <= 60000 else None,
                'boost': data.get('boost') is True,
                'brake': data.get('brake') is True,
            }).encode('utf-8')
            with updates:
                controls = payload
                version += 1
                updates.notify_all()
            self.respond(telemetry, 'application/json')
        except (ValueError, KeyError, TypeError, OverflowError):
            self.send_error(400)
        except OSError:
            return


if __name__ == '__main__':
    use_https = '--http' not in sys.argv
    ip = local_ip()
    with RaceHTTPServer(('0.0.0.0', 0), RaceServer) as server:
        scheme = 'http'
        if use_https:
            try:
                cert, key = ensure_cert(ip)
                ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
                ctx.load_cert_chain(certfile=str(cert), keyfile=str(key))
                server.socket = ctx.wrap_socket(server.socket, server_side=True)
                scheme = 'https'
            except Exception as exc:
                print('Warning: HTTPS unavailable (' + str(exc) + '). Falling back to HTTP (touch controls only).', flush=True)
        port = server.server_port
        query = f'pin={PIN}&mode=local' if scheme == 'https' else f'pin={PIN}'
        link = f'{scheme}://{ip}:{port}/phone.html?{query}'
        desktop = f'{scheme}://127.0.0.1:{port}/'
        print('Open on the computer:', desktop, flush=True)
        print('Phone on the same Wi-Fi:', link, flush=True)
        if scheme == 'https':
            print('Note: Self-signed cert -> tap Advanced -> Proceed on both computer and phone (required for gyro/tilt).', flush=True)
        print('Keep this window open. Press Ctrl+C to stop.', flush=True)
        if sys.platform == 'darwin':
            subprocess.Popen(['open', desktop])
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
