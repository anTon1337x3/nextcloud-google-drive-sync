#!/bin/bash
# Folder with hundreds of photos: upload, listing, previews, rename
. "$(dirname "$0")/lib.sh"
N=${N:-300}; RUN="gallery-$(date +%H%M%S)"; B=$DAV/files/admin/Drive/$RUN; P=$T/gallery; START=$(date -u +%Y-%m-%dT%H:%M:%SZ)
mkdir -p $P; [ -f $T/base-small.jpg ] || sips -s format jpeg -s formatOptions 45 $T/base.jpg --out $T/base-small.jpg >/dev/null
for i in $(seq "$N"); do [ -f $P/g$i.jpg ] || { cat $T/base-small.jpg; echo "gallery photo $i"; } > $P/g$i.jpg; done
files=(); for i in $(seq "$N"); do files+=("$P/g$i.jpg"); done
bytes=$(cat "${files[@]}" | wc -c | tr -d ' '); echo "$N photos, $((bytes/1048576)) MB"
curl "${A[@]}" -X MKCOL "$B"
export NC RUN P B NC_ADMIN_PASSWORD
s=$(now); seq "$N" | xargs -P4 -I{} sh -c 'curl -s -o /dev/null -w "%{http_code}\n" -u "admin:$NC_ADMIN_PASSWORD" -T "$P/g{}.jpg" "$B/g{}.jpg"' | codes; took "accepted by Nextcloud" "$s"
wait_remote "$RUN" "$N" "$bytes" 420; took "really on Drive" "$s"
cold
s=$(now); c=$(curl "${A[@]}" -X PROPFIND -H 'Depth: 1' "$B" | grep -o '<d:response>' | wc -l | tr -d ' '); took "folder listing, cold ($((c-1)) entries)" "$s"
prev() { seq "$1" "$2" | xargs -P6 -I{} sh -c 'curl -s -o /dev/null -w "%{http_code}\n" -u "admin:$NC_ADMIN_PASSWORD" "$NC/index.php/core/preview.png?file=/Drive/$RUN/g{}.jpg&x=512&y=512&a=1"' | codes; }
s=$(now); prev 1 30; took "first screen, 30 previews, cold" "$s"
s=$(now); prev 31 "$N"; took "remaining $((N-30)) previews, cold" "$s"
s=$(now); prev 1 "$N"; took "all $N previews, second visit" "$s"
s=$(now); curl "${A[@]}" -X MOVE -H "Destination: $B-renamed" "$B"; took "rename folder" "$s"
wait_remote "$RUN-renamed" "$N" "$bytes" 60; echo "remote after rename: $(remote_size "$RUN-renamed")"
echo "preview storage in Nextcloud:"; docker compose exec -T nextcloud sh -c 'du -sm data/appdata_*/preview'
echo "bridge problems:"; bridge_errors "$START"
