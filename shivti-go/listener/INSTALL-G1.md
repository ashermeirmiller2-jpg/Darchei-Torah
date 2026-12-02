# Shivti Torah for Android 8.1 — ordinary app

This is the regular listening edition for Android 8.1 and newer, package `com.shivtitorah.listener`. It is separate from the dedicated Shivti Go device edition.

It has no Home-screen replacement, boot receiver, device-admin receiver, device-owner enrollment, or administrator/lockdown button. Installing it as a normal app does not require a factory reset, firmware update, bootloader unlock, or removing another app.

**Compatibility is not permission to install.** The stock innioasis G1 firmware restricts additional apps. This APK targets the reported Android version, but its acceptance by firmware G1_EN-V2.20.250410 has not been confirmed. Do not modify firmware to install it when preserving the current player is the priority.

## Non-destructive installation attempt

1. Enable Developer options by tapping Build number seven times, then enable USB debugging.
2. Connect to a trusted computer with a data cable and approve the USB-debugging prompt on the player.
3. Use Android Platform Tools, or a Chrome WebUSB ADB client such as Tango, to install the APK normally. On a Chromebook, the browser method avoids needing Linux; Chromebook policy may still block USB access.
4. For command-line ADB, the command is `adb install Shivti-Torah-Android-8.1.apk`. It installs a separate package. Do not use a device-owner setup script, uninstall an existing app, reset, flash, root, or rename it to replace a preinstalled application.
5. If installation is rejected, save the exact error and stop. An older-SDK error, firmware whitelist rejection, and signature conflict have different causes. No installation error requires automatically resetting the player.

The app uses the existing Shivti catalog, background audio, favorites, and app-private offline downloads. It cannot access or import personal music files, and it leaves other apps available. Physical playback and installation on this firmware still need testing.

Community tools found during research can either patch critical boot/system partitions or rename an app to an allowed package name. The first changes firmware; the second can replace another app or its data. Neither is included in this installation path.
