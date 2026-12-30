#!/bin/bash
# Mounts the rclone bridge in Nextcloud as external WebDAV storage "Drive"
set -euo pipefail
cd "$(dirname "$0")/.."; set -a; . ./.env; set +a
occ() { docker compose exec -T -u www-data nextcloud php occ "$@"; }
# Only needed because the bridge has a private address in this local test
occ config:system:set allow_local_remote_servers --value=true --type=boolean
occ app:enable files_external
if ! occ files_external:list --output=json | grep -q '"\\/Drive"'; then
  id=$(occ files_external:create /Drive dav password::password \
    -c host=http://bridge:8080 -c root=/ -c secure=false \
    -c user=nextcloud -c password="$BRIDGE_PASSWORD" --output=json | grep -oE '[0-9]+' | tail -1)
  occ files_external:option "$id" enable_sharing true
  occ files_external:verify "$id"
fi
