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
- `HEBCAL_LOCATION`: Hebrew-calendar sedra schedule, either `diaspora` (default; preserves the backend's existing schedule) or `israel`.
- Recording dates, public titles, search, Time Frame filtering, and ordering come from recognized filename timestamps/date tokens; Drive upload and modification dates are not shown or used as recording dates.
- `DARCHEI_TORAH_DATA_DIR`: local-development scratch directory. It is not required for durable Render storage and is only used for temporary audio analysis and the filesystem fallback when GitHub content storage is deliberately not configured.
- `PORT`: supplied by the hosting platform.

Never expose server variables through `EXPO_PUBLIC_*` variables. With GitHub content storage configured, Admin content, Featured selections, Carousel settings, category assignments, duration/Skip-to-Shiur metadata, Rabbi covers, recording cover overrides, and anonymous analytics history survive Render redeploys without a paid persistent disk. The GitHub token is never returned by the API or included in the Expo client.

When a Drive-backed public route fails, the server writes a structured `[drive-error]` entry to its logs. It includes only the route operation, HTTP status, Google API code, permission reason, and sanitized message; credentials, tokens, private keys, and passwords are redacted. Use the `operation`, `status`, `code`, `reason`, and `message` fields from that entry to diagnose the Render configuration. Do not copy or share the service-account JSON or any token from Render.

## Shivti Torah SignalWire telephone hotline

The optional SignalWire Compatibility API hotline is disabled unless `HOTLINE_ENABLED=true`, `SIGNALWIRE_SIGNING_KEY`, both exact webhook URLs, and `HOTLINE_PUBLIC_BASE_URL` are all set. It uses the existing Drive discovery, homepage selections, and TorahAnytime Rabbi Pfeifer recordings; it does not copy audio or store call state in a database.

Set these Render environment variables on the existing Darchei backend service:

- `HOTLINE_ENABLED=true` only after testing
- `SIGNALWIRE_SIGNING_KEY`: the SignalWire Signing Key, server-side only; this is not the API token
- `HOTLINE_PUBLIC_BASE_URL`: the exact HTTPS origin SignalWire can reach, for example `https://darchei-torah.onrender.com`
- `HOTLINE_STATE_SECRET`: optional separate random secret; if omitted, the Signing Key signs short-lived menu/audio state
- `SIGNALWIRE_VOICE_WEBHOOK_URL=https://darchei-torah.onrender.com/api/hotline/voice`
- `SIGNALWIRE_GATHER_WEBHOOK_URL=https://darchei-torah.onrender.com/api/hotline/gather`
- `HOTLINE_INTRO_AUDIO_URL`: optional HTTPS audio clip played before the welcome menu, for example `https://example.com/shivti-intro.mp3`

In the SignalWire Space, configure the existing local US number's voice webhook as **POST**:

`https://darchei-torah.onrender.com/api/hotline/voice`

Set the gather callback base to `https://darchei-torah.onrender.com/api/hotline/gather`. The backend uses SignalWire's official `RestClient.validateRequest` implementation with `X-SignalWire-Signature` (and accepts `X-Twilio-Signature` as a Compatibility API fallback). It validates the exact configured public URL and preserves query strings used for caller state. Do not buy another number or put the Signing Key in the Expo app. Drive audio is served through a short-lived signed hotline URL, and the hotline proxies authorized TorahAnytime audio without exposing Drive credentials. The hotline is stateless and supports multiple callers. Playback uses a `<Play>` nested inside `<Gather>`, so digits interrupt playback and reach the existing gather handler. During playback, `1`/`3` seek 30 seconds backward/forward, `4`/`6` seek one minute backward/forward, `7`/`9` seek five minutes backward/forward, and `*` returns to the previous list. Seek requests are carried in signed state and audio tokens; when a recording has a known duration, the backend re-encodes the source with `ffmpeg` starting at the clamped offset before returning it to SignalWire.

Before enabling publicly, send a test request with the variables unset (it should receive a 404), then configure the variables, redeploy, enable the hotline, and call the number. Check Render logs for `hotline menu failed` or `hotline audio failed` without sharing credentials. Disable it immediately with `HOTLINE_ENABLED=false` if the test is unsuccessful.

### Connect a SignalWire number

The repository includes a local setup helper for creating and assigning a Fabric cXML Webhook. It uses SignalWire's documented Basic authentication (`Project ID` as the username and `API token` as the password), prompts for missing credentials with the API token hidden, reuses an existing matching webhook, creates one only when needed, and verifies both operations before and after assignment. It never creates or purchases a phone number and never changes Render settings.

Run it from this backend directory with credentials supplied only to the local shell:

```bash
export SIGNALWIRE_SPACE_URL='https://shivti.signalwire.com'
export SIGNALWIRE_PHONE_NUMBER='+12097744884'
npm run signalwire:setup
```

The script prompts for `SIGNALWIRE_PROJECT_ID` and hides `SIGNALWIRE_API_TOKEN` when they are not already set in the local shell. It then prompts before creating a new webhook (an existing matching webhook is reused) and again before assigning the existing number. For a non-interactive run, provide the variables through a local secret manager and add `-- --yes`. Do not put these variables in `.env`, GitHub, Render, shell history, or chat; use a local secret manager or an environment injected by your terminal. The script prints only resource IDs and non-secret configuration.

The API calls are:

1. `POST /api/fabric/resources/cxml_webhooks` with the Render voice URL, `POST`, and `calling`.
2. `POST /api/fabric/resources/{resource_id}/phone_routes` with the existing phone number ID and `handler: calling`.
3. Verification through the resource and phone-number endpoints.

After the script succeeds, configure the Render hotline variables documented above, leave `HOTLINE_ENABLED=false` while checking signature verification, then enable it only after an actual incoming call succeeds. The script does not perform or claim a phone-call test.

The web Home page requests `/api/home?summary=1` first, then `/api/home/calendar` for date-aware Featured Shiurim and this week's Parsha. Calendar results refresh automatically once a minute. This uses the same cached recursive Drive metadata as the other library routes. Date-based Featured entries parse dates from recording titles/friendly titles and include only today or the preceding four calendar dates; explicit Admin selections are also retained and IDs are deduplicated. The Parsha shelf is selected from the current Shabbat reading for `HEBCAL_LOCATION`, excludes holiday readings, and is restricted to the configured `settings.weeklyParshaCategoryId` subtree (falling back to a category named `Shmuzin`). Recordings match explicit parsha metadata first and then title tokens in common transliterations or Hebrew.

Categories are stored as a backward-compatible flat array with optional `parentId` links, enabling arbitrarily nested application-level folders without touching Google Drive. `folderIds` may reference any Drive folder under the recordings root; Admin browses those folders lazily through `/api/admin/drive/folders`, and recursive discovery applies assignments to descendants without sibling leakage. Per-category `calendarDate`, `calendarTime`, and `timeZone` values are independent. Category pages filter their own assigned recordings by duration with a ±1-minute tolerance. Existing category records need no data migration: absent schedule values remain unset and use `RECORDING_TIME_ZONE` as the time-zone default. No prior shared category date/time setting exists in the current source, so there is no legacy global value to migrate.

Public page visits are recorded through `/api/analytics/pageview` using a random first-party browser ID. The backend stores only a daily HMAC digest, page-view total, and configured-site-timezone date in the durable content store; it does not retain IP addresses. Duplicate event IDs are ignored, admin paths are not tracked, and `/api/admin/analytics` is admin-only. Counts are approximate because browsers can clear storage, use private browsing, or visit from multiple devices.

## Local run

```bash
npm install
GOOGLE_SERVICE_ACCOUNT_JSON=... npm start
```

The service reads the local credential file when `GOOGLE_SERVICE_ACCOUNT_JSON` is absent. Do not place credentials in this repository.
