#!/bin/bash
# Times the real transfer to Drive and reads back with an empty bridge cache
set -euo pipefail
cd "$(dirname "$0")/.."; set -a; . ./.env; set +a
MB=${MB:-50}; RUN="cold-$(date +%H%M%S)"; T=testdata
B=http://localhost:8088/remote.php/dav/files/admin/Drive/$RUN; A=(-sS --fail-with-body -u "admin:$NC_ADMIN_PASSWORD")
now() { perl -MTime::HiRes=time -e 'printf "%.2f", time'; }
took() { perl -e 'printf "%-34s %6.1f s\n", $ARGV[0], $ARGV[2]-$ARGV[1]' "$1" "$2" "$(now)"; }
remote() { docker compose exec -T bridge rclone "$@" 2>/dev/null; }
# Waits until N files are on the remote, at most 90 s
wait_for() { local n; for _ in $(seq 45); do n=$(remote lsf -R --files-only "$BRIDGE_REMOTE/$RUN" | wc -l | tr -d ' ') || n=0; [ "$n" -ge "$1" ] && return; sleep 1; done; echo "TIMEOUT: only $n of $1 files on remote"; }
curl "${A[@]}" -X MKCOL "$B"
s=$(now); for f in $T/photos/* $T/small/*; do curl "${A[@]}" -T "$f" "$B/"; done; took "30 files accepted by Nextcloud" "$s"; wait_for 30; took "30 files really on remote" "$s"
head -c $((MB*1048576)) /dev/urandom > $T/cold.bin
s=$(now); curl "${A[@]}" -T $T/cold.bin "$B/"; took "$MB MB accepted by Nextcloud" "$s"; wait_for 31; took "$MB MB really on remote" "$s"
# Fresh container cache: only this test's own cache volume is emptied
docker compose stop bridge >/dev/null 2>&1
docker compose run --rm --no-deps --entrypoint sh bridge -c 'rm -rf /cache/*' >/dev/null 2>&1
docker compose start bridge >/dev/null 2>&1; sleep 3
s=$(now); curl "${A[@]}" -X PROPFIND -H 'Depth: 1' -o /dev/null "$B"; took "folder listing, cold" "$s"
s=$(now); curl "${A[@]}" "$B/p5.jpg" | cmp - $T/photos/p5.jpg && took "one photo, cold, identical" "$s"
s=$(now); curl "${A[@]}" "$B/cold.bin" | cmp - $T/cold.bin && took "$MB MB, cold, identical" "$s"
s=$(now); for i in 6 7 8; do curl "${A[@]}" -o /dev/null "http://localhost:8088/index.php/core/preview.png?file=/Drive/$RUN/p$i.jpg&x=512&y=512&a=1"; done; took "3 new previews, cold" "$s"
