# Set up Shivti Go on your Android 14 player

1. Back up any recordings you need. Connect to Wi-Fi, but leave the player without a Google account or an Android screen-lock PIN during device-owner setup.
2. Enable USB debugging in Developer options. Connect the player with a data-capable USB cable and accept its debugging prompt. On a Chromebook, use [WebADB](https://app.webadb.com/) to connect and install APKs.
3. Install Shivti-Go-0.2.0.apk and your Zemer APK. Keep the built-in Recorder. Open all three apps before enabling managed mode. Sign in to Zemer if needed, test a shiur, and make a short test recording so you can grant Recorder microphone permission.
4. Open WebADB's Interactive Shell and run:

   ```sh
   dpm set-device-owner com.shivtitorah.go/.AdminReceiver
   ```

   Wait for the success response. If enrollment reports an error, stop and save the full message for troubleshooting.

5. Hold down the **SHIVTI TORAH** title and choose your private administrator PIN. Under **Private app setup**, choose the installed Zemer and Recorder. Hold the title again and select **Activate managed mode**. Activation can close the USB debugging connection.
6. Restart the player and confirm it returns to Shivti. The private menu opens only after holding the title and entering the PIN. Open each private app in turn and use Android's Home or Back control to return to Shivti. Confirm that reopening either app requires the PIN and that ordinary navigation does not expose other apps.

For optional SD storage, insert an existing writable card recognized by Android. In Shivti go to **Settings → Download storage → SD card**. New downloads go to Shivti's app directory on the card. Put the player offline and play a new download to test it. Keep the card inserted for those downloads. Internal downloads stay playable after changing the storage selection.

For updates or troubleshooting, hold the title, enter the PIN, and choose **Unlock Android for maintenance**. Re-enable debugging in Android settings if needed. Reopen Shivti and reactivate managed mode after maintenance.
