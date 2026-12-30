# Nextcloud Google Drive Sync

This repository is public. It holds the app, its documentation and the image build, nothing else.

## Before committing

- No real domains, server names, paths, customer names or email addresses, not even in placeholders, tests or screenshots. Use `example.com` and invented names.
- Server setup and deployment files do not belong here.
- Docs, comments, commit messages and PRs are in English. Interface texts are written in English where they are used, with the German one in `src/lib/de.ts`. Messages for the database go through `pack()`, so they are translated when shown.

## Checks

`npm run build` and `npm run typecheck` must pass. There is no test suite. `next build` overwrites `.next`, so do not run it here while `npm run start` serves from this folder.

## Good to know

- A push to `main` publishes a new image, it does not install it anywhere.
- `.cloud-bridge-move` in `src/bridge/prepare.ts` is an old name on purpose: folders with that name may exist at Google.
- Web interface and bridge can run in different versions for a moment during an update. Database changes must work for both.
