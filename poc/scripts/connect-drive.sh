#!/bin/bash
# Connects the bridge to Google Drive. The secret stays in rclone/rclone.conf (git-ignored).
set -euo pipefail
cd "$(dirname "$0")/.."; umask 077
C=rclone/rclone.conf
read -rp "Client ID: " id
read -rsp "Client secret (hidden): " secret; echo
[ -n "$id" ] && [ -n "$secret" ] || { echo "Both values are required."; exit 1; }
# drive.file: rclone only sees files it created itself, never the rest of the Drive
printf '[gdrive]\ntype = drive\nscope = drive.file\nclient_id = %s\nclient_secret = %s\n' "$id" "$secret" > $C
rclone --config $C config reconnect gdrive: --auto-confirm
rclone --config $C mkdir gdrive:nextcloud-poc
sed -i '' 's|^BRIDGE_REMOTE=.*|BRIDGE_REMOTE=gdrive:nextcloud-poc|' .env
docker compose up -d bridge
echo "Connected. The bridge now writes to the Drive folder nextcloud-poc."
