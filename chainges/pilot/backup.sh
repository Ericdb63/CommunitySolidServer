#!/usr/bin/env bash
# Nightly encrypted backup of the Pods to off-site storage (restic), run by chainges-backup.timer.
# Settings (repository address, keys, password) are in /etc/chainges-pods/restic.env (root only).
# Everything is encrypted on Bilbo before it leaves; the storage company sees only scrambled data.
set -euo pipefail
set -a; source /etc/chainges-pods/restic.env; set +a

restic snapshots >/dev/null 2>&1 || restic init
restic backup --tag nightly /srv/chainges-pods /etc/chainges-pods
# Keep 14 daily, 8 weekly and 6 monthly copies.
restic forget --prune --keep-daily 14 --keep-weekly 8 --keep-monthly 6
# Read back a sample of the stored data to catch silent damage.
restic check --read-data-subset=5%
