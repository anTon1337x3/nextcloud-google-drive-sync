# Shared helpers, sourced by the test scripts
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."; set -a; . ./.env; set +a
NC=http://localhost:8088; DAV=$NC/remote.php/dav; T=testdata
A=(-sS --fail-with-body -u "admin:$NC_ADMIN_PASSWORD")
now() { perl -MTime::HiRes=time -e 'printf "%.2f", time'; }
took() { perl -e 'printf "%-44s %6.1f s\n", $ARGV[0], $ARGV[2]-$ARGV[1]' "$1" "$2" "$(now)"; }
remote_size() { docker compose exec -T bridge rclone size --json "$BRIDGE_REMOTE/$1" 2>/dev/null; }
# Waits until folder $1 holds $2 files and $3 bytes on the remote, at most $4 seconds
wait_remote() {
  local end=$((SECONDS+$4)) j=""
  while [ $SECONDS -lt $end ]; do
    j=$(remote_size "$1") || j=""
    case "$j" in *"\"count\":$2,\"bytes\":$3,"*) return 0;; esac
    sleep 4
  done
  echo "TIMEOUT waiting for $2 files / $3 bytes, remote has: $j"
}
# Empties the cache volume of this test's own bridge. Call only when all uploads are done.
cold() {
  docker compose stop bridge >/dev/null 2>&1
  docker compose run --rm --no-deps --entrypoint sh bridge -c 'rm -rf /cache/*' >/dev/null 2>&1
  docker compose start bridge >/dev/null 2>&1; sleep 3
}
codes() { sort | uniq -c | awk '{printf "    HTTP %s: %s\n", $2, $1}'; }
bridge_errors() { docker compose logs bridge --since "$1" --no-log-prefix | grep -iE 'error|failed|quota|rate.?limit' | grep -v 'Failed to stat node' | cut -c1-220 | tail -5 || true; }
