#!/usr/bin/env bash
# Install the prebuilt Linux release as the current user's systemd service.
set -Eeuo pipefail
umask 077
here=$(cd -- "$(dirname -- "$0")" && pwd -P)
base="$HOME/.local/share/novel-editor-sync"
config="$HOME/.config/novel-editor-sync"
units="$HOME/.config/systemd/user"
env_file="$here/.env"
archive=
manage_firewall=1
die() { echo "$*" >&2; exit 1; }
while (($#)); do
  case "$1" in
    --env) env_file=${2:?Missing .env path}; shift 2 ;;
    --archive) archive=${2:?Missing archive path}; shift 2 ;;
    --skip-firewall) manage_firewall=0; shift ;;
    -h|--help) echo "Usage: bash deploy.sh [--env FILE] [--archive RELEASE.tar.gz] [--skip-firewall]"; exit 0 ;;
    *) die "Unknown argument: $1" ;;
  esac
done
if [[ $(id -u) == 0 && -n ${SUDO_USER:-} && $SUDO_USER != root ]]; then
  die "Run bash deploy.sh as the service owner. The installer requests root access when needed."
fi
if [[ ! -f $env_file && $env_file == "$here/.env" && -f $config/.env ]]; then env_file="$config/.env"; fi
[[ -f $env_file ]] || die "Copy .env.example to .env, set your domain and certificate settings, then run again."
as_root() {
  if [[ $(id -u) == 0 ]]; then "$@"; return; fi
  if command -v sudo >/dev/null && sudo -n true 2>/dev/null; then sudo -n -- "$@"; return; fi
  [[ -t 0 ]] || die "Administrator access is needed for $1. Run the installer from an interactive terminal."
  if command -v su >/dev/null; then
    local quoted
    printf -v quoted '%q ' "$@"
    echo "Administrator access is required for $1. Enter the root password at the su prompt." >&2
    if su -s /bin/bash -c "$quoted" root; then return; fi
  fi
  command -v sudo >/dev/null || die "This operation requires administrator access."
  echo "Using sudo. Enter the deployment account's password when prompted." >&2
  sudo -- "$@"
}
need() {
  if ! command -v "$1" >/dev/null; then
    command -v apt-get >/dev/null || die "Install $2 using the system package manager."
    as_root apt-get update
    as_root apt-get install -y "$2"
  fi
}
need python3 python3
need curl curl
need flock util-linux
command -v systemctl >/dev/null && command -v loginctl >/dev/null || die "A Linux system with systemd is required."
mkdir -p "$base/releases" "$base/data" "$base/backups" "$base/updates"/{web,windows,android} "$config" "$units"
exec 9>"$base/deploy.lock"
flock -n 9 || die "Another deployment is in progress."
tmp=$(mktemp -d "$base/releases/.install.XXXXXXXX")
rollback=0
reconfigured=0
old=$(readlink -f "$base/current" 2>/dev/null || true)
[[ -L "$base/current" ]] || old=
managed=(novel-editor-sync.service novel-editor-backup.timer novel-editor-cert.timer novel-editor-updates.path)
switch_release() {
  ln -s "$1" "$tmp/next"
  mv -Tf "$tmp/next" "$base/current"
}
wait_for_tasks() {
  local unit attempt state
  for unit in novel-editor-cert.service novel-editor-backup.service; do
    if [[ -f $units/$unit ]]; then
      for ((attempt=0; ; attempt++)); do
        state=$(systemctl --user show -p ActiveState --value "$unit") || return 1
        case "$state" in inactive|failed) break ;; esac
        if ((attempt >= 360)); then echo "Timed out waiting for $unit." >&2; return 1; fi
        sleep 1
      done
    fi
  done
}
finish() {
  local result=$? unit path
  trap - EXIT
  if ((rollback)); then
    set +e
    echo "Deployment failed. Restoring the previous service configuration." >&2
    if ((reconfigured)); then
      for unit in "${managed[@]}"; do systemctl --user disable --now "$unit" >/dev/null 2>&1; done
      wait_for_tasks
      if [[ -n $old ]]; then switch_release "$old"; else rm -f -- "$base/current"; fi
      for name in .env service.env; do
        if [[ -f $tmp/old/$name ]]; then install -m600 "$tmp/old/$name" "$config/$name"; else rm -f -- "$config/$name"; fi
      done
      for path in "${unit_files[@]}"; do
        unit=${path##*/}
        if [[ -f $tmp/units/$unit ]]; then install -m600 "$tmp/units/$unit" "$units/$unit"; else rm -f -- "$units/$unit"; fi
      done
      systemctl --user daemon-reload
    fi
    for unit in "${managed[@]}"; do
      if [[ -f $tmp/$unit.enabled ]]; then systemctl --user enable "$unit"; fi
      if [[ -f $tmp/$unit.active ]]; then systemctl --user start "$unit"; fi
    done
  fi
  rm -rf -- "$tmp"
  exit "$result"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
payload="$here"
if [[ -n $archive ]]; then
  [[ -r $archive && -r $archive.sha256 ]] || die "Supply the release archive and its matching .sha256 file."
  expected=$(awk 'NR==1 {print $1}' "$archive.sha256")
  [[ $expected =~ ^[[:xdigit:]]{64}$ && $(sha256sum < "$archive" | cut -d' ' -f1) == "$expected" ]] || die "Archive checksum mismatch."
  payload="$tmp/unpacked"
  mkdir "$payload"
  tar --no-same-owner -xzf "$archive" -C "$payload"
fi
[[ -f $payload/novel-editor-sync && -f $payload/SHA256SUMS ]] || die "Run the deploy.sh in the extracted release, or use --archive."
(cd "$payload" && sha256sum --quiet -c SHA256SUMS)
id=$(sha256sum < "$payload/SHA256SUMS" | cut -d' ' -f1)
release="$base/releases/$id"
if [[ ! -d $release ]]; then
  mkdir "$tmp/release"
  for item in novel-editor-sync web deploy deploy.sh .env.example SHA256SUMS; do cp -R -- "$payload/$item" "$tmp/release/"; done
  chmod 700 "$tmp/release/novel-editor-sync" "$tmp/release/deploy.sh" "$tmp/release/deploy/dns-hook.py"
  mv -- "$tmp/release" "$release"
fi
(cd "$release" && sha256sum --quiet -c SHA256SUMS)
settings="$release/deploy/config.py"
unit_files=("$release"/deploy/*.service "$release"/deploy/*.timer "$release"/deploy/*.path)
python3 "$settings" prepare "$env_file" "$config/.env" "$tmp/new.env"
domain=$(python3 "$settings" "$tmp/new.env" SYNC_DOMAIN)
port=$(python3 "$settings" "$tmp/new.env" SYNC_PORT)
cert=$(python3 "$settings" "$tmp/new.env" TLS_CERT_FILE)
key=$(python3 "$settings" "$tmp/new.env" TLS_KEY_FILE)
previous_domain=
legacy_domain=
legacy_cert="$base/acme/live/novel-editor-sync/fullchain.pem"
if [[ -f $legacy_cert ]]; then
  # Earlier releases used one shared certificate directory and requested exactly one DNS name.
  need openssl openssl
  legacy_domain=$(openssl x509 -in "$legacy_cert" -noout -ext subjectAltName | sed -nE 's/^[[:space:]]*DNS:([A-Za-z0-9.-]+)[[:space:]]*$/\1/p' | tr '[:upper:]' '[:lower:]')
fi
if [[ -f $config/service.env ]]; then
  previous_domain=$(python3 "$settings" "$config/service.env" SYNC_DOMAIN)
elif [[ -n $legacy_domain ]]; then
  previous_domain="$legacy_domain"
elif [[ -f $config/.env ]]; then
  previous_domain=$(python3 "$settings" "$config/.env" SYNC_DOMAIN)
fi
store=
if [[ -n $cert ]]; then
  [[ -r $cert && -r $key ]] || die "The service account must be able to read both TLS files."
else
  need certbot certbot
  store="acme-domains/$domain"
  if [[ $domain == "$legacy_domain" ]]; then store=acme; fi
fi
python3 "$settings" runtime "$tmp/new.env" "$store" "$tmp/service.env"
owner=$(id -un)
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
if [[ $(loginctl show-user "$owner" -p Linger --value 2>/dev/null || true) != yes ]]; then
  as_root loginctl enable-linger "$owner"
fi
if ! systemctl --user show-environment >/dev/null 2>&1; then as_root systemctl start "user@$(id -u).service"; fi
mkdir "$tmp/units" "$tmp/old"
for name in .env service.env; do
  if [[ -f $config/$name ]]; then cp -- "$config/$name" "$tmp/old/$name"; fi
done
for path in "${unit_files[@]}"; do
  unit=${path##*/}
  if [[ -f $units/$unit ]]; then cp -- "$units/$unit" "$tmp/units/$unit"; fi
done
for unit in "${managed[@]}"; do
  if systemctl --user is-active --quiet "$unit"; then touch "$tmp/$unit.active"; fi
  if systemctl --user is-enabled --quiet "$unit"; then touch "$tmp/$unit.enabled"; fi
done
rollback=1
for unit in novel-editor-cert.timer novel-editor-backup.timer novel-editor-updates.path; do
  if [[ -f $tmp/$unit.active ]]; then systemctl --user stop "$unit"; fi
done
# Let an in-progress DNS challenge clean up, and any scheduled backup finish, before switching.
wait_for_tasks
if [[ -f $units/novel-editor-sync.service || -f $tmp/novel-editor-sync.service.active ]]; then
  systemctl --user stop novel-editor-sync.service
fi
if [[ -f $base/data/workspace.sqlite ]]; then
  backup="$release/novel-editor-sync"
  if [[ -n $old && -x $old/novel-editor-sync ]]; then backup="$old/novel-editor-sync"; fi
  sh "$release/deploy/backup.sh" pre-deploy "$backup"
fi
reconfigured=1
install -m600 "$tmp/new.env" "$config/.env"
install -m600 "$tmp/service.env" "$config/service.env"
for path in "${unit_files[@]}"; do install -m600 "$path" "$units/"; done
switch_release "$release"
systemctl --user daemon-reload
if [[ -z $cert ]]; then
  issue_args=()
  if [[ -n $previous_domain && $domain != "$previous_domain" ]]; then issue_args+=(--domain-changed); fi
  sh "$release/deploy/certificate.sh" issue "${issue_args[@]}"
fi
systemctl --user enable novel-editor-sync.service
systemctl --user start novel-editor-sync.service
health="$tmp/health.json"
healthy=0
for ((attempt=0; attempt<12; attempt++)); do
  if curl -fsS --max-time 4 --noproxy '*' --resolve "$domain:$port:127.0.0.1" "https://$domain:$port/v1/health" -o "$health" 2>/dev/null &&
    python3 -c 'import json,sys;sys.exit(json.load(open(sys.argv[1])).get("protocol")!=1)' "$health"; then healthy=1; break; fi
  sleep 1
done
((healthy)) || die "Local HTTPS health check failed. Check the certificate, port and service journal."
systemctl --user start novel-editor-backup.service
if ((manage_firewall)) && command -v ufw >/dev/null; then
  firewall=$(as_root env LC_ALL=C ufw status)
  if [[ $firewall == *'Status: active'* ]]; then as_root ufw allow "$port/tcp"; fi
fi
systemctl --user enable --now novel-editor-backup.timer
if [[ -n $store ]]; then systemctl --user enable --now novel-editor-cert.timer; else systemctl --user disable --now novel-editor-cert.timer; fi
systemctl --user enable --now novel-editor-updates.path
rollback=0
# The running release has passed health checks. Keep rollback targets until this point.
"$release/novel-editor-sync" prune-updates -updates "$base/updates" -web "$release/web"
[[ ! -L $base/releases && $(readlink -f -- "$base/current") == "$release" ]] || die "Unexpected release directory."
for candidate in "$base"/releases/*; do
  [[ $candidate != "$release" && -d $candidate && ! -L $candidate ]] || continue
  name=${candidate##*/}
  [[ $name =~ ^[0-9a-f]{64}$ || $name =~ ^[0-9]+\.[0-9]+\.[0-9]+-build[0-9]+-[0-9a-f]{8}$ ]] || continue
  [[ -f $candidate/SHA256SUMS && -f $candidate/novel-editor-sync ]] || continue
  rm -rf -- "$candidate"
  echo "Removed superseded service release $name"
done
echo "HTTPS health check passed. Service and backup timer enabled."
echo 'Generate a one-time invitation with:'
echo '"$HOME/.local/share/novel-editor-sync/current/novel-editor-sync" invite -db "$HOME/.local/share/novel-editor-sync/data/workspace.sqlite"'
