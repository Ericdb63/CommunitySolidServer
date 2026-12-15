#!/usr/bin/env bash
# Updates the chaînges pilot server on Bilbo to the latest version of this branch.
#   cd ~/CommunitySolidServer && git pull && bash chainges/pilot/update.sh
#
# Rebuilds the server in /opt/chainges-pods, installs the service file, and restarts it.
# The data in /srv/chainges-pods and the settings in /etc/chainges-pods are not touched.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
APP=/opt/chainges-pods

echo "== 1. Copy and build the new version in $APP"
sudo rsync -a --delete --exclude .git --exclude node_modules --exclude dist \
  --exclude chainges/data "$REPO"/ "$APP"/
sudo chown -R "$USER" "$APP"
( cd "$APP" && npm ci --no-audit --no-fund && npm run build )
sudo chown -R root:root "$APP"

echo "== 2. Invitation codes folder (only hashes of the codes are kept there)"
sudo mkdir -p /var/lib/chainges-invites
sudo chown solid:solid /var/lib/chainges-invites
sudo chmod 750 /var/lib/chainges-invites
sudo test -f /var/lib/chainges-invites/invites.json || echo "[]" | sudo -u solid tee /var/lib/chainges-invites/invites.json >/dev/null

echo "== 3. Service file and restart"
sudo cp "$REPO/chainges/pilot/chainges-pods.service" /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl restart chainges-pods
sleep 10
systemctl --no-pager --lines=5 status chainges-pods || true
echo
code="$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: pods.chainges.life' -H 'X-Forwarded-Proto: https' http://127.0.0.1:3000/.account/ || true)"
echo "Server check: $code (200 means it is running)."
