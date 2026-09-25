# Shivti backend

Standalone Node runtime for the Expo app API. It preserves `/api/recordings`, private audio streaming with HTTP Range support, cover reads/mutations, and admin login.

## Server environment

- `GOOGLE_SERVICE_ACCOUNT_JSON`: server-only service-account JSON. Local development falls back to `/home/codespace/.config/darchei-torah/google-service-account.json`.
- `RECORDINGS_FOLDER_ID`: existing Google Drive recordings folder ID.
- `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`: server-only admin settings.
- `DARCHEI_TORAH_DATA_DIR`: durable directory for cover files and mapping in a persistent deployment.
- `PORT`: supplied by the hosting platform.

Never expose these through `EXPO_PUBLIC_*` variables. The default cover filesystem is suitable for local development. On Render, mount a persistent disk and set `DARCHEI_TORAH_DATA_DIR` to its mount path so Admin content, Rabbi covers, Featured selections, and Carousel settings survive deploys and restarts.

## Local run

```bash
npm install
GOOGLE_SERVICE_ACCOUNT_JSON=... npm start
```

The service reads the local credential file when `GOOGLE_SERVICE_ACCOUNT_JSON` is absent. Do not place credentials in this repository.
