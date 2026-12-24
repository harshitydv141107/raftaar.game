"""Run with python3 server.py on the computer displaying the race."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
from threading import Condition
import json
import math
import mimetypes
import secrets
import socket
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
PIN = str(1000 + secrets.randbelow(9000))
TOKEN = secrets.token_urlsafe(24)
PUBLIC = {'phone.html', 'pair.js', 'style.css'}
DESKTOP = {'index.html', 'game.js', 'engine.js', 'cover.jpg', 'alpine.js'} | {f'c{i}.js' for i in range(5)}
updates = Condition()
version = 0
controls = b'{}'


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
        local = self.client_address[0] == '127.0.0.1'
        if name in PUBLIC or (local and name in DESKTOP):
            self.respond((ROOT / name).read_bytes(), mimetypes.guess_type(name)[0] or 'application/octet-stream')
        elif local and name == 'session':
            self.respond(json.dumps(dict(pin=PIN, link=link, token=TOKEN)).encode(), 'application/json')
        elif local and name == 'events' and parse_qs(url.query).get('token') == [TOKEN]:
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            seen = version
            try:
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
    with ThreadingHTTPServer(('0.0.0.0', 0), RaceServer) as server:
        port = server.server_port
        link = f'http://{local_ip()}:{port}/phone.html?pin={PIN}'
        desktop = f'http://127.0.0.1:{port}/'
        print('Open on the computer:', desktop, flush=True)
        print('Phone on the same Wi-Fi:', link, flush=True)
        print('Keep this window open. Press Ctrl+C to stop.')
        if sys.platform == 'darwin':
            subprocess.Popen(['open', desktop])
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
