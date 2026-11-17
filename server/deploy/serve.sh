#!/bin/sh
set -eu
base="$HOME/.local/share/novel-editor-sync"
live="$base/$ACME_STORE/live/novel-editor-sync"
exec "$base/current/novel-editor-sync" serve -listen ":$SYNC_PORT" -db "$base/data/workspace.sqlite" -web "$base/current/web" -updates "$base/updates" -cert "${TLS_CERT_FILE:-$live/fullchain.pem}" -key "${TLS_KEY_FILE:-$live/privkey.pem}"
