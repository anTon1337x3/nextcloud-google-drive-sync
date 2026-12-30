#!/bin/bash
# Uploads test files through Nextcloud and shows where the bytes end up
set -euo pipefail
cd "$(dirname "$0")/.."; set -a; . ./.env; set +a
BIG_MB=${BIG_MB:-200}; RUN="run-$(date +%H%M%S)"; T=testdata; mkdir -p $T/photos $T/small
DAV=http://localhost:8088/remote.php/dav; A=(-sS --fail-with-body -u "admin:$NC_ADMIN_PASSWORD")
now() { perl -MTime::HiRes=time -e 'printf "%.2f", time'; }
took() { perl -e 'printf "%-34s %6.1f s\n", $ARGV[0], $ARGV[2]-$ARGV[1]' "$1" "$2" "$(now)"; }
dirs() { docker compose exec -T nextcloud sh -c 'cd /var/www/html/data; for d in admin/files admin/files_trashbin admin/files_versions admin/uploads appdata_*/preview; do [ -e "$d" ] && du -sm "$d"; done; true' | sed 's/^/    MB /'; }
if [ ! -f $T/photos/p1.jpg ]; then
  docker compose exec -T nextcloud php -r '$i=imagecreatetruecolor(2400,1600);for($n=0;$n<60000;$n++)imagefilledrectangle($i,$x=rand(0,2400),$y=rand(0,1600),$x+rand(2,40),$y+rand(2,40),rand(0,16777215));imagejpeg($i,null,92);' > $T/base.jpg
  for i in $(seq 10); do { cat $T/base.jpg; echo "photo $i"; } > $T/photos/p$i.jpg; done
  for i in $(seq 20); do head -c 20000 /dev/urandom > $T/small/s$i.bin; done
fi
[ "$(stat -f%z $T/big.bin 2>/dev/null || echo 0)" = $((BIG_MB*1048576)) ] || dd if=/dev/urandom of=$T/big.bin bs=1m count=$BIG_MB 2>/dev/null
B=$DAV/files/admin/Drive/$RUN
echo "== before"; dirs
curl "${A[@]}" -X MKCOL "$B"
s=$(now); for f in $T/photos/*; do curl "${A[@]}" -T "$f" "$B/"; done; took "10 photos ($(du -sm $T/photos | cut -f1) MB)" "$s"
s=$(now); for f in $T/small/*; do curl "${A[@]}" -T "$f" "$B/"; done; took "20 small files" "$s"
# Chunked upload, as the web UI and desktop client do it
U=$DAV/uploads/admin/$RUN; D=(-H "Destination: $B/big.bin" -H "OC-Total-Length: $((BIG_MB*1048576))")
rm -f $T/chunk.*; split -b 20m $T/big.bin $T/chunk.
s=$(now); curl "${A[@]}" -X MKCOL "${D[@]}" "$U"; n=0
for c in $T/chunk.*; do n=$((n+1)); curl "${A[@]}" "${D[@]}" -T "$c" "$U/$(printf %05d $n)"; done
echo "== big file uploaded in chunks, not yet assembled"; dirs
curl "${A[@]}" -X MOVE "${D[@]}" "$U/.file"; rm -f $T/chunk.*; took "big file ($BIG_MB MB)" "$s"
s=$(now); curl "${A[@]}" "$B/big.bin" | cmp - $T/big.bin && took "big file back, identical" "$s"
s=$(now); for i in $(seq 10); do curl "${A[@]}" -o /dev/null "http://localhost:8088/index.php/core/preview.png?file=/Drive/$RUN/p$i.jpg&x=512&y=512&a=1"; done; took "10 gallery previews" "$s"
s=$(now); curl "${A[@]}" -X PROPFIND -H 'Depth: 1' "$B" | grep -o '<d:response>' | wc -l | xargs echo "entries listed:"; took "folder listing" "$s"
echo "== after uploads"; dirs
curl "${A[@]}" -T $T/photos/p2.jpg "$B/p1.jpg"
curl "${A[@]}" -X DELETE "$B/big.bin"
echo "== after overwriting p1.jpg and deleting big.bin"; dirs
echo "== files on the remote"; sleep 5
docker compose exec -T bridge rclone size "$BRIDGE_REMOTE/$RUN"
docker compose logs bridge --since 3m | grep -ciE 'error|failed' | xargs echo "bridge log errors:" || true
