#!/bin/sh
# Science Academy WhatsApp gateway: install on a Linux server (Ubuntu / Debian)
# as a service that starts with the server and restarts itself if it stops.
# Run from this folder:   sudo sh install-server.sh
# Afterwards: open the app, Admin -> WhatsApp, and scan the QR shown there.
set -e
DIR=/opt/science-academy-whatsapp
SERVICE=science-academy-whatsapp

if [ "$(id -u)" != "0" ]; then echo "Please run: sudo sh install-server.sh"; exit 1; fi
cd "$(dirname "$0")"

# Node.js 22 or newer.
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  echo "Installing Node.js..."
  apt-get update -y
  apt-get install -y curl ca-certificates
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "Copying the program to $DIR..."
mkdir -p "$DIR"
cp index.mjs package.json config.json "$DIR"/
[ -f README.txt ] && cp README.txt "$DIR"/
# Already logged in elsewhere and copied the "auth" folder along: keep that login.
[ -d auth ] && cp -r auth "$DIR"/

cd "$DIR"
npm install --omit=dev --no-audit --no-fund

id -u wagateway >/dev/null 2>&1 || useradd --system --home-dir "$DIR" --shell /usr/sbin/nologin wagateway
chown -R wagateway:wagateway "$DIR"

cat > /etc/systemd/system/$SERVICE.service <<UNIT
[Unit]
Description=Science Academy WhatsApp gateway
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=$DIR
ExecStart=$(command -v node) index.mjs
Restart=always
RestartSec=10
User=wagateway

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable $SERVICE
systemctl restart $SERVICE
sleep 5
systemctl --no-pager --lines=0 status $SERVICE || true
echo
echo "Done. Open the Science Academy app: More -> WhatsApp. Scan the QR shown there"
echo "(WhatsApp on the academy phone -> Linked devices -> Link a device)."
echo "See its log any time:  sudo journalctl -u $SERVICE -f"
