# Shivti security review — December 4, 2026

## Scope and limits

Source review of the Shivti website, Express backend, Expo server routes, hotline, and Shivti Go. Website/backend fixes target `DTorah/Darchei-Torah` main, based on `a8a1b118181f4106cf94df2602ff05a31994a5c1`. Android review includes the recovered development snapshot `2c4b8cf78363cb07f2484848e157744afb6870c3`; no APK or content changes are included. Torat Sion is outside this review.

This is a source review and local regression verification, not a penetration-test certification or an incident investigation. Production secrets, account security, live server configuration, all repository history, and installed-device state were not audited. No conclusion about whether a past compromise occurred can be drawn. Dependency results below apply to the backend lockfile, not the entire Expo/Android dependency tree.

## Findings fixed in code

| Priority | Finding and consequence | Change |
| --- | --- | --- |
| High | Recording stream/download endpoints accepted any audio file ID accessible to the Google service account, without checking library membership. An attacker knowing another accessible file ID could retrieve audio outside Shivti. | Backend metadata access now requires membership under the configured recordings root, or a recently verified catalog entry (including supported shortcuts). The alternate Expo Drive routes also verify root ancestry. Trashed and non-audio files are rejected. |
| High, browser-dependent | Express reflected every Origin while permitting credentials. Where a browser supplied credentials, an untrusted origin could read privileged responses. SameSite cookies mitigate some cross-site cases but are not an origin authorization policy. | Credentialed CORS is limited to exact Shivti origins and explicit `ADMIN_ALLOWED_ORIGINS`. Admin requests from other browser origins are rejected. Anonymous public audio remains embeddable. |
| High, feature-dependent | Backend `ws` 8.21.3 was affected by a known memory-exhaustion denial of service. Hotline realtime sockets require a signed ticket and are optional, reducing direct exposure. | Updated to 8.23.1 and refreshed compatible transitive dependencies. Final backend production dependency audit: zero known vulnerabilities. Advisory: https://github.com/websockets/ws/security/advisories/GHSA-37g9-w4hg-h9qr |
| Medium | Admin passwords could be guessed without a server-side attempt limit. | Both Express and alternate Expo login handlers now stop after 50 failed attempts per 15-minute process-local window and return HTTP 429. Correct logins do not consume the failure budget. |
| Medium | Backend session verification used an ordinary signature comparison, accepted extra token segments, and did not bind the session to the currently configured administrator. The alternate Expo handler accepted a short signing secret. | Timing-safe signature verification, strict token structure/size, integer expiry, current-username binding, and a minimum 32-character Expo session secret. Rotating the session secret remains necessary to revoke every existing session immediately. |
| Medium | Public pageview/play counters could generate unbounded queued storage mutations under a burst of requests. | A shared process-local write gate limits outstanding requests to 32 and sustained traffic to 600/minute with a burst of 100. Overload returns HTTP 429. This reduces queue growth and write amplification; it does not establish trustworthy listener counts. |
| Low / defense in depth | Stored image filenames could be influenced through broad admin content editing. Local storage helpers did not enforce containment, so a malicious or compromised admin could reference paths outside the data directory. | Storage helpers reject absolute paths, parent traversal, backslashes, empty segments, and NUL bytes before either local or GitHub storage access. This is an authenticated attack path, not an unauthenticated arbitrary-file-read finding. |
| Low / defense in depth | Auth responses lacked explicit no-store caching in several paths, and Express advertised its framework without a MIME-sniffing protection header. | Admin responses now use no-store in Express; successful alternate login responses are no-store. Added nosniff and a conservative referrer policy; disabled the Express identification header. |

## Remaining work and limitations

| Priority | Risk or limitation | Recommended fix |
| --- | --- | --- |
| High | App-local limits reset at restart and are independent across replicas. Attackers can also exhaust the shared login budget to temporarily block administrator login. Public media conversion and catalog traffic remain potential resource-exhaustion targets. | Add durable edge/per-client rate limits with a verified proxy configuration; use a shared limiter across replicas, bounded media jobs, and bandwidth limits. Keep the local bounds as a second layer. |
| Medium | Public counters remain unauthenticated and therefore forgeable; public audio is downloadable by design. Hidden catalog flags should not be treated as private-file authorization. | Keep analytics informational. If truly private shiurim are needed, introduce listener authentication and per-recording authorization on every media route; this changes product behavior. |
| Medium, requires untrusted media | Portable SD packages intentionally carry a shareable key and are not signed by a trusted publisher. AES-GCM protects against accidental corruption, but anyone who can replace/rebuild a portable package can supply different recordings/catalog metadata. | Use only trusted packages. For publisher authenticity, add a separate signed manifest and a pinned verification key, with a deliberate policy for user-created packages. Do not treat portability encryption as DRM or proof of origin. |
| Medium, conditional | Server-side external audio fetches follow URLs/redirects supplied by upstream catalogs. No direct arbitrary-URL request from an unauthenticated visitor was established, but a compromised upstream catalog/CDN could direct fetches toward internal services. | Restrict outbound networking, validate destinations and every redirect, and maintain a tested CDN allowlist. Avoid a blind allowlist change that breaks current shiur sources. |
| Medium | GitHub reported main as unprotected during this review. Account 2FA and deployment-token scopes were not verified. | Enable branch protection, required security checks, account 2FA, and least-privilege deployment/content tokens. Restrict who can edit workflows and production secrets. |
| Low / follow-up | Broad admin content updates still accept many fields. Validated relative storage paths prevent directory escape but do not restrict an administrator to image-only files within the data directory. | Replace bulk arbitrary updates with schema validation and explicit field allowlists, including image MIME and storage-prefix restrictions. |
| Verification gap | Render workspace selection was not configured in this session; live environment values, active deployment revision, FFmpeg patch level, persistent-storage configuration, and frontend hosting headers were not verified. | Confirm the deployed commit and runtime versions, strong unique admin credentials/session secret, narrowly shared Google service-account access, persistent storage permissions, and production security headers. A CSP must be tested against Expo scripts before enabling enforcement. |

## Validation

- Full backend `npm test` passed, including playback, hotline signature/token handling, menus, caching/fallback, search, and new security API tests.
- New tests verify rejection of outside-library audio before any media read, normal root/nested playback, trusted cross-site Shivti admin access, hostile-origin denial, strict sessions, renamed-admin invalidation, login throttling, safe storage paths, and bounded write queues.
- Separate Expo authentication runtime checks passed for normal login, malformed sessions, hostile origins, weak secrets, administrator changes, secure cookies, and failed-login throttling.
- Additional Chavruta, encrypted contact-import, stable directory-ID, and direct-dial tests passed.
- Backend syntax checks passed; final production `npm audit` reported zero known vulnerabilities.
- Two pre-existing test fixture defects were corrected: cached external recordings are expected to remain available during upstream outages, and the isolated rabbi API fixture now supplies its existing directory dependency. Their original failures were reproduced against unchanged server code before adjustment.
- No Android build, physical-device security test, frontend browser regression run, full Expo dependency audit, active exploit, or load test was performed.

## Operational notes

Keep `NODE_ENV=production`. Optional `ADMIN_ALLOWED_ORIGINS` is a comma-separated list of exact trusted origins, with no paths or wildcards; add only known deployment/preview origins when needed. No extra setting is required for the current production Shivti domains. The origin allowlist is an additional browser defense; native clients still require a valid bearer session.

The new security regression suites can be run with `npm run test:security` in `darchei-torah-app/backend`. Website styling, menus, recordings, and rabbi content were not intentionally changed.
