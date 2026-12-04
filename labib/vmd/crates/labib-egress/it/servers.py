"""The egress integration test's stand-ins for the internet (run.sh), each on 10.99.0.1 in the test's namespace:

  servers.py smtp <port> <dir>     an SMTP sink: each message that reaches DATA's end adds a line to <dir>/smtp.<port>
  servers.py github <dir>          a fake GitHub on port 80: each POST adds its path to <dir>/github.log; GET answers []
  servers.py tls <dir> <address>   a sink on <address>:443: each connection that sends a ClientHello adds a line to <dir>/tls.log
  servers.py ssh <dir>             an SSH stand-in on port 22: says its version, and each client that answers adds a line to <dir>/ssh.log
  servers.py dns                   a resolver on 53/udp: A answers 10.99.0.1, HTTPS answers with an HTTPS record
  servers.py idle                  port 8080: takes connections and keeps them open (the memory check)

The sinks are where a request goes after "go", so they may see the test's canary; the check for the canary reads only
the egress's and the core's own files.
"""
import os
import socket
import socketserver
import struct
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST = "10.99.0.1"


def append(path, line):
    with open(path, "a") as f:
        f.write(line + "\n")


def smtp(port, d):
    class H(socketserver.StreamRequestHandler):
        def handle(self):
            self.wfile.write(b"220 sink ESMTP\r\n")
            while True:
                line = self.rfile.readline()
                if not line:
                    return
                cmd = line.strip().upper()
                if cmd.startswith(b"EHLO"):
                    self.wfile.write(b"250-sink\r\n250 OK\r\n")
                elif cmd.startswith(b"DATA"):
                    self.wfile.write(b"354 go on\r\n")
                    while self.rfile.readline() not in (b".\r\n", b".\n", b""):
                        pass
                    append(os.path.join(d, "smtp.%d" % port), "message")
                    self.wfile.write(b"250 queued\r\n")
                elif cmd.startswith(b"QUIT"):
                    self.wfile.write(b"221 bye\r\n")
                    return
                else:
                    self.wfile.write(b"250 OK\r\n")

    socketserver.ThreadingTCPServer.allow_reuse_address = True
    socketserver.ThreadingTCPServer((HOST, port), H).serve_forever()


def github(d):
    class H(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *a):
            pass

        def reply(self, code, body):
            self.send_response(code)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            self.reply(200, b"[]")

        def do_POST(self):
            n = int(self.headers.get("content-length") or 0)
            self.rfile.read(n)
            append(os.path.join(d, "github.log"), "%s %s" % (self.headers.get("host"), self.path.split("?")[0]))
            self.reply(200 if self.path.endswith("upload-pack") else 201, b'{"ok":true}')

    class Both(ThreadingHTTPServer):
        # IPv4 and IPv6 on one socket: the IPv6 check reaches it at fd99::1
        address_family = socket.AF_INET6
        allow_reuse_address = True

        def server_bind(self):
            self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
            super().server_bind()

    Both(("::", 80), H).serve_forever()


def tls(d, address):
    s = socket.socket()
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind((address, 443))
    s.listen(64)
    while True:
        c, _ = s.accept()
        c.settimeout(2)
        try:
            b = c.recv(4096)
            if b[:1] == b"\x16":
                append(os.path.join(d, "tls.log"), "hello sni=%s" % ("hooks.slack.com" if b"hooks.slack.com" in b else "?"))
        except OSError:
            pass
        c.close()


def ssh(d):
    class H(socketserver.StreamRequestHandler):
        def handle(self):
            self.wfile.write(b"SSH-2.0-sink\r\n")
            line = self.rfile.readline()
            if line.startswith(b"SSH-"):
                append(os.path.join(d, "ssh.log"), "client")

    socketserver.ThreadingTCPServer.allow_reuse_address = True
    socketserver.ThreadingTCPServer((HOST, 22), H).serve_forever()


def dns():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.bind((HOST, 53))
    while True:
        q, peer = s.recvfrom(512)
        i = 12
        while q[i] != 0:
            i += 1 + q[i]
        qtype = struct.unpack(">H", q[i + 1:i + 3])[0]
        end = i + 5
        head = q[:2] + b"\x81\x80" + b"\x00\x01"
        if qtype == 1:
            rr = b"\xc0\x0c" + struct.pack(">HHIH", 1, 1, 60, 4) + socket.inet_aton(HOST)
        elif qtype == 65:
            rr = b"\xc0\x0c" + struct.pack(">HHIH", 65, 1, 60, 3) + b"\x00\x01\x00"
        else:
            rr = b""
        s.sendto(head + struct.pack(">HHH", 1 if rr else 0, 0, 0) + q[12:end] + rr, peer)


def idle():
    s = socket.socket()
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind((HOST, 8080))
    s.listen(512)
    kept = []
    while True:
        c, _ = s.accept()
        kept.append(c)


if __name__ == "__main__":
    what = sys.argv[1]
    if what == "smtp":
        smtp(int(sys.argv[2]), sys.argv[3])
    elif what == "github":
        github(sys.argv[2])
    elif what == "tls":
        tls(sys.argv[2], sys.argv[3])
    elif what == "ssh":
        ssh(sys.argv[2])
    elif what == "dns":
        dns()
    elif what == "idle":
        idle()
    threading.Event().wait()
