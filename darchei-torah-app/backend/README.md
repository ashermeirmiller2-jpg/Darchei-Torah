# Shivti backend

Standalone Node runtime for the Expo app API. It preserves `/api/recordings`, private audio streaming with HTTP Range support, cover reads/mutations, and admin login.

## Server environment

- `GOOGLE_SERVICE_ACCOUNT_JSON`: server-only service-account JSON. Local development falls back to `/home/codespace/.config/darchei-torah/google-service-account.json`.
- `RECORDINGS_FOLDER_ID`: existing Google Drive recordings folder ID.
- `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`: server-only admin settings. Use a random session secret of at least 32 bytes.
- `GITHUB_CONTENTS_TOKEN`: server-only fine-grained GitHub token with **Contents: Read and write** access to `GITHUB_CONTENTS_REPOSITORY`. When configured, it stores CMS content and uploaded covers on the `GITHUB_CONTENTS_BRANCH` branch.
- `GITHUB_CONTENTS_REPOSITORY`: repository for durable CMS content. Defaults to `DTorah/Darchei-Torah`.
- `GITHUB_CONTENTS_BRANCH`: dedicated data branch. Defaults to `shivti-content`; the backend creates it from `main` on first use.
- `RECORDING_TIME_ZONE`: IANA timezone used for recording timestamps embedded in filenames. Defaults to `America/New_York`.
- `DARCHEI_TORAH_DATA_DIR`: local-development scratch directory. It is not required for durable Render storage and is only used for temporary audio analysis and the filesystem fallback when GitHub content storage is deliberately not configured.
- `PORT`: supplied by the hosting platform.

Never expose server variables through `EXPO_PUBLIC_*` variables. With GitHub content storage configured, Admin content, Featured selections, Carousel settings, category assignments, duration/Skip-to-Shiur metadata, Rabbi covers, and recording cover overrides survive Render redeploys without a paid persistent disk. The GitHub token is never returned by the API or included in the Expo client.

## Local run

```bash
npm install
GOOGLE_SERVICE_ACCOUNT_JSON=... npm start
```

The service reads the local credential file when `GOOGLE_SERVICE_ACCOUNT_JSON` is absent. Do not place credentials in this repository.
