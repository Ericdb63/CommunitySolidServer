# chaînges pilot Pod server on Bilbo

A temporary home for the pilot testers' Pods, on Eric's computer Bilbo, until the permanent
hosting is decided (the ODI/Inrupt service or a hosted server). Same Solid server as everywhere
else, so moving later means copying the data folder and pointing `pods.chainges.life` elsewhere.

**Real family data goes in only after** Pepper's tester notice exists, the backups have been
restored once as a test (step 8), and Eric has agreed with Pepper in writing that he holds the
pilot data.

## What it looks like

```text
tester's browser ──https──▶ Cloudflare ──tunnel──▶ cloudflared on Bilbo ──▶ Solid server :3000
                                                                       └──▶ /srv/chainges-pods (encrypted disk)
nightly: /srv/chainges-pods ──encrypted (restic)──▶ off-site storage (e.g. Backblaze B2)
```

- No ports open on the home router; the home IP address is not published.
- Public sign-up is off: only accounts Eric creates with `add-tester.sh` exist.
- Every Pod has a neutral random name (`p3f9a1c2b`, or `f` and 12 letters and digits for families), so addresses reveal nothing. The server enforces it: one Pod per account, named only that way, at most 2 GB each (code review 15 Dec 2026).
- Port 3000 is closed to the home network by the firewall.
- Note for the privacy notice: Cloudflare decrypts traffic as it passes through the tunnel.

## Keep in Bitwarden

| What | Why |
| --- | --- |
| Disk encryption passphrase | Needed to start Bilbo after every power cut or restart (in Bitwarden and 1Password) |
| Backup password (`RESTIC_PASSWORD`) | Without it the backups can never be opened |
| Backblaze key id and key | To restore on another machine |
| Bilbo's login password | For `sudo` |

## 1. Before wiping Bilbo

1. Copy off anything you want to keep.
2. On Samwise, remove Bilbo from Syncthing (Remote Devices → Bilbo → Edit → Remove).
3. In Bilbo's BIOS (ASUS: tap Del at power-on, then F7 for Advanced Mode):
   - **Advanced → APM → Restore AC Power Loss: Power On**
   - **Advanced → APM → ErP Ready: Disabled** (otherwise the line above may not work)
   - F10 to save.

Bilbo (done 1 December 2026): ASUS M52BC, AMD FX-8310, 32 GB, GTX 1080, two 500 GB SSDs.
The server is on the **Samsung 860 EVO**; the old 850 EVO was erased and is empty.
No TPM, so the disk passphrase is typed at Bilbo's screen after every restart.

## 2. Install Ubuntu Server 24.04 LTS

1. On Samwise: `cd ~/Downloads && wget -c https://releases.ubuntu.com/24.04/ubuntu-24.04.5-live-server-amd64.iso`,
   check it with `wget -q https://releases.ubuntu.com/24.04/SHA256SUMS && sha256sum -c --ignore-missing SHA256SUMS`,
   then write it to a USB stick with **Disks → ⋮ → Restore Disk Image** (close Files first, or it says "busy").
2. Boot Bilbo from the stick (F8, pick the `UEFI:` entry) and install with these choices:
   - Ubuntu Server (not minimized); no third-party drivers.
   - Storage: **Use an entire disk**, pick the **860 EVO** (check the model name), tick **LVM** and
     **Encrypt the LVM group with LUKS**, a passphrase of plain words and dashes (the early boot
     keyboard is US). No recovery key. Passphrase saved in Bitwarden and 1Password.
   - Name `bilbo`, username `eric`. Skip Ubuntu Pro. **Install OpenSSH server**, keep password login
     for now. No snaps.
3. After **Reboot Now**, remove the stick only when asked. Type the disk passphrase, log in as `eric`.
4. Do not run `do-release-upgrade`: we stay on 24.04 (supported to 2029).

Address on the home network: **192.168.1.50** (reserve it in the router so it never changes).

## 3. Lock it down (from Samwise)

```bash
# On Samwise: make a key if there is none, copy it to Bilbo, test
ls ~/.ssh/id_ed25519.pub || ssh-keygen -t ed25519
ssh-copy-id eric@192.168.1.50
ssh eric@192.168.1.50
```

The first connection shows Bilbo's ED25519 fingerprint; check it against the one Bilbo printed on
its own screen at first start before answering `yes`.

Then on Bilbo (keep that window open until the tests pass):

```bash
# Key-only SSH. A separate file, because the installer's 50-cloud-init.conf allows passwords;
# 00-… is read first and wins.
echo 'PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no' | sudo tee /etc/ssh/sshd_config.d/00-chainges.conf
sudo systemctl restart ssh

# Firewall: only SSH from the home network comes in (also covers Bilbo's public IPv6 address)
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from 192.168.1.0/24 to any port 22 proto tcp
sudo ufw --force enable
sudo ufw status verbose
```

Test from a new Samwise terminal: `ssh eric@192.168.1.50 'echo key login works'` must work, and
`ssh -o PubkeyAuthentication=no eric@192.168.1.50` must say `Permission denied (publickey)`.

Updates and logs (paste line by line if a long paste gets swallowed):

```bash
sudo apt update
sudo NEEDRESTART_MODE=a apt -y upgrade
sudo apt install -y unattended-upgrades git restic
sudo mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nMaxRetentionSec=30day\n' | sudo tee /etc/systemd/journald.conf.d/retention.conf
sudo systemctl restart systemd-journald
```

Security updates install daily by themselves. **No automatic restarts**: after one, Bilbo would wait
at the passphrase screen. When a login shows `*** System restart required ***`, restart by hand
(`sudo reboot`) and type the passphrase.

### Easy access from Samwise (done 1 Dec 2026)

- `~/.ssh/config` on Samwise has `Host bilbo` (192.168.1.50, user eric), so `ssh bilbo` works.
- A "Bilbo" menu entry (`~/.local/share/applications/bilbo.desktop`) opens
  `ssh -t bilbo "tmux new -A -s main"`: the session survives a closed window or dropped connection.
  Leave it with Ctrl+B then D.
- **Cockpit** web dashboard at <https://192.168.1.50:9090> (home network only; certificate warning is
  expected). Installed with `sudo apt install -y --no-install-recommends cockpit cockpit-storaged
  cockpit-packagekit` (without the network module, which would add NetworkManager) and
  `sudo ufw allow from 192.168.1.0/24 to any port 9090 proto tcp`. Use "Software updates" there to
  keep Bilbo current; library updates usually need no restart.
- The router (Linksys, 192.168.1.3) reserves 192.168.1.50 for Bilbo's MAC 54:a0:50:88:30:ea.

### Remote unlock after a restart (done 1 Dec 2026)

A tiny SSH server (dropbear) runs only during startup, on port 2222, and can do one thing: ask for
the disk passphrase. Only Samwise's key is accepted.

```bash
sudo apt install -y dropbear-initramfs
sudo cp ~/.ssh/authorized_keys /etc/dropbear/initramfs/authorized_keys
sudo chmod 600 /etc/dropbear/initramfs/authorized_keys
echo 'DROPBEAR_OPTIONS="-I 300 -j -k -s -p 2222 -c cryptroot-unlock"' | sudo tee /etc/dropbear/initramfs/dropbear.conf
echo 'IP=dhcp' | sudo tee /etc/initramfs-tools/conf.d/unlock-ip
sudo update-initramfs -u
sudo lsinitramfs /boot/initrd.img-$(uname -r) | grep -E "authorized_keys|sbin/dropbear"   # both listed
```

After a restart, from Samwise: `ssh -p 2222 root@192.168.1.50` (or the "Unlock Bilbo" menu entry),
type the passphrase. Bilbo's keyboard still works too. If Samwise's key ever changes, copy the new
one into `/etc/dropbear/initramfs/authorized_keys` and run `sudo update-initramfs -u`.

## 4. Install the Solid server

```bash
git clone --branch pilot-server https://github.com/Ericdb63/CommunitySolidServer.git
cd CommunitySolidServer
bash chainges/pilot/install.sh
curl -s -o /dev/null -w '%{http_code}\n' -H 'Host: pods.chainges.life' -H 'X-Forwarded-Proto: https' http://127.0.0.1:3000/   # expect 200
```

## 5. Connect pods.chainges.life (Cloudflare Tunnel)

```bash
# Install cloudflared (Cloudflare's package)
sudo mkdir -p --mode=0755 /usr/share/keyrings
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' | sudo tee /etc/apt/sources.list.d/cloudflared.list
sudo apt update && sudo apt install -y cloudflared

cloudflared tunnel login                 # prints a link: open it on Samwise, choose chainges.life
cloudflared tunnel create chainges-pods  # note the tunnel ID it prints
cloudflared tunnel route dns chainges-pods pods.chainges.life

sudo mkdir -p /etc/cloudflared
sudo cp ~/.cloudflared/*.json /etc/cloudflared/
sudo cp chainges/pilot/cloudflared-config.yml.example /etc/cloudflared/config.yml
sudo nano /etc/cloudflared/config.yml    # put the tunnel ID in the credentials-file line
sudo cloudflared service install
```

Check from Samwise: `curl -sI https://pods.chainges.life/ | head -1`.

When chainges.life moves to the project's own Cloudflare account, the tunnel is created again
there (same commands).

## 6. Nightly backups

1. Backblaze B2 account (<chainges-admin@proton.me>, US East), **private** bucket `chainges-pods-backup`
   (endpoint `s3.us-east-005.backblazeb2.com`). Done 2 Dec 2026; first backup and restore test passed.
   Since 16 Dec 2026 (code review 15 Dec): backups can't be deleted from Bilbo.
   - Bucket **Lifecycle Settings: Keep prior versions for this number of days: 30**.
   - Bilbo's key `bilbo-backup-no-delete`: this bucket only, capabilities `listBuckets,listFiles,
     readFiles,writeFiles`, **without `deleteFiles`**. The website can't make such a key; the `b2`
     command can (`pipx install b2`; `b2 account authorize` with the master key from Bitwarden;
     `b2 key create --bucket chainges-pods-backup bilbo-backup-no-delete listBuckets,listFiles,readFiles,writeFiles`;
     then `b2 account clear`, also as root). It prints the key's ID (starts `005`) and key (starts `K005`).
     The master key's ID is the 12-character account ID: never put that in restic.env.
   - restic uses the **S3** connection (restic 0.16's own `b2:` connection is refused for restricted keys).
     When restic removes old backups it can then only *hide* them; Backblaze deletes hidden files after
     30 days. Someone who takes over Bilbo can hide backups but not destroy them: for 30 days they can be
     brought back with the master key.
   - Checked 16 Dec: a permanent delete with Bilbo's key was refused ("unauthorized"); a full backup with
     forget/prune and check passed; a restore matched the live Pods (579 files).
   - The old key `bilbo-restic` (Read and Write, could delete) is deleted.
   - Deleted family data therefore leaves the backups at most about 6 months (the oldest monthly
     snapshot) plus 30 days after it was deleted. The account-deletion spec must say so.
2. On Bilbo:

```bash
sudo install -m 600 /dev/null /etc/chainges-pods/restic.env   # empty, root-only
sudo nano /etc/chainges-pods/restic.env          # 4 lines as in restic.env.example; RESTIC_PASSWORD 32 letters/digits
# Check lengths without showing secrets (B2 keyID 25, applicationKey 31):
sudo awk -F= '{print $1, length(substr($0, index($0,"=")+1))}' /etc/chainges-pods/restic.env
sudo chmod 600 /etc/chainges-pods/restic.env
sudo cp chainges/pilot/chainges-backup.service chainges/pilot/chainges-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now chainges-backup.timer
sudo systemctl start chainges-backup.service      # first backup now
journalctl -u chainges-backup -n 20 --no-pager
```

## 7. Add a tester

```bash
sudo bash /opt/chainges-pods/chainges/pilot/add-tester.sh tester@example.com
```

It prints a one-time password and the Pod address. Give the password privately (a phone call or
a text, not in the same email as the instructions). The tester changes it at
`https://pods.chainges.life/.account/`. Password-reset emails do not work yet (the server has no
email sender), so a forgotten password means Eric removes and re-adds the account.

## 8. Test a restore (before any real data, and after any change to the backup)

Restore into root's own folder, never /tmp: the restored files include the backup settings.

```bash
sudo bash -c 'set -a; . /etc/chainges-pods/restic.env; set +a; restic snapshots'
sudo bash -c 'set -a; . /etc/chainges-pods/restic.env; set +a; restic restore latest --target /root/restore-test --include /srv/chainges-pods'
sudo diff -rq /srv/chainges-pods /root/restore-test/srv/chainges-pods && echo "Restore matches"
sudo rm -rf /root/restore-test
```

`diff` may list files changed since the last backup ran (the server keeps writing); anything else
means the restore is not complete.

## Everyday checks

| Check | Command |
| --- | --- |
| Server running | `systemctl status chainges-pods` |
| Recent server messages | `journalctl -u chainges-pods -n 50` |
| Tunnel running | `systemctl status cloudflared` |
| Last backups | `journalctl -u chainges-backup -n 20` |
| Disk space | `df -h /srv` |

After a power cut: type the disk passphrase at Bilbo's screen (unless TPM unlock is set up);
everything else starts by itself.

## Moving to the permanent home

1. Stop the server: `sudo systemctl stop chainges-pods`.
2. Copy `/srv/chainges-pods` and `/etc/chainges-pods` to the new server (or restore the latest
   backup there).
3. Start the same server there with the same `-b https://pods.chainges.life/`.
4. Point `pods.chainges.life` at the new server. Testers' addresses and WebIDs stay the same.
5. Wipe Bilbo's disk.

## Family invitation codes (added 11 Dec 2026)

Sign-up on Bilbo needs a family invitation code. Strangers cannot make accounts. Only hashes of
the codes are stored, in `/var/lib/chainges-invites/invites.json`.

Update Bilbo to this version once:

```bash
cd ~/CommunitySolidServer
git pull
bash chainges/pilot/update.sh
```

Make a code for a family (4 accounts, valid 30 days, unless you say otherwise):

```bash
sudo bash ~/CommunitySolidServer/chainges/pilot/add-invite.sh "Family 3"
sudo bash ~/CommunitySolidServer/chainges/pilot/add-invite.sh "Family 3" 5 14
sudo bash ~/CommunitySolidServer/chainges/pilot/add-invite.sh --list
```

The code is shown once. Give it to the family yourself (phone, or on paper at the session).
A family's sign-up uses 2 or 3 accounts: caregiver, parent, backup person.
