#!/bin/sh
set -eu
umask 077
export PYTHONDONTWRITEBYTECODE=1
base="$HOME/.local/share/novel-editor-sync"
active="$HOME/.config/novel-editor-sync/service.env"
settings="$base/current/deploy/config.py"
domain=$(python3 "$settings" "$active" SYNC_DOMAIN)
store=$(python3 "$settings" "$active" ACME_STORE)
case "$store" in
  "") echo "This installation uses an externally managed TLS certificate." >&2; exit 1 ;;
  acme|"acme-domains/$domain") ;;
  *) echo "Invalid active certificate store." >&2; exit 1 ;;
esac
mkdir -p "$base/$store" "$base/acme-work" "$base/acme-logs"
action="$1"
shift
case "$action" in
  issue)
    policy=--keep-until-expiring
    if [ "${1:-}" = "--domain-changed" ]; then policy=--force-renewal; shift; fi
    set -- certonly "$policy" --agree-tos --register-unsafely-without-email --manual --preferred-challenges dns --manual-auth-hook "$base/current/deploy/dns-hook.py auth" --manual-cleanup-hook "$base/current/deploy/dns-hook.py cleanup" --cert-name novel-editor-sync -d "$domain" "$@"
    ;;
  renew) set -- renew --cert-name novel-editor-sync "$@" ;;
  *) exit 2 ;;
esac
exec certbot "$@" --non-interactive --config-dir "$base/$store" --work-dir "$base/acme-work" --logs-dir "$base/acme-logs"
