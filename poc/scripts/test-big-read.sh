#!/bin/bash
# Reads an existing big file back with an empty bridge cache. Usage: test-big-read.sh <run folder>
. "$(dirname "$0")/lib.sh"
F=$T/huge.bin; SZ=$(stat -f%z $F); B=$DAV/files/admin/Drive/$1/huge.bin
cold
s=$(now); curl "${A[@]}" -r $((SZ-2097152))-$((SZ-1048577)) -w '%{stderr}first byte after %{time_starttransfer} s\n' "$B" | cmp - <(dd if=$F bs=1048576 skip=$((SZ/1048576-2)) count=1 2>/dev/null) && took "1 MB from the end, cold, identical" "$s"
s=$(now); curl "${A[@]}" -w '%{stderr}first byte after %{time_starttransfer} s\n' "$B" | cmp - $F && took "whole file, now cached, identical" "$s"
echo "memory of the Nextcloud container: $(docker stats --no-stream --format '{{.MemUsage}}' nc-drive-poc-nextcloud-1)"
