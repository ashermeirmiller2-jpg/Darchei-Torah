# Shivti Go — Android 14 dedicated player

Package: com.shivtitorah.go. This is separate from the Play Store application.
Version 0.16.0 bundles its library interface inside the app. The same page displays
cached catalog metadata online and offline, starting at Featured; there is no carousel,
marketing introduction or separate Offline page. Rabbi/category/search controls use
a paginated card list. Audio and optional artwork still synchronize separately and
require sufficient device/SD storage. This is a device-specific local UI, not an exact
copy of every website feature.

Catalog network requests no longer hold the cache-file lock. Library SD scanning and
HTML construction run off the Activity thread. Completed download metadata migrates
atomically from the shared preference XML into per-recording files before removing
the legacy preference entries; audio files remain in place. Queue mirroring skips those
metadata files and uses WAL. Five continuously refilled download slots replace the
old five-item barrier. Progress/network checks and free-space checks are throttled.
Physical ANR traces and full offline playback testing remain necessary to establish
whether all reported freezes/playback stops are fixed.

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

## Actual Android panel (0.15.0, administrator opt-in)

Administrator -> Use actual Android panel applies the real stock notification shade
and native Wi-Fi/Bluetooth Settings, with developer options, USB debugging, installation,
uninstall, app controls, credential/default-app changes, VPN/tethering and user changes
restricted by device owner policy. This is normal SystemUI outside lock task; the
remaining Settings pages can be visible. No custom pairing screen is used in this mode.

Before leaving lock task, NativeAppPolicy hides known nonessential apps and all discovered
launcher packages except required Android components and input methods. PackageBlocker
checks each result; refusal, inconsistent firmware reports or a missing recovery record
abort activation and fall back to the existing strict kiosk mode. Hidden package data is
retained. Packages that were already hidden by another policy are not unhidden during
maintenance. The administrator can return to strict kiosk or restore all Shivti-hidden
packages through maintenance.

Private app access first requires the administrator PIN, unhides only the selected app,
then launches it in package-allowlisted lock task. Returning to Shivti hides it again;
this can stop that app's background playback or recording. This is a material limitation
for the private Recorder. Required Android components (including the keyboard, system
permission UI and emergency services) remain available; hiding them is unsafe.

The feature remains opt-in after an automatic update. Android-level policy verification
is not a substitute for testing Settings search, App info/Open, developer options,
default apps, reboot and every private app on the actual MP3 firmware before sharing
the player. No physical device was available during build verification.

The original DISALLOW_INSTALL_APPS restriction also blocks device-owner update sessions.
0.15.0 opens a narrowly timed installation window only after signed-APK verification,
with screen off and audio stopped. Unknown-source restrictions stay active. The
restriction is restored on installer callback, failure, package replacement, reboot
or an alarm watchdog. A locked 0.14.0 installation may need one administrator maintenance
session to accept 0.15.0: check updates on Wi-Fi and turn the screen off; no APK transfer
is required if that original updater works on the firmware.

## Downloads and storage

Wi-Fi discovery mirrors supported audio recordings, with five parallel resumable
downloads. Existing saved IDs are skipped. Queue and pinned partial-file storage
persist. The selected storage must have at least 512 MiB free to continue.
Storage selection supports an existing removable SD card in app-private directories;
it never formats the card or migrates existing audio automatically.
No guarantee is made that the entire website or every remote source supports offline.
Physical acceptance checks are required for this player's firmware.
