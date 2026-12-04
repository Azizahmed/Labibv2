"""Throwaway HTTPS test server for the trust matrix: answers any method and path with 200 "{}".
Each request that arrives (so the client trusted the certificate) adds one line "hit" to <hits>.
python3 -I tls_server.py <ip> <cert.pem> <key.pem> <hits file>"""
import http.server
import ssl
import sys


class H(http.server.BaseHTTPRequestHandler):
    def _ok(self):
        with open(HITS, "a") as f:
            f.write("hit\n")
        n = int(self.headers.get("Content-Length") or 0)
        if n:
            self.rfile.read(n)
        body = b"{}"
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    do_GET = do_POST = do_HEAD = do_PUT = _ok

    def log_message(self, *a):
        pass


class Quiet(http.server.ThreadingHTTPServer):
    def get_request(self):
        # The handshake runs in accept(); a refusal shows up here with the client's TLS alert.
        try:
            return super().get_request()
        except ssl.SSLError as e:
            with open(HITS + ".alerts", "a") as f:
                f.write(f"{e.reason}\n")
            raise

    def handle_error(self, request, client_address):
        # Failed handshakes are the expected outcome of half the matrix. With TLS 1.3 some
        # clients' refusals arrive only on the first read, so they land here.
        e = sys.exc_info()[1]
        reason = getattr(e, "reason", None) or type(e).__name__
        with open(HITS + ".alerts", "a") as f:
            f.write(f"{reason}\n")


ip, cert, key, HITS = sys.argv[1:5]
srv = Quiet((ip, 443), H)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(cert, key)
srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
srv.serve_forever()
