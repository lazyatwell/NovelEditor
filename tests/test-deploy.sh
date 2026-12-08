#!/usr/bin/env bash
# Exercise the actual installer with a private HOME and simulated system services.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd -P)
mkdir -p "$root/test-results/account-sync"
work=$(mktemp -d "$root/test-results/account-sync/deploy.XXXXXXXX")
export HOME="$work/home" FIXTURE_STATE="$work/state"
unset SUDO_USER
mkdir -p "$HOME" "$FIXTURE_STATE" "$work/bin" "$work/payload/web"
export PATH="$work/bin:$PATH"
if [[ -n ${FIXTURE_PYTHON:-} ]]; then
  # Native Windows Python otherwise prints GBK paths and CRLF to Git Bash.
  printf '%s\n' '#!/usr/bin/env bash' 'set -o pipefail' 'PYTHONIOENCODING=utf-8 "$FIXTURE_PYTHON" "$@" | sed "s/\r$//"' > "$work/bin/python3"
fi
for name in flock sleep; do printf '#!/bin/sh\nexit 0\n' > "$work/bin/$name"; done
printf '#!/bin/sh\necho yes\n' > "$work/bin/loginctl"
cat > "$work/bin/certbot" <<'SH'
#!/bin/sh
set -eu
action=$1; shift
domain= policy= store=
while test "$#" -gt 0; do
  case "$1" in
    --force-renewal|--keep-until-expiring) policy=$1;;
    --config-dir) store=$2; shift;;
    -d) domain=$2; shift;;
  esac
  shift
done
test -z "${CLOUDFLARE_API_TOKEN:-}" || exit 3
if test "$action" = certonly; then
  test ! -f "$FIXTURE_STATE/novel-editor-sync.service.active" || exit 4
  test ! -e "$FIXTURE_STATE/fail-issue" || exit 5
  printf '%s\n' "$domain" > "$store/fixture-domain"
else
  domain=$(cat "$store/fixture-domain")
fi
printf '%s %s %s %s\n' "$action" "$domain" "$store" "$policy" >> "$FIXTURE_STATE/certbot"
SH
cat > "$work/bin/curl" <<'SH'
#!/bin/sh
test ! -f "$FIXTURE_STATE/fail-health" || exit 22
for out do :; done
printf '{"protocol":1}' > "$out"
SH
cat > "$work/bin/systemctl" <<'SH'
#!/bin/sh
set -eu
test "$1" = --user
shift
action=$1; shift
now=
case "${1:-}" in --now|--quiet) now=$1; shift;; esac
unit=${1:-none}
case "$action" in
  show-environment|daemon-reload) ;;
  show) echo inactive;;
  is-enabled) test -e "$FIXTURE_STATE/$unit.enabled";;
  is-active) test -e "$FIXTURE_STATE/$unit.active";;
  stop) rm -f "$FIXTURE_STATE/$unit.active"; echo "stop $unit" >> "$FIXTURE_STATE/order";;
  start) case "$unit" in novel-editor-cert.service|novel-editor-backup.service) ;; *) touch "$FIXTURE_STATE/$unit.active";; esac
         echo "start $unit" >> "$FIXTURE_STATE/order";;
  enable) touch "$FIXTURE_STATE/$unit.enabled"; if test "$now" = --now; then touch "$FIXTURE_STATE/$unit.active"; fi;;
  disable) rm -f "$FIXTURE_STATE/$unit.enabled"; if test "$now" = --now; then rm -f "$FIXTURE_STATE/$unit.active"; fi;;
  *) exit 2;;
esac
SH
chmod +x "$work/bin/"*
stage="$work/payload"
cp "$root/deploy.sh" "$root/.env.example" "$stage/"
cp -R "$root/server/deploy" "$stage/deploy"
cat > "$stage/novel-editor-sync" <<'SH'
#!/bin/sh
set -eu
if test "$1" = prune-updates; then
  test -f "$FIXTURE_STATE/novel-editor-updates.path.active"
  echo prune >> "$FIXTURE_STATE/order"
  exit 0
fi
test "$1" = backup && test "$2" = -db && test "$4" = -out
test ! -e "$FIXTURE_STATE/novel-editor-sync.service.active" || exit 3
echo backup >> "$FIXTURE_STATE/order"
cp "$3" "$5"
SH
hashes() { (cd "$stage"; find . -type f ! -name SHA256SUMS ! -name .env -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS); }
cfg="$work/settings"
cp "$stage/.env.example" "$cfg"
base="$HOME/.local/share/novel-editor-sync"
config="$HOME/.config/novel-editor-sync"
installed="$config/.env"
active="$config/service.env"
run() { bash "$stage/deploy.sh" --skip-firewall --env "$cfg" "$@"; }
renew() { sh "$base/current/deploy/certificate.sh" renew --dry-run; }
set_field() { sed -i "s|^$1=.*|$1=$2|" "$cfg"; }
must_fail() { if "$@"; then echo 'Expected failure' >&2; exit 1; fi; }
hashes
must_fail run
test ! -e "$base/current"
set_field CLOUDFLARE_API_TOKEN fixture-token
run
first=$(readlink -f "$base/current")
for target in web windows android; do test -d "$base/updates/$target"; done
mkdir "$base/updates/android/17-261208_1656"
printf 'uploaded APK fixture' > "$base/updates/android/17-261208_1656/NovelEditor.apk"
test -e "$FIXTURE_STATE/novel-editor-cert.timer.enabled"
test -e "$FIXTURE_STATE/novel-editor-sync.service.active"
test -e "$FIXTURE_STATE/novel-editor-backup.timer.enabled"
test -e "$FIXTURE_STATE/novel-editor-updates.path.enabled"
test ! -e "$base/current/.env"
grep -q '^CLOUDFLARE_API_TOKEN="fixture-token"$' "$installed"
if grep -Eq 'CLOUDFLARE|fixture-token|DEPLOY_SSH_TARGET' "$active"; then exit 1; fi
printf 'fixture data' > "$base/data/workspace.sqlite"
: > "$FIXTURE_STATE/order"
run
test "$(readlink -f "$base/current")" = "$first"
grep -q 'uploaded APK fixture' "$base/updates/android/17-261208_1656/NovelEditor.apk"
grep -q 'sync.example.com .* --keep-until-expiring$' "$FIXTURE_STATE/certbot"
order=$(grep -E '^(stop novel-editor-sync.service|backup|start novel-editor-sync.service)$' "$FIXTURE_STATE/order")
test "$order" = "$(printf '%s\n' 'stop novel-editor-sync.service' backup 'start novel-editor-sync.service')"
cmp "$base/data/workspace.sqlite" "$(find "$base/backups" -type f | head -1)"
test -n "$(find "$base/backups" -name 'pre-deploy-????????_????.sqlite' -print -quit)"

set_field SYNC_DOMAIN next.example.com
run
test "$(tail -1 "$FIXTURE_STATE/certbot")" = "certonly next.example.com $base/acme-domains/next.example.com --force-renewal"
renew
test "$(tail -1 "$FIXTURE_STATE/certbot")" = "renew next.example.com $base/acme-domains/next.example.com "
# A failed switch must leave the previously active domain's service AND renewal working.
cp "$installed" "$work/previous.env"
cp "$active" "$work/previous-service.env"
set_field SYNC_DOMAIN sync.example.com
touch "$FIXTURE_STATE/fail-issue"
must_fail run
rm "$FIXTURE_STATE/fail-issue"
cmp "$installed" "$work/previous.env"
cmp "$active" "$work/previous-service.env"
renew
test "$(tail -1 "$FIXTURE_STATE/certbot")" = "renew next.example.com $base/acme-domains/next.example.com "
run
test "$(tail -1 "$FIXTURE_STATE/certbot")" = "certonly sync.example.com $base/acme-domains/sync.example.com --force-renewal"
printf 'change' > "$stage/web/index.html"
hashes
touch "$work/cert.pem" "$work/key.pem"
set_field TLS_CERT_FILE "$work/cert.pem"
must_fail run
set_field TLS_KEY_FILE "$work/key.pem"
set_field CLOUDFLARE_API_TOKEN ''
cp "$installed" "$work/previous.env"
touch "$FIXTURE_STATE/fail-health"
: > "$FIXTURE_STATE/order"
must_fail run
test "$(readlink -f "$base/current")" = "$first"
test -x "$first/novel-editor-sync"
if grep -qx prune "$FIXTURE_STATE/order"; then exit 1; fi
cmp "$installed" "$work/previous.env"
test -e "$FIXTURE_STATE/novel-editor-cert.timer.enabled"
test -e "$FIXTURE_STATE/novel-editor-sync.service.active"
rm "$FIXTURE_STATE/fail-health"
archive="$work/fixture.tar.gz"
(cd "$stage"; tar -czf "$archive" .)
sha256sum "$archive" > "$archive.sha256"
run --archive "$archive"
test "$(readlink -f "$base/current")" != "$first"
test ! -e "$first"
grep -qx prune "$FIXTURE_STATE/order"
test ! -e "$FIXTURE_STATE/novel-editor-cert.timer.enabled"
test -e "$FIXTURE_STATE/novel-editor-backup.timer.active"
must_fail renew
test "$(cat "$base/data/workspace.sqlite")" = 'fixture data'
printf 'bad hash' > "$archive.sha256"
must_fail run --archive "$archive"

# Recreate the previous release's owner-only credential and actual single-domain certificate layout.
export HOME="$work/legacy-home" FIXTURE_STATE="$work/legacy-state"
base="$HOME/.local/share/novel-editor-sync"
config="$HOME/.config/novel-editor-sync"
mkdir -p "$config" "$FIXTURE_STATE" "$base/acme/live/novel-editor-sync"
cp "$stage/.env.example" "$cfg"
cp "$cfg" "$config/.env"
printf 'legacy-token' > "$config/cloudflare-token"
MSYS2_ARG_CONV_EXCL=/CN= openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=sync.example.com' -addext 'subjectAltName=DNS:sync.example.com' -keyout "$work/fixture-key" -out "$base/acme/live/novel-editor-sync/fullchain.pem" 2>"$work/fixture-openssl.log"
run
grep -q '^CLOUDFLARE_API_TOKEN="legacy-token"$' "$config/.env"
test "$(tail -1 "$FIXTURE_STATE/certbot")" = "certonly sync.example.com $base/acme --keep-until-expiring"
set_field SYNC_DOMAIN next.example.org
set_field DNS_ZONE example.org
must_fail run
set_field CLOUDFLARE_API_TOKEN new-zone-token
run
renew
test "$(tail -1 "$FIXTURE_STATE/certbot")" = "renew next.example.org $base/acme-domains/next.example.org "
echo 'Passed token and legacy migration, stop-before-backup, domain switching, current-domain-only renewal, external TLS, checksum and rollback.'

# Exercise the timer and pre-deploy entry points against one mixed-age backup directory.
export HOME="$work/retention-home" FIXTURE_STATE="$work/retention-state" TZ=UTC0
base="$HOME/.local/share/novel-editor-sync"
backups="$base/backups"
mkdir -p "$base/data" "$backups" "$FIXTURE_STATE"
ln -s "$stage" "$base/current"
cat > "$work/bin/date" <<'SH'
#!/bin/sh
exec /usr/bin/date -d '2026-12-07 16:05:00 UTC' "$@"
SH
chmod +x "$work/bin/date"
backup() { sh "$base/current/deploy/backup.sh" "$@"; }
count() { find "$backups" -maxdepth 1 -type f -name '*.sqlite' | wc -l; }
seed() {
  python3 - "$backups" "$1" "$2" <<'PY'
from datetime import datetime, timezone
from pathlib import Path
import os, sys
for i in reversed(range(int(sys.argv[2]), int(sys.argv[3]))):
    timestamp = 1600000000 + i
    stamp = datetime.fromtimestamp(timestamp, timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    name = f"pre-deploy-{stamp}-42.sqlite" if i % 2 else f"novel-editor-{stamp}.sqlite"
    file = Path(sys.argv[1]) / name
    file.write_text(str(i))
    os.utime(file, (timestamp, timestamp))
PY
}
printf 'unrelated' > "$backups/notes.txt"
touch "$backups/unfinished.sqlite.partial"
mkdir "$backups/directory.sqlite"
has_link=$(python3 - "$backups" <<'PY'
import sys
from pathlib import Path
directory = Path(sys.argv[1])
try:
    (directory / "link.sqlite").symlink_to(directory / "notes.txt")
except OSError as error:
    if getattr(error, "winerror", None) != 1314:
        raise
    print("no")  # Windows without native symlink privileges.
else:
    print("yes")
PY
)
seed 0 99
printf 'first' > "$base/data/workspace.sqlite"
backup
test "$(count)" -eq 100
test "$(cat "$backups/novel-editor-20261208_0005.sqlite")" = first
cat > "$work/bin/failing-backup" <<'SH'
#!/bin/sh
echo incomplete > "$5"
exit 1
SH
chmod +x "$work/bin/failing-backup"
must_fail backup pre-deploy "$work/bin/failing-backup"
test "$(count)" -eq 100
test ! -e "$backups/.novel-editor-backup.partial"
printf 'second' > "$base/data/workspace.sqlite"
backup
test "$(count)" -eq 51
test "$(cat "$backups/novel-editor-20261208_0005.sqlite")" = first
test "$(cat "$backups/novel-editor-20261208_0005-2.sqlite")" = second
python3 - "$backups" <<'PY'
from pathlib import Path
import sys
remaining = {int(f.read_text()) for f in Path(sys.argv[1]).glob("*T*Z*.sqlite")}
assert remaining == set(range(50, 99))
PY
seed 100 200
backup pre-deploy "$stage/novel-editor-sync"
test "$(count)" -eq 52
test "$(cat "$backups/pre-deploy-20261208_0005.sqlite")" = second
if test "$has_link" = yes; then test -L "$backups/link.sqlite"; fi
test -d "$backups/directory.sqlite"
test -f "$backups/unfinished.sqlite.partial"
test -f "$backups/notes.txt"
echo 'Passed UTC+8 midnight naming, same-minute collisions, failed backups, mixed legacy retention at 100/101 and repeated batches of 50.'
