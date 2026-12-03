#!/usr/bin/env bash
# Creates an account and a Pod for one tester.
#   sudo bash chainges/pilot/add-tester.sh tester@example.com
#
# The Pod gets a random, neutral name (it appears in addresses, so no names: law A7).
# A one-time password is printed once. Give it to the tester privately (not by email
# together with their address) and ask them to change it at
# https://pods.chainges.life/.account/ the first time they sign in.
set -euo pipefail

EMAIL="${1:?Usage: add-tester.sh tester@example.com}"
SEED=/etc/chainges-pods/testers.json
POD="p$(openssl rand -hex 4)"
PASS="$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-20)"

if grep -qi "\"$EMAIL\"" "$SEED"; then
  echo "$EMAIL already has an account." >&2
  exit 1
fi

python3 - "$SEED" "$EMAIL" "$PASS" "$POD" <<'EOF'
import json, sys
path, email, password, pod = sys.argv[1:]
data = json.load(open(path))
data.append({"email": email, "password": password, "pods": [{"name": pod}]})
json.dump(data, open(path, "w"), indent=2)
EOF

# Accounts are created from the seed file when the server starts.
systemctl restart chainges-pods

# Wait until the new account can sign in (proves it was created).
ok=""
for _ in $(seq 1 30); do
  sleep 2
  code="$(curl -s -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' \
    -H 'Host: pods.chainges.life' -H 'X-Forwarded-Proto: https' \
    -d "$(python3 -c 'import json,sys; print(json.dumps({"email":sys.argv[1],"password":sys.argv[2]}))' "$EMAIL" "$PASS")" \
    http://127.0.0.1:3000/.account/login/password/ || true)"
  if [[ "$code" == "200" ]]; then ok=1; break; fi
done

# The password only needs to exist until the account is made: remove it from the file.
# If the account was not made, remove the whole entry so it is never made later.
python3 - "$SEED" "$EMAIL" "$ok" <<'EOF2'
import json, sys
path, email, ok = sys.argv[1:]
data = json.load(open(path))
if ok:
    for entry in data:
        if entry["email"].lower() == email.lower():
            entry["password"] = "(created; password removed)"
else:
    data = [e for e in data if e["email"].lower() != email.lower()]
json.dump(data, open(path, "w"), indent=2)
EOF2

if [[ -z "$ok" ]]; then
  echo "The account was not created. See: journalctl -u chainges-pods -n 50" >&2
  exit 1
fi

echo
echo "Tester:            $EMAIL"
echo "One-time password: $PASS"
echo "Pod:               https://pods.chainges.life/$POD/"
echo "WebID:             https://pods.chainges.life/$POD/profile/card#me"
echo
echo "They sign in to chaînges with the provider address  pods.chainges.life"
