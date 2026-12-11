#!/usr/bin/env bash
# Makes a family invitation code for the chaînges pilot server.
#   sudo bash chainges/pilot/add-invite.sh "Family 3"            (4 accounts, valid 30 days)
#   sudo bash chainges/pilot/add-invite.sh "Family 3" 5 14        (5 accounts, valid 14 days)
#   sudo bash chainges/pilot/add-invite.sh --list                 (what codes exist, how many left)
#
# The code is printed once. Only a hash of it is stored, so it cannot be read back from the server:
# give it to the family yourself (by phone, or on paper at the information session).
# One family's sign-up uses 2 or 3 accounts (caregiver, parent, backup person).
set -euo pipefail

FILE=/var/lib/chainges-invites/invites.json
sudo mkdir -p "$(dirname "$FILE")"
sudo chown solid:solid "$(dirname "$FILE")"
sudo chmod 750 "$(dirname "$FILE")"
[[ -f "$FILE" ]] || echo "[]" | sudo -u solid tee "$FILE" >/dev/null

if [[ "${1:-}" == "--list" ]]; then
  sudo python3 - "$FILE" <<'PY'
import json, sys, datetime
for i in json.load(open(sys.argv[1])):
    left = i["accountsLeft"]
    ended = datetime.datetime.fromisoformat(i["expires"].replace("Z", "+00:00")) < datetime.datetime.now(datetime.timezone.utc)
    print(f'{i["label"]:<24} accounts left: {left:<3} valid until: {i["expires"][:10]}{"  (expired)" if ended else ""}')
PY
  exit 0
fi

LABEL="${1:?Usage: add-invite.sh \"Family 3\" [accounts] [days]}"
ACCOUNTS="${2:-4}"
DAYS="${3:-30}"

CODE="$(sudo -u solid python3 - "$FILE" "$LABEL" "$ACCOUNTS" "$DAYS" <<'PY'
import json, sys, secrets, hashlib, datetime, os
path, label, accounts, days = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
# Crockford base32 (no I, L, O, U), three groups of four: easy to read aloud and type.
alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
raw = "".join(secrets.choice(alphabet) for _ in range(12))
code = f"{raw[0:4]}-{raw[4:8]}-{raw[8:12]}"
def normalize(c):
    return c.upper().replace(" ", "").replace("-", "").replace("O", "0").replace("I", "1").replace("L", "1")
data = json.load(open(path))
data.append({
    "hash": hashlib.sha256(normalize(code).encode()).hexdigest(),
    "label": label,
    "accountsLeft": accounts,
    "expires": (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ"),
})
tmp = path + ".tmp"
with open(tmp, "w") as f:
    json.dump(data, f, indent=2)
os.chmod(tmp, 0o640)
os.replace(tmp, path)
print(code)
PY
)"

echo
echo "Invitation for:   $LABEL"
echo "Code:             $CODE"
echo "Accounts:         $ACCOUNTS (a family's sign-up uses 2 or 3)"
echo "Valid for:        $DAYS days"
echo
echo "The code is shown only now. Give it to the family yourself."
