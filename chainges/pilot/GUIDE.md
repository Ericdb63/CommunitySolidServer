# chaînges pilot Pod server on Bilbo

A temporary home for the pilot testers' Pods, on Eric's computer Bilbo, until the permanent
hosting is decided (the ODI/Inrupt service or a hosted server). Same Solid server as everywhere
else, so moving later means copying the data folder and pointing `pods.chainges.life` elsewhere.

**Real family data goes in only after** Pepper's tester notice exists, the backups have been
restored once as a test (step 8), and Eric has agreed with Pepper in writing that he holds the
pilot data.

## What it looks like

```
tester's browser ──https──▶ Cloudflare ──tunnel──▶ cloudflared on Bilbo ──▶ Solid server :3000
                                                                       └──▶ /srv/chainges-pods (encrypted disk)
nightly: /srv/chainges-pods ──encrypted (restic)──▶ off-site storage (e.g. Backblaze B2)
```

- No ports open on the home router; the home IP address is not published.
- Public sign-up is off: only accounts Eric creates with `add-tester.sh` exist.
- Every Pod has a neutral random name (`p3f9a1c2b`), so addresses reveal nothing.
- Port 3000 is closed to the home network by the firewall.
- Note for the privacy notice: Cloudflare decrypts traffic as it passes through the tunnel.

## Keep in Bitwarden

| What | Why |
| --- | --- |
| Disk encryption passphrase | Needed to start Bilbo after every power cut or restart |
| Backup password (`RESTIC_PASSWORD`) | Without it the backups can never be opened |
| Backblaze key id and key | To restore on another machine |
| Bilbo's login password | For `sudo` |

## 1. Before wiping Bilbo

1. Copy off anything you want to keep.
2. On Samwise, remove Bilbo from Syncthing (Remove Device), so no personal files sync to the server.
3. In Bilbo's BIOS/UEFI setup (usually F2 or Del at power-on):
   - **Restore on AC power loss: Power On** (name varies: "AC Recovery", "After Power Loss").
   - Note whether there is a **TPM** (needed only for the optional automatic unlock in step 2).

## 2. Install Ubuntu Server 24.04 LTS

1. Download Ubuntu Server 24.04 LTS and write it to a USB stick (Startup Disk Creator on Samwise).
2. Install with these choices:
   - Storage: **Use an entire disk**, tick **Set up this disk as an LVM group** and
     **Encrypt the LVM group with LUKS**. Choose a long passphrase; save it in Bitwarden.
   - Your name: Eric; server name: `bilbo`; your usual username.
   - **Install OpenSSH server**: yes. No other snaps or extras.
3. After every restart Bilbo asks for the disk passphrase on its own screen. That is the price
   of an encrypted disk. Optional, later: automatic unlock with the TPM
   (`sudo apt install clevis clevis-tpm2 clevis-luks clevis-initramfs`, then
   `sudo clevis luks bind -d /dev/<encrypted partition> tpm2 '{"pcr_ids":"7"}'` and
   `sudo update-initramfs -u`). It still protects a stolen disk, but not a stolen whole computer.

## 3. Lock it down (from Samwise)

```bash
# On Samwise: make a key if you have none, and copy it to Bilbo
ls ~/.ssh/id_ed25519.pub || ssh-keygen -t ed25519
ssh-copy-id <you>@bilbo.local
ssh <you>@bilbo.local
```

Then on Bilbo:

```bash
# Key-only SSH
sudo sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sudo systemctl restart ssh

# Firewall: only SSH from the home network; nothing else comes in
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from 192.168.0.0/16 to any port 22 proto tcp
sudo ufw enable

# Automatic security updates, with a restart at 4:30 am if one is needed
sudo apt update && sudo apt -y upgrade
sudo apt install -y unattended-upgrades git restic
echo 'Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "04:30";' | sudo tee /etc/apt/apt.conf.d/52chainges

# Keep server logs for 30 days only (they contain tester email addresses)
sudo mkdir -p /etc/systemd/journald.conf.d
printf '[Journal]\nMaxRetentionSec=30day\n' | sudo tee /etc/systemd/journald.conf.d/retention.conf
sudo systemctl restart systemd-journald
```

If your home network uses 10.x addresses instead of 192.168.x, change the `ufw allow` line.

Without TPM unlock, an automatic restart for updates waits at the passphrase screen until you
type it. Either set up the TPM unlock, or remove the two `Automatic-Reboot` lines and restart
by hand when Bilbo says `*** System restart required ***` at login.

## 4. Install the Solid server

```bash
git clone --branch chainges https://github.com/Ericdb63/CommunitySolidServer.git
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

1. Make a Backblaze B2 account, a **private** bucket `chainges-pods-backup`, and an application
   key for that bucket only.
2. On Bilbo:

```bash
sudo cp chainges/pilot/restic.env.example /etc/chainges-pods/restic.env
sudo nano /etc/chainges-pods/restic.env          # fill in; make up a long password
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

## 8. Test a restore (before any real data)

```bash
set -a; sudo cat /etc/chainges-pods/restic.env > /tmp/r.env; source /tmp/r.env; rm /tmp/r.env; set +a
restic snapshots
restic restore latest --target /tmp/restore-test && ls /tmp/restore-test/srv/chainges-pods
rm -rf /tmp/restore-test
```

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
