#!/bin/sh
# Network hold spike: the CA trust matrix of §3.2. Runs inside an unprivileged user + network +
# mount namespace (run.sh trust): /etc/hosts is replaced by a bind mount so the real names point
# at a local HTTPS server whose certificate comes from a throwaway CA made here, in /tmp, and
# gone when the namespace ends. Nothing leaves this machine.
#
#   trust.sh <spike dir>     (normally through: run.sh trust)
#
# Optional rows, prepared once (both stay in .spike/, never on the system):
#   uv venv .spike/venv --seed && uv pip install --python .spike/venv/bin/python requests httpx
#   (cd scripts/net-hold-spike/rs-trust && cargo build --release --features webpki \
#     && cp target/release/rs-trust ../../../.spike/bin/reqwest-webpki \
#     && cargo build --release --features native && cp target/release/rs-trust ../../../.spike/bin/reqwest-native)
#
# Prints "TRUST <tool> <condition> <TRUSTED|REFUSED(...)> <detail>". TRUSTED means the request
# reached the server, so the client accepted the Labib CA. NODE_UPSTREAM=<path to a nodejs.org
# build of node> adds rows for it (the image's NodeSource Node is such a build; Debian's and
# Ubuntu's own nodejs packages read the OpenSSL store instead).
#   none       no CA variable set: only the system store. Must fail (nothing trusts it by accident)
#   sslcert    SSL_CERT_FILE only (the system bundle plus the Labib CA)
#   design     every variable §3.2 lists
#   node-sys   SSL_CERT_FILE + NODE_USE_SYSTEM_CA=1 only (can Node follow the one bundle?)
#   outside    design, but the host (bank.test) is outside the CA's name constraints. Must fail
set -u
SPIKE=$1
HERE=$(cd "$(dirname "$0")" && pwd)
T=/tmp/trust
mkdir -p $T/home $T/npmcache
cd $T

# --- throwaway CA with name constraints, and two leaves ------------------------------------
cat > ca.cnf <<'EOF'
[req]
distinguished_name = dn
prompt = no
[dn]
CN = Labib spike CA (throwaway)
[v3_ca]
basicConstraints = critical, CA:TRUE, pathlen:0
keyUsage = critical, keyCertSign, cRLSign
subjectKeyIdentifier = hash
nameConstraints = critical, permitted;DNS:api.github.com, permitted;DNS:github.com, permitted;DNS:registry.npmjs.org, permitted;DNS:pypi.org
[leaf]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = @san
authorityKeyIdentifier = keyid
[san]
DNS.1 = api.github.com
DNS.2 = github.com
DNS.3 = registry.npmjs.org
DNS.4 = pypi.org
[bad]
basicConstraints = critical, CA:FALSE
keyUsage = critical, digitalSignature
extendedKeyUsage = serverAuth
subjectAltName = DNS:bank.test
authorityKeyIdentifier = keyid
EOF
q() { "$@" >/dev/null 2>&1 || { echo "setup failed: $*"; exit 1; }; }
q openssl req -x509 -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout ca.key -out ca.pem -days 7 -config ca.cnf -extensions v3_ca
q openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout leaf.key -out leaf.csr -subj /CN=api.github.com
q openssl x509 -req -in leaf.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out leaf.crt -days 7 -extfile ca.cnf -extensions leaf
q openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout bad.key -out bad.csr -subj /CN=bank.test
q openssl x509 -req -in bad.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out bad.crt -days 7 -extfile ca.cnf -extensions bad
cat leaf.crt ca.pem > leaf-chain.pem
cat bad.crt ca.pem > bad-chain.pem
SYS=/etc/ssl/certs/ca-certificates.crt
cat $SYS ca.pem > bundle.pem
o=$(openssl verify -CAfile ca.pem bad.crt 2>&1); echo "INFO openssl verify of the out-of-constraints leaf: $o" | tr '\n' ' '; echo

# --- the fake internet ---------------------------------------------------------------------
ip link set lo up
ip addr add 10.99.0.1/32 dev lo
ip addr add 10.99.0.2/32 dev lo
printf '127.0.0.1 localhost\n10.99.0.1 api.github.com github.com registry.npmjs.org pypi.org\n10.99.0.2 bank.test\n' > hosts
mount --bind $T/hosts /etc/hosts
: > hits; : > hits.alerts
python3 -I "$HERE/tls_server.py" 10.99.0.1 leaf-chain.pem leaf.key $T/hits 2>/dev/null & S1=$!
python3 -I "$HERE/tls_server.py" 10.99.0.2 bad-chain.pem bad.key $T/hits 2>/dev/null & S2=$!
sleep 1

VENV=$SPIKE/venv/bin
classify() { # classify <exit code> <output>
  low=$(printf '%s' "$2" | tr 'A-Z' 'a-z')
  case "$low" in
    *certificate*|*cert_*|*unknown_ca*|*"unknown ca"*|*self-signed*|*self_signed*|*"unable to get local issuer"*|*unable_to_get_issuer*|*"issuer"*|*"x509"*|*"invalid peer certificate"*|*unknownissuer*|*"name constraint"*|*"permitted subtree"*|*ssl*verif*|*"not trusted"*)
      echo "CERT-FAIL" ;;
    *) if [ "$1" = 0 ]; then echo "OK"; else echo "OTHER"; fi ;;
  esac
}
run() { # run <tool> <condition> <command...>; $H is the host
  tool=$1; cond=$2; shift 2
  # shellcheck disable=SC2086
  before=$(wc -l < $T/hits); abefore=$(wc -l < $T/hits.alerts)
  out=$(timeout 30 env -i $BASE $E "$@" 2>&1); rc=$?
  after=$(wc -l < $T/hits)
  # The server only sees a request after the client accepted its certificate: that is the verdict.
  if [ "$after" -gt "$before" ]; then verdict=TRUSTED; else verdict="REFUSED($(classify $rc "$out"))"; fi
  alert=$(tail -n +$((abefore + 1)) $T/hits.alerts | sort -u | tr '\n' ',' | sed 's/,$//')
  [ -n "$alert" ] && verdict="$verdict alert=$alert"
  detail=$(printf '%s' "$out" | tr '\n' ' ' | cut -c1-160)
  echo "TRUST $tool $cond $verdict rc=$rc $detail"
}

UVDIR=$(dirname "$(command -v uv 2>/dev/null || echo "${UV_BIN:-/nonexistent/uv}")")
BASE="PATH=/usr/local/bin:/usr/bin:/bin:$UVDIR HOME=$T/home XDG_CONFIG_HOME=$T/home/.config
  GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0 NPM_CONFIG_USERCONFIG=/dev/null NPM_CONFIG_CACHE=$T/npmcache
  NPM_CONFIG_UPDATE_NOTIFIER=false GH_CONFIG_DIR=$T/home/gh GH_TOKEN=throwaway-not-a-token
  GH_ENTERPRISE_TOKEN=throwaway-not-a-token GH_PROMPT_DISABLED=1
  PIP_CONFIG_FILE=/dev/null PIP_DISABLE_PIP_VERSION_CHECK=1 UV_NO_CACHE=1"
BUN=$(command -v bun || echo "${BUN_BIN:-}")

for cond in none sslcert design node-sys outside; do
  H=api.github.com
  case $cond in
    none)     E="" ;;
    sslcert)  E="SSL_CERT_FILE=$T/bundle.pem" ;;
    design|outside|node-sys)
      E="SSL_CERT_FILE=$T/bundle.pem CURL_CA_BUNDLE=$T/bundle.pem NODE_EXTRA_CA_CERTS=$T/ca.pem REQUESTS_CA_BUNDLE=$T/bundle.pem GIT_SSL_CAINFO=$T/bundle.pem PIP_CERT=$T/bundle.pem CARGO_HTTP_CAINFO=$T/bundle.pem DENO_CERT=$T/bundle.pem AWS_CA_BUNDLE=$T/bundle.pem"
      [ $cond = node-sys ] && E="SSL_CERT_FILE=$T/bundle.pem NODE_USE_SYSTEM_CA=1"
      [ $cond = outside ] && H=bank.test ;;
  esac
  # shellcheck disable=SC2086
  run curl $cond curl -sS -o /dev/null -w '%{http_code}' https://$H/zen
  run git $cond git ls-remote https://$H/o/r.git
  run node-https $cond node -e "require('https').get('https://$H/zen',r=>{console.log('OK',r.statusCode)}).on('error',e=>{console.log('ERR',e.code,e.message);process.exit(1)})"
  run node-fetch $cond node -e "fetch('https://$H/zen').then(r=>console.log('OK',r.status)).catch(e=>{console.log('ERR',e.cause&&e.cause.code,e.cause&&e.cause.message,e.message);process.exit(1)})"
  if [ -n "${NODE_UPSTREAM:-}" ] && [ -x "$NODE_UPSTREAM" ]; then
    run node-upstream-https $cond $NODE_UPSTREAM -e "require('https').get('https://$H/zen',r=>{console.log('OK',r.statusCode)}).on('error',e=>{console.log('ERR',e.code,e.message);process.exit(1)})"
    run node-upstream-fetch $cond $NODE_UPSTREAM -e "fetch('https://$H/zen').then(r=>console.log('OK',r.status)).catch(e=>{console.log('ERR',e.cause&&e.cause.code,e.cause&&e.cause.message,e.message);process.exit(1)})"
  fi
  run npm $cond npm view left-pad version --fetch-retries=0 --registry https://$H/
  run py-urllib $cond python3 -I -c "import urllib.request as u;print('OK',u.urlopen('https://$H/zen').status)"
  run py-requests-deb $cond python3 -I -c "import requests;print('OK',requests.get('https://$H/zen').status_code)"
  if [ -x $VENV/python ]; then
    run py-requests-pypi $cond $VENV/python -I -c "import requests;print('OK',requests.get('https://$H/zen').status_code)"
    run py-httpx $cond $VENV/python -I -c "import httpx;print('OK',httpx.get('https://$H/zen').status_code)"
    run pip $cond $VENV/python -m pip download --no-deps -d $T/pd --index-url https://$H/simple left-pad
  fi
  run uv $cond sh -c "echo six | uv pip compile - --index-url https://$H/simple --no-header -q"
  GHH=$H; [ $H = api.github.com ] && GHH=github.com
  run gh $cond env GH_HOST=$GHH gh api /zen
  run bun $cond $BUN -e "fetch('https://$H/zen').then(r=>console.log('OK',r.status)).catch(e=>{console.log('ERR',e.code,e.message);process.exit(1)})"
  [ -x $SPIKE/bin/reqwest-webpki ] && run rust-reqwest-webpki $cond $SPIKE/bin/reqwest-webpki https://$H/zen
  [ -x $SPIKE/bin/reqwest-native ] && run rust-reqwest-native $cond $SPIKE/bin/reqwest-native https://$H/zen
done
kill $S1 $S2 2>/dev/null; wait 2>/dev/null
