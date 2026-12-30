#!/bin/bash
# One big file: chunked upload, local space needed on the way, cold download and seeking
. "$(dirname "$0")/lib.sh"
MB=${MB:-1024}; SZ=$((MB*1048576)); RUN="big-$(date +%H%M%S)"; F=$T/huge.bin; START=$(date -u +%Y-%m-%dT%H:%M:%SZ)
B=$DAV/files/admin/Drive/$RUN; U=$DAV/uploads/admin/$RUN; D=(-H "Destination: $B/huge.bin" -H "OC-Total-Length: $SZ")
[ "$(stat -f%z $F 2>/dev/null || echo 0)" = $SZ ] || dd if=/dev/urandom of=$F bs=1m count=$MB 2>/dev/null
curl "${A[@]}" -X MKCOL "$B"; curl "${A[@]}" -X MKCOL "${D[@]}" "$U"
s=$(now); n=0
while [ $((n*50)) -lt $MB ]; do dd if=$F bs=1m skip=$((n*50)) count=50 2>/dev/null | curl "${A[@]}" "${D[@]}" -T - "$U/$(printf %05d $((n+1)))"; n=$((n+1)); done
took "$MB MB: $n chunks sent" "$s"
space() { docker compose exec -T nextcloud sh -c 'du -cm data/admin/uploads /tmp 2>/dev/null | tail -1 | cut -f1'; }
echo "temporary space in Nextcloud before assembling: $(space) MB"
m=$(now); curl "${A[@]}" -o /dev/null -w "assemble: HTTP %{http_code}\n" -X MOVE "${D[@]}" "$U/.file" & pid=$!
peak=0; while kill -0 $pid 2>/dev/null; do x=$(space); [ "$x" -gt $peak ] && peak=$x; sleep 1; done; wait $pid
took "assemble request (one PHP request)" "$m"; echo "peak temporary space while assembling: $peak MB, afterwards: $(space) MB"
wait_remote "$RUN" 1 $SZ 480; took "really on Drive, since start" "$s"
echo "bridge cache: $(docker compose exec -T bridge du -sm /cache | cut -f1) MB"
cold
s=$(now); curl "${A[@]}" -r $((SZ-2097152))-$((SZ-1048577)) "$B/huge.bin" | cmp - <(dd if=$F bs=1m skip=$((MB-2)) count=1 2>/dev/null) && took "seek to the end, cold, identical" "$s"
s=$(now); curl "${A[@]}" -w '%{stderr}first byte after %{time_starttransfer} s\n' "$B/huge.bin" | cmp - $F && took "full download, cold, identical" "$s"
echo "bridge problems:"; bridge_errors "$START"
