"""UDP helper for the network hold spike.

  python3 -I udp.py serve <host> <port> <tag>   answer every datagram with "<tag>"
  python3 -I udp.py ask   <host> <port>         send one datagram, print the answer or TIMEOUT
  python3 -I udp.py cask  <host> <port>         the same over a connected socket (as QUIC clients use)
  python3 -I udp.py ping  <host>                one ICMP echo over an unprivileged ICMP socket
"""
import socket
import sys


def serve(host, port, tag):
    fam = socket.AF_INET6 if ":" in host else socket.AF_INET
    s = socket.socket(fam, socket.SOCK_DGRAM)
    s.bind((host, int(port)))
    while True:
        _, peer = s.recvfrom(2048)
        s.sendto(tag.encode(), peer)


def ask(host, port, connected=False):
    fam = socket.AF_INET6 if ":" in host else socket.AF_INET
    s = socket.socket(fam, socket.SOCK_DGRAM)
    s.settimeout(1.5)
    try:
        if connected:
            s.connect((host, int(port)))
            s.send(b"q")
        else:
            s.sendto(b"q", (host, int(port)))
        data, _ = s.recvfrom(2048)
        print(data.decode())
    except socket.timeout:
        print("TIMEOUT")
    except OSError as e:
        print("ERR", e.errno, e.strerror)


def ping(host):
    import struct
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_ICMP)
        s.settimeout(1.5)
        s.sendto(struct.pack("!BBHHH", 8, 0, 0, 1, 1) + b"x", (host, 0))
        s.recv(100)
        print("ICMP-REPLY")
    except socket.timeout:
        print("TIMEOUT")
    except OSError as e:
        print("ERR", e.errno, e.strerror)


if __name__ == "__main__":
    if sys.argv[1] == "ping":
        ping(sys.argv[2])
    elif sys.argv[1] == "cask":
        ask(sys.argv[2], sys.argv[3], connected=True)
    elif sys.argv[1] == "serve":
        serve(*sys.argv[2:5])
    else:
        ask(*sys.argv[2:4])
