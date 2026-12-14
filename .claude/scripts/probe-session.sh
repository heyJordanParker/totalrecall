#!/bin/bash
set -euo pipefail
if [ $# -lt 3 ]; then
  echo "usage: probe-session.sh <session> <settings file> <command>..." >&2
  echo "Forks <session> into a throwaway folder, runs <command> with PROBE_PID and PROBE_ID set, then deletes the fork." >&2
  exit 2
fi
source=$1; settings=$2; shift 2
dir=$(cd "$(mktemp -d /tmp/cpu-probe.XXXXXX)" && pwd -P)
project="$HOME/.claude/projects/$(printf '%s' "$dir" | tr -c 'A-Za-z0-9' '-')"
id=$(uuidgen | tr 'A-Z' 'a-z')
name=probe-${id:0:8}
cleanup() {
  tuistory close -s "$name" >/dev/null 2>&1 || true
  cmod sessions end "$id" >/dev/null 2>&1 || true
  cmod sessions delete "$id" >/dev/null 2>&1 || true
  rmdir "$project/memory" 2>/dev/null || true
  rmdir "$project" 2>/dev/null || true
  rmdir "$dir" 2>/dev/null || true
  if cmod sessions list --every-project | grep -q "${id:0:8}"; then echo "probe $id is still listed" >&2; exit 1; fi
  if [ -e "$project" ] || [ -e "$dir" ]; then echo "probe $id left $project or $dir" >&2; exit 1; fi
  echo "probe $id deleted" >&2
}
trap cleanup EXIT
tuistory launch "claude --resume $source --fork-session --session-id $id --settings $settings" -s "$name" --cwd "$dir" --cols 140 --rows 40 --background >/dev/null
tuistory wait -s "$name" "bypass permissions" --timeout 120000 >/dev/null
PROBE_PID=$(pgrep -f "session-id $id") PROBE_ID=$id PROBE_PROJECT=$project "$@"
