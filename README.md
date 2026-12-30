<p align="center"><img src="docs/logo.svg" width="96" alt="Logo"></p>

<h1 align="center">Nextcloud Google Drive Sync</h1>

Lets a Nextcloud on shared hosting keep its files in Google Drive. The customer keeps using Nextcloud as before.

![Connection page with files on their way from Nextcloud to Google Drive](docs/connection.png)

```
Nextcloud (shared hosting) --WebDAV--> Bridge (own server, rclone) --> Google Drive
```

Two processes share one SQLite database in `DATA_DIR`:

- **Web interface** (Next.js, port 3100): connections, Google consent, mounting in Nextcloud.
- **Bridge** (`src/bridge/main.ts`, port 8090): runs one `rclone serve webdav` per connection and routes `/dav/<id>/` to it. Single folders have the address `/dav/folder/<id>/<name>/`. It keeps running while the web interface is redeployed.

## Screenshots

All names and files shown are made up.

**Overview of all connections**

![List of three connections with their Google storage and status](docs/overview.png)

**What a customer sees**

![Customer page with the path of the files and the used Google storage](docs/portal.png)

## Run locally

Needs Node 22.18+ and `rclone` in the `PATH`.

```bash
npm install
npm run setup     # writes .env with a generated login password and encryption key
npm run dev
npm run bridge    # second terminal
```

Set `ALLOW_LOCAL_STORAGE=1` to try everything with a local folder instead of Google Drive. A Nextcloud that reaches the bridge under a private address also needs `occ config:system:set allow_local_remote_servers --value=true --type=boolean`.

## Language

The interface comes in English and German. Everyone can switch at the bottom of the sidebar, on the sign-in page and in the customer area; the browser remembers the choice. `APP_LANGUAGE=de` makes German the default, also for emails to customers. Without it, the default is English. Dates use the time zone from `TZ`.

Texts are written in English in the code, `src/lib/de.ts` holds the German ones. A text without a German entry fails `npm run typecheck`.

## Google

Create a Google Cloud project used for nothing else, enable the Drive API and add an OAuth client of type "Web application" with the redirect URI shown in the connection under "Google Drive". The scope is `drive.file`: the bridge only sees files created through this project. While the consent screen is in "Testing", Google ends each consent after 7 days.

## Customers

The administrator signs in with `APP_PASSWORD` under "Sign in as administrator". Customers get an invitation by email, choose their own password and only see their own connections, where they connect Google themselves. Invitations are valid once and for 7 days; a new one replaces the old one and also serves as a password reset.

Set up the mail server under "Email". Without it, the app shows the invitation as a link to pass on. Links start with `APP_URL`, so customers can only open them once the app runs under a public address.

## Run on a server

Every push to `main` publishes an image under `ghcr.io/<owner>/<repository>`, tagged `latest` and `sha-<commit>`. Start two containers from it that share one volume at `/data`:

| Container | Command | Port | Environment |
|---|---|---|---|
| Web interface | default | 3100 | `APP_SECRET`, `APP_PASSWORD`, `APP_URL`, `BRIDGE_PUBLIC_URL`, optional `APP_LANGUAGE` and `TZ` |
| Bridge | `node src/bridge/main.ts` | 8090 | `APP_SECRET`, `BRIDGE_HOST=0.0.0.0`, `BRIDGE_PORT=8090` |

- Put a reverse proxy with HTTPS in front and give each container its own domain. Files that customers upload must not be served from the origin of the web interface.
- Generate `APP_SECRET` and `APP_PASSWORD` with `openssl rand -hex 32`, both containers need the same `APP_SECRET`. Keep a copy of it: losing it means reconnecting every account.
- Give the bridge about 30 seconds to stop, so rclone can finish. Uploads that are still waiting continue after the restart.
- The volume holds the database and files that Google does not have yet. Back it up and leave enough free disk space: each connection may use its full cache size.

## Choosing folders

A connection stores either all files of the user or one or more folders at Google. The administrator chooses them when creating the connection and can change the choice under "Settings" at any time except during the moment of the switch. The app can show the existing folders after a login to Nextcloud; the app password is handed back within about an hour. A login made while creating the connection is also used for the transfer, so nobody has to log in twice. Any account that logs in and grants access becomes the account of the connection, unless another account is already mounted or being transferred.

Every folder is mounted separately and keeps its path inside the Google folder, for example `Projects/2026`. Added folders are mounted in a second step, so their existing files can be transferred first. A removed folder is unmounted, which needs the Nextcloud administrator once; its files stay at Google and are back when the folder is chosen and mounted again. A running transfer starts over with the new choice.

Mounting is tested with Nextcloud 27 and 33. Version 27 cannot keep the address of a public link when shares are recreated after a transfer, so such links get a new one.

Connections from versions with a single folder kept its files at the top of the Google folder. The bridge moves them once, as soon as the folder is not mounted.

## Files that already exist

Turn on "Transfer existing files" to move files a customer already has in Nextcloud:

1. The customer logs in to Nextcloud once and approves access. The bridge gets an app password, never the real one, and returns it at the end.
2. The bridge copies everything into the empty target folder in the background and compares both sides byte by byte. This downloads every file twice. Nextcloud stays untouched, and changes made meanwhile are copied as well.
3. "Switch over now" checks that nothing changed since, moves the originals to the Nextcloud trash and mounts the bridge. If mounting fails, the originals are restored.
4. "Delete originals for good" removes exactly these files from the trash. Until then they still use space on the hosting, and Nextcloud may expire them earlier by its own trash rules.

Shares with users, groups and by link are created again after the switch, with permissions, expiry date, label and note. Links keep their address if Nextcloud supports chosen addresses; the bridge allows them for the moment of the switch and then restores the setting. Password protected links get a new password, shown to the administrator, because Nextcloud does not reveal the old one. Shares by email, to other servers, teams or Talk rooms and shares passed on by recipients are listed but not restored. Recipients who had renamed or moved a share find it under its original name again.

Favorites, comments, tags and old versions of moved files are lost. Files shared by others and external folders at the top level are left alone; inside other folders they stop the transfer, as do end-to-end encrypted folders. Desktop clients should be paused during step 3.

## Good to know

- **Uploads arrive in two steps.** Nextcloud reports success once a file is on the bridge; Google gets it afterwards. `DATA_DIR` therefore holds customer files and must be on a persistent disk.
- **Still stored on the hosting:** Nextcloud itself, previews, trash, old versions and chunks of running uploads. Assembling a large file briefly needs twice its size there.
- **Big files need `'davstorage.request_timeout' => 3600`** in Nextcloud's `config.php`. Nextcloud always fetches the whole file, even for a small range, and gives up after 30 seconds by default. The app shows this line before mounting and before the switch, unless a check has found it.
- **Checking `config.php`:** under "Nextcloud", "Check what is already set" ticks off the suggested lines that are already there. Nextcloud has no API for this, so its bundled Support app writes a system report into the administrator's files and shares it by a password protected link. The app reads the five values, keeps nothing else and deletes the report, also from the trash.
- **Mounting `/` hides existing local files** of that user. They are not moved or deleted unless you use the transfer above.
- **Files changed directly in Google Drive** are not supported: files added there are invisible to the bridge.
- One connection serves one Nextcloud user.

## Security

Google tokens, client secrets and bridge and mail passwords are encrypted with `APP_SECRET`. Customer passwords are stored as scrypt hashes, invitations only as SHA-256 hashes. The Nextcloud administrator password is used for a single request and never stored. In production both addresses must use HTTPS, and only `/dav/` of the bridge should be public.

`APP_PASSWORD` needs at least 12 characters, except on localhost. After five failed logins within a minute, the address they came from has to wait; for customers this counts per address and account. The address is the last entry of `X-Forwarded-For`, so the app must only be reachable through the reverse proxy.

## Test stack

`poc/` holds two local Nextclouds (ports 8088 and 8089) and the load tests. Start them with `docker compose up -d` in `poc/` and `docker compose --env-file .env -f second/docker-compose.yml up -d`. Passwords are in `poc/.env`.

## License

[MIT](LICENSE)
