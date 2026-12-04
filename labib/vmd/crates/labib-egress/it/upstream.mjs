/**
 * The egress integration test's stand-in for GitHub and Gmail over HTTPS (run.sh, level 2): HTTP/2 and HTTP/1.1 on
 * 10.99.0.1:443 with a certificate from the test's own authority (never Labib's), which the egress must verify.
 *
 *   node upstream.mjs <out dir> <key.pem> <cert.pem> <git root>
 *
 * - GET answers `[]`; any other method is logged to <out dir>/https.log as "<method> <host> <path> h<version>" and
 *   answers 201 `{"ok":true}`.
 * - github.com's `<owner>/<repo>.git/...` is real git smart HTTP: `git http-backend` over the bare repositories in
 *   <git root>, pushes included (each receive-pack POST is logged as above).
 * The service is where a request goes after "go", so it may see the test's canary; the canary check reads only the
 * egress's and the core's own files.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { createSecureServer } from 'node:http2';

const [out, key, cert, gitRoot] = process.argv.slice(2);
const log = (line) => appendFileSync(`${out}/https.log`, `${line}\n`);

function git(req, res, url, host) {
  const h = req.headers;
  const env = {
    PATH: process.env.PATH, HOME: gitRoot, GIT_CONFIG_NOSYSTEM: '1', GIT_PROJECT_ROOT: gitRoot, GIT_HTTP_EXPORT_ALL: '1',
    PATH_INFO: url.pathname, QUERY_STRING: url.search.slice(1), REQUEST_METHOD: req.method, CONTENT_TYPE: h['content-type'] ?? '',
    REMOTE_USER: 'agent', REMOTE_ADDR: '10.99.0.9',
    ...(h['content-length'] ? { CONTENT_LENGTH: h['content-length'] } : {}),
    ...(h['content-encoding'] ? { HTTP_CONTENT_ENCODING: h['content-encoding'] } : {}),
    ...(h['git-protocol'] ? { GIT_PROTOCOL: h['git-protocol'] } : {}),
  };
  if (req.method === 'POST' && url.pathname.endsWith('/git-receive-pack')) log(`POST ${host} ${url.pathname} h${req.httpVersion}`);
  const p = spawn('git', ['http-backend'], { env });
  req.pipe(p.stdin);
  p.stdin.on('error', () => undefined);
  let buf = Buffer.alloc(0);
  let started = false;
  p.stdout.on('data', (d) => {
    if (started) { res.write(d); return; }
    buf = Buffer.concat([buf, d]);
    let end = buf.indexOf('\r\n\r\n');
    let skip = 4;
    if (end < 0) { end = buf.indexOf('\n\n'); skip = 2; }
    if (end < 0) return;
    let status = 200;
    const headers = {};
    for (const line of buf.subarray(0, end).toString().split(/\r?\n/)) {
      const at = line.indexOf(':');
      if (at < 0) continue;
      const name = line.slice(0, at).trim().toLowerCase();
      const value = line.slice(at + 1).trim();
      if (name === 'status') status = Number.parseInt(value, 10);
      else headers[name] = value;
    }
    res.writeHead(status, headers);
    started = true;
    res.write(buf.subarray(end + skip));
  });
  p.stdout.on('end', () => { if (!started) res.writeHead(500); res.end(); });
}

const server = createSecureServer({ key: readFileSync(key), cert: readFileSync(cert), allowHTTP1: true }, (req, res) => {
  const host = String(req.headers[':authority'] ?? req.headers.host ?? '').split(':')[0];
  const url = new URL(req.url, 'https://x');
  if (host === 'github.com' && /\.git\//.test(url.pathname)) { git(req, res, url, host); return; }
  req.resume();
  req.on('end', () => {
    if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('[]'); return; }
    log(`${req.method} ${host} ${url.pathname} h${req.httpVersion}`);
    res.writeHead(201, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
  });
});
server.listen(443, '10.99.0.1');
