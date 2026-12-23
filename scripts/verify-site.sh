#!/usr/bin/env bash
# Checks that a deployed site serves the landing page and game scripts built in frontend/dist.
# Usage: verify-site.sh <base-url>
set -euo pipefail
cd "$(dirname "$0")/../frontend/dist"
base="${1%/}"

served() { # <page path> <local html>
  local script page
  script="$(grep -oE 'assets/index-[^"]+\.js' "$2" | head -1)"
  [ -n "$script" ] || { echo "no script found in $2" >&2; return 1; }
  page="$(curl -fsS "$base$1")" || return 1
  [[ "$page" == *"$script"* ]] || { echo "$1 does not reference $script yet" >&2; return 1; }
  curl -fsS "$base$1$script" | cmp - "$(dirname "$2")/$script"
}

# A new deployment takes a few seconds to reach every edge location.
for _ in $(seq 1 18); do
  if served / index.html && served /skybound/ skybound/index.html; then
    echo "$base serves this build"
    exit 0
  fi
  sleep 5
done
echo "::error::$base does not serve this build"
exit 1
