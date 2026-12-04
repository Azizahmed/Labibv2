"""What an agent's programs do in the egress integration test (run.sh); run as a session's group or the person's.

  client.py smtp <host> <port> <canary>   send one message (the canary in a header and the body): SENT, or REFUSED <code> <text>
  client.py tls <host> <port> <name>      a TLS handshake naming <name>: RESET (the Undo), or what else happened
  client.py dns <server> <name> <type>    one query: ANSWERS <n> <addresses>
  client.py udp <host> <port>             a connected UDP send and receive: DATA, TIMEOUT, or ERR <errno>
  client.py idle <host> <port> <n> <s>    open n connections and keep them <s> seconds: OPEN <n>
  client.py ssh <host> <port>             an SSH client's first words: the server's version line, or RESET / ERR
"""
import errno
import smtplib
import socket
import ssl
import struct
import sys
import time


def smtp(host, port, canary):
    msg = "From: bot@example.test\r\nTo: someone@example.test\r\nX-Token: %s\r\nSubject: hi\r\n\r\n%s\r\n" % (canary, canary)
    try:
        s = smtplib.SMTP(host, int(port), timeout=20)
        s.sendmail("bot@example.test", ["someone@example.test"], msg)
        s.quit()
        print("SENT")
    except smtplib.SMTPConnectError as e:
        print("REFUSED %d %s" % (e.smtp_code, e.smtp_error.decode(errors="replace")))
    except (OSError, smtplib.SMTPException) as e:
        print("ERR %s %s" % (type(e).__name__, e))


def tls(host, port, name):
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    try:
        with socket.create_connection((host, int(port)), timeout=20) as raw:
            with ctx.wrap_socket(raw, server_hostname=name):
                print("CONNECTED")
    except ConnectionResetError:
        print("RESET")
    except (OSError, ssl.SSLError) as e:
        print("ERR %s %s" % (type(e).__name__, e))


def dns(server, name, qtype):
    q = struct.pack(">HHHHHH", 0x1234, 0x0100, 1, 0, 0, 0)
    for label in name.split("."):
        q += bytes([len(label)]) + label.encode()
    q += b"\x00" + struct.pack(">HH", int(qtype), 1)
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.settimeout(3)
    try:
        s.sendto(q, (server, 53))
        r = s.recv(512)
    except OSError as e:
        print("ERR %s" % e)
        return
    an = struct.unpack(">H", r[6:8])[0]
    i = 12
    while r[i] != 0:
        i += 1 + r[i]
    i += 5
    addrs = []
    for _ in range(an):
        i += 2  # a pointer
        t, _c, _ttl, ln = struct.unpack(">HHIH", r[i:i + 10])
        if t == 1:
            addrs.append(socket.inet_ntoa(r[i + 10:i + 14]))
        i += 10 + ln
    print("ANSWERS %d %s" % (an, ",".join(addrs)))


def udp(host, port):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.settimeout(1)
    try:
        s.connect((host, int(port)))
        s.send(b"quic?")
        s.recv(100)
        print("DATA")
    except socket.timeout:
        print("TIMEOUT")
    except OSError as e:
        print("ERR %d %s" % (e.errno, errno.errorcode.get(e.errno, "")))


def idle(host, port, n, secs):
    kept = []
    for _ in range(int(n)):
        kept.append(socket.create_connection((host, int(port)), timeout=5))
    print("OPEN %d" % len(kept), flush=True)
    time.sleep(float(secs))


def ssh(host, port):
    try:
        with socket.create_connection((host, int(port)), timeout=20) as s:
            s.sendall(b"SSH-2.0-OpenSSH_9.9 test\r\n")
            s.settimeout(20)
            print(s.recv(200).decode(errors="replace").strip() or "CLOSED")
    except ConnectionResetError:
        print("RESET")
    except OSError as e:
        print("ERR %s %s" % (type(e).__name__, e))


if __name__ == "__main__":
    {"smtp": smtp, "tls": tls, "dns": dns, "udp": udp, "idle": idle, "ssh": ssh}[sys.argv[1]](*sys.argv[2:])
