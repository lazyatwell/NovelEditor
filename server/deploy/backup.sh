#!/bin/sh
set -eu
umask 077
base="$HOME/.local/share/novel-editor-sync"
directory="$base/backups"
prefix=${1:-novel-editor}
binary=${2:-"$base/current/novel-editor-sync"}
case "$prefix" in novel-editor|pre-deploy) ;; *) echo "Unknown backup type" >&2; exit 2 ;; esac
mkdir -p "$directory"
exec 8>"$base/backup.lock"
flock -x 8

# The lock covers naming, publishing and retention for both backup entry points.
stem="$directory/$prefix-$(TZ=UTC-8 date +%Y%m%d_%H%M)"
out="$stem.sqlite"
sequence=1
while [ -e "$out" ] || [ -L "$out" ]; do
    sequence=$((sequence + 1))
    out="$stem-$sequence.sqlite"
done
partial="$directory/.novel-editor-backup.partial"
trap 'rm -f -- "$partial"' EXIT
rm -f -- "$partial"
"$binary" backup -db "$base/data/workspace.sqlite" -out "$partial"
mv -T -- "$partial" "$out"

# Use completion times so old UTC filenames and both prefixes share one timeline.
python3 - "$out" <<'PY'
import os
import sys
from pathlib import Path

latest = Path(sys.argv[1])
with os.scandir(latest.parent) as entries:
    older = sorted(
        (entry.stat(follow_symlinks=False).st_mtime_ns, entry.name)
        for entry in entries
        if entry.name != latest.name and entry.name.endswith(".sqlite") and entry.is_file(follow_symlinks=False)
    )
while len(older) + 1 > 100:
    for _, name in older[:50]:
        (latest.parent / name).unlink()
    del older[:50]
PY
