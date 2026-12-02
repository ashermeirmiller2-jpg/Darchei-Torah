# Shivti Go — Android 14 dedicated player

Package: com.shivtitorah.go. This is separate from the Play Store application.
The main screen is the live Shivti website in a WebView. A cached website is used
offline; unavailable website assets can still prevent that page rendering completely.
The native Offline library remains available from its navigation link.

## Build and sign

Use JDK 17, Android SDK 35, build tools 35 and Gradle 8.9. The framework-only Java
app has minSdk 29 and targetSdk 34. Run :app:assembleRelease. Sign the result with
the original protected Shivti Go signing key. Never commit keys or passwords.
Keep versionCode increasing. Older installs update in place with their data and
device-owner enrollment intact.

## Automatic app updates (0.14.0 onward)

The app checks HTTPS /go-updates/latest.json on the existing backend over Wi-Fi
at startup/reconnection, with a one-minute throttle. A persisted job also checks
approximately every 15 minutes, subject to Android scheduling. The feed supplies
packageName, versionCode, versionName, bytes, sha256 and url.

The updater rejects a different package, non-increasing version, untrusted URL,
invalid size/hash and a signing certificate different from the original key.
Android's package installer independently enforces APK signatures.
It downloads to private internal storage and only commits an installation with
the screen off and no active music or native audio loading. Failed checks retry;
the current app and saved shiurim remain in place. Installation without interaction
requires device-owner enrollment. Firmware may still require administrator action;
the updater records this rather than displaying an unrestricted installer.

Administrator -> App updates shows status and permits a manual Wi-Fi check.
BOOT_COMPLETED and MY_PACKAGE_REPLACED schedule jobs and reopen Shivti when locked.

## Publishing the next update

1. Make and verify the native changes; increment versionCode/versionName.
2. Build and sign with the original protected key, then verify with apksigner.
3. Run tools/prepare-release.py APK_PATH BACKEND_PUBLIC_DIRECTORY with --apksigner
   pointing at Android build-tools/apksigner. This writes a versioned APK and feed.
4. Commit the APK, feed and source together to DTorah/Darchei-Torah main.
   Render serves backend/public already; no server route change is needed.
5. Wait for the existing backend deployment to become live. Verify the public feed,
   downloaded APK SHA-256, package, version and signing certificate.
6. Installed 0.14.0+ devices detect that published version over Wi-Fi.

Editing source alone does not distribute a native update: it must be built,
signed and published. Website/content edits do not need an APK release.

## Device restrictions and Android settings

Lock task enables the real status information and notification shade with media
and download notifications. Stock Android disables Quick Settings in lock task.
Do not whitelist the entire com.android.settings package and claim that other
Settings pages are blocked. Android's supported allowlist is per package, not per
Settings activity. Actual Android Settings are currently available only through
administrator maintenance. A firmware/OEM solution is needed for the exact stock
shade plus securely isolated Wi-Fi/Bluetooth screens the user requested.

Earlier in-app connection controls are retained; they are not the stock Settings
app and must not be represented as such. Do not expand public Settings access
without the user's choice about the containment limitation.

## Downloads and storage

Wi-Fi discovery mirrors supported audio recordings, with five parallel resumable
downloads. Existing saved IDs are skipped. Queue and pinned partial-file storage
persist. The selected storage must have at least 512 MiB free to continue.
Storage selection supports an existing removable SD card in app-private directories;
it never formats the card or migrates existing audio automatically.
No guarantee is made that the entire website or every remote source supports offline.
Physical acceptance checks are required for this player's firmware.
