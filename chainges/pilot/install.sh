#!/usr/bin/env bash
# Installs the chaînges pilot Pod server on a fresh Ubuntu Server 24.04 machine (Bilbo).
# Run once, as your normal user (it uses sudo):   bash chainges/pilot/install.sh
#
# What it does:
#   1. Installs Node.js 22 (the version the server is tested on) and build tools.
#   2. Creates a system user "solid" that owns the server and its data, and nothing else.
#   3. Copies this repository to /opt/chainges-pods and builds it there.
#   4. Creates the data folder /srv/chainges-pods (on the encrypted disk) and the seed file.
#   5. Installs and starts the systemd service "chainges-pods" on port 3000 (closed to the network by the firewall).
#
# The server is reachable from outside only through the Cloudflare Tunnel (see GUIDE.md).
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
APP=/opt/chainges-pods
DATA=/srv/chainges-pods
ETC=/etc/chainges-pods

echo "== 1. Node.js 22"
if ! command -v node >/dev/null || [[ "$(node -p 'process.versions.node.split(".")[0]')" != "22" ]]; then
  sudo apt-get update
  sudo apt-get install -y ca-certificates curl gnupg build-essential rsync
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
node --version

echo "== 2. System user 'solid'"
id solid >/dev/null 2>&1 || sudo useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin solid

echo "== 3. Copy and build the server in $APP"
sudo mkdir -p "$APP"
sudo rsync -a --delete --exclude .git --exclude node_modules --exclude dist \
  --exclude chainges/data "$REPO"/ "$APP"/
sudo chown -R "$USER" "$APP"
( cd "$APP" && npm ci --no-audit --no-fund && npm run build )
sudo chown -R root:root "$APP"

echo "== 4. Data folder and settings"
sudo mkdir -p "$DATA" "$ETC"
sudo chown solid:solid "$DATA"
sudo chmod 700 "$DATA"
if [[ ! -f "$ETC/testers.json" ]]; then
  echo "[]" | sudo tee "$ETC/testers.json" >/dev/null
fi
sudo chown root:solid "$ETC/testers.json"
sudo chmod 640 "$ETC/testers.json"

echo "== 5. Service"
sudo cp "$REPO/chainges/pilot/chainges-pods.service" /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now chainges-pods
sleep 8
systemctl --no-pager --lines=5 status chainges-pods || true
echo
echo "Done. Check it with:"
echo "  curl -s -o /dev/null -w '%{http_code}\\n' -H 'Host: pods.chainges.life' -H 'X-Forwarded-Proto: https' http://127.0.0.1:3000/"
echo "(200 means it is running.)"
