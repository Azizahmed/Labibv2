#!/bin/sh
# One rehearsal host's nginx: this folder's own configuration for $NAME, and the real labib-nginx-sync.
set -e
mkdir -p /etc/nginx/labib/certs /etc/nginx/labib/map /var/lib/labib-acme
chown 1000:1000 /etc/nginx/labib/map /srv/labib/backups
cat /pki/ca.crt >> /etc/ssl/certs/ca-certificates.crt
rm -f /etc/nginx/http.d/default.conf
sed "s/host1\.labib\.bot/$NAME.labib.bot/g" /reh/labib-hostd.conf > /etc/nginx/http.d/labib-hostd.conf
sed "s/resolver [^;]*;/resolver $DNS_IP valid=5s ipv6=off;/" /reh/labib-computers.conf > /etc/nginx/http.d/labib-computers.conf
printf 'proxy_set_header X-Labib-Knock "%s";\n' "$KNOCK_TOKEN" > /etc/nginx/labib/knock-token.conf
# hostd's own certificate needs an nginx that answers on port 80 first
[ -s /etc/nginx/labib/map/computers.map ] || : > /etc/nginx/labib/map/computers.map
mv /etc/nginx/http.d/labib-hostd.conf /tmp/hostd.conf
nginx
cat > /etc/nginx/http.d/labib-hostd.conf <<CONF
server { listen 80; server_name $NAME.labib.bot; location / { root /var/lib/labib-acme; } }
CONF
nginx -s reload; sleep 1
/reh/acme.sh --issue -d "$NAME.labib.bot" -w /var/lib/labib-acme
/reh/acme.sh --install-cert -d "$NAME.labib.bot" --fullchain-file "/etc/nginx/labib/certs/$NAME.labib.bot.crt" --key-file "/etc/nginx/labib/certs/$NAME.labib.bot.key" --reloadcmd true
mv /tmp/hostd.conf /etc/nginx/http.d/labib-hostd.conf
nginx -t && nginx -s reload
set +e
exec env ACME=/reh/acme.sh DOMAIN="$NAME.c.labib.bot" /reh/labib-nginx-sync
