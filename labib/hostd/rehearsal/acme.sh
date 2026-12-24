#!/bin/sh
# In place of acme.sh, for the rehearsal: a certificate from the rehearsal's own authority (/pki), and only when the name
# answers here over HTTP with a file from the webroot, as Let's Encrypt would ask.
what="" name="" web="" crt="" key="" reload=""
while [ $# -gt 0 ]; do case "$1" in
  --issue|--install-cert|--remove) what=$1 ;;
  -d) name=$2; shift ;; -w) web=$2; shift ;;
  --fullchain-file) crt=$2; shift ;; --key-file) key=$2; shift ;; --reloadcmd) reload=$2; shift ;;
esac; shift; done
case "$what" in
  --issue)
    f=acme-$$; mkdir -p "$web/.well-known/acme-challenge" && echo ok > "$web/.well-known/acme-challenge/$f"
    got=$(curl -fsS -m 5 "http://$name/.well-known/acme-challenge/$f"); rm -f "$web/.well-known/acme-challenge/$f"
    [ "$got" = ok ] || exit 1
    d=/tmp/acme/$name; mkdir -p "$d"
    openssl ecparam -genkey -name prime256v1 -noout -out "$d/key" && openssl req -new -key "$d/key" -subj "/CN=rehearsal" -out "$d/csr" 2>/dev/null
    printf 'subjectAltName=DNS:%s\n' "$name" > "$d/ext"
    openssl x509 -req -in "$d/csr" -CA /pki/ca.crt -CAkey /pki/ca.key -set_serial "0x$(openssl rand -hex 8)" -days 30 -extfile "$d/ext" -out "$d/crt" 2>/dev/null ;;
  --install-cert) cat "/tmp/acme/$name/key" > "$key" && cat "/tmp/acme/$name/crt" /pki/ca.crt > "$crt" && sh -c "$reload" ;;
  --remove) rm -rf "/tmp/acme/$name" ;;
esac
