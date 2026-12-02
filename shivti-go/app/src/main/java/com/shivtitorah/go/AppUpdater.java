package com.shivtitorah.go;

import android.app.*;
import android.app.admin.DevicePolicyManager;
import android.app.job.*;
import android.content.*;
import android.content.pm.*;
import android.media.AudioManager;
import android.net.*;
import android.os.*;
import java.io.*;
import java.net.URL;
import java.security.MessageDigest;
import java.util.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

final class AppUpdater {
  private static final int JOB = 7415;
  private static final String CERT =
      "292b18fb42ab6b598c184703b9448d12fee58122a566ebefb28c0e311abe5521";
  private static boolean running;

  static void schedule(Context c) {
    JobScheduler jobs = c.getSystemService(JobScheduler.class);
    if (jobs.getPendingJob(JOB) == null)
      jobs.schedule(
          new JobInfo.Builder(JOB, new ComponentName(c, UpdateJobService.class))
              .setRequiredNetwork(
                  new NetworkRequest.Builder()
                      .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                      .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                      .build())
              .setPersisted(true)
              .setPeriodic(15 * 60 * 1000L)
              .build());
  }

  static synchronized boolean start(Context c, boolean force, Runnable done) {
    if (running) return false;
    running = true;
    new Thread(
            () -> {
              try {
                check(c.getApplicationContext(), force);
              } finally {
                synchronized (AppUpdater.class) {
                  running = false;
                }
                done.run();
              }
            },
            "shivti-updater")
        .start();
    return true;
  }

  static void kick(Context c) {
    schedule(c);
    if (DownloadEngine.wifi(c)) start(c, false, () -> {});
  }

  private static SharedPreferences prefs(Context c) {
    return c.getSharedPreferences("updates", Context.MODE_PRIVATE);
  }

  static String status(Context c) {
    return prefs(c).getString("status", "Automatic updates are enabled on Wi-Fi.");
  }

  private static HttpsURLConnection connect(String url) throws IOException {
    if (!UpdateRelease.trusted(url)) throw new IOException("Untrusted update URL.");
    HttpsURLConnection c = (HttpsURLConnection) new URL(url).openConnection();
    c.setInstanceFollowRedirects(false);
    c.setConnectTimeout(10000);
    c.setReadTimeout(20000);
    c.setRequestProperty("Accept-Encoding", "identity");
    c.setRequestProperty("Cache-Control", "no-cache");
    if (c.getResponseCode() != 200) {
      int status = c.getResponseCode();
      c.disconnect();
      throw new IOException("Update server returned " + status);
    }
    return c;
  }

  private static byte[] read(InputStream in, int max) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] b = new byte[16384];
    int n;
    while ((n = in.read(b)) != -1) {
      if (out.size() + n > max) throw new IOException("Update response is too large.");
      out.write(b, 0, n);
    }
    return out.toByteArray();
  }

  static String hex(byte[] bytes) {
    StringBuilder s = new StringBuilder();
    for (byte b : bytes)
      s.append(Character.forDigit((b & 255) >>> 4, 16)).append(Character.forDigit(b & 15, 16));
    return s.toString();
  }

  static String digest(File f) throws Exception {
    MessageDigest md = MessageDigest.getInstance("SHA-256");
    try (InputStream in = new FileInputStream(f)) {
      byte[] b = new byte[32768];
      int n;
      while ((n = in.read(b)) != -1) md.update(b, 0, n);
    }
    return hex(md.digest());
  }

  private static void verify(Context c, File f, UpdateRelease r) throws Exception {
    if (f.length() != r.bytes || !digest(f).equals(r.sha256))
      throw new IOException("Update checksum did not match.");
    PackageInfo apk =
        c.getPackageManager()
            .getPackageArchiveInfo(f.getAbsolutePath(), PackageManager.GET_SIGNING_CERTIFICATES);
    if (apk == null
        || !c.getPackageName().equals(apk.packageName)
        || apk.getLongVersionCode() != r.version
        || apk.signingInfo == null)
      throw new IOException("Update package or version did not match.");
    android.content.pm.Signature[] signatures = apk.signingInfo.getApkContentsSigners();
    if (signatures.length != 1
        || !CERT.equals(
            hex(MessageDigest.getInstance("SHA-256").digest(signatures[0].toByteArray()))))
      throw new IOException("Update is not signed by Shivti.");
  }

  private static void check(Context c, boolean force) {
    SharedPreferences p = prefs(c);
    if (!c.getSystemService(DevicePolicyManager.class).isDeviceOwnerApp(c.getPackageName())) {
      p.edit()
          .putString("status", "Automatic installation requires Shivti device-owner setup.")
          .apply();
      return;
    }
    if (!DownloadEngine.wifi(c)) return;
    File ready = new File(c.getFilesDir(), "shivti-update.apk"),
        partial = new File(ready + ".part");
    try {
      UpdateRelease release = null;
      String pending = p.getString("pending", "");
      if (!pending.isEmpty())
        try {
          UpdateRelease saved = new UpdateRelease(new JSONObject(pending));
          if (saved.version > BuildConfig.VERSION_CODE && ready.isFile()) release = saved;
          else {
            p.edit().remove("pending").apply();
            ready.delete();
          }
        } catch (Exception invalid) {
          p.edit().remove("pending").apply();
          ready.delete();
        }
      long now = System.currentTimeMillis(), last = p.getLong("checked", 0);
      if (release == null) {
        if (!force && now >= last && now - last < 60 * 1000L) return;
        HttpsURLConnection feed = connect(UpdateRelease.ROOT + "latest.json");
        JSONObject json;
        try (InputStream in = feed.getInputStream()) {
          json =
              new JSONObject(new String(read(in, 65536), java.nio.charset.StandardCharsets.UTF_8));
        } finally {
          feed.disconnect();
        }
        release = new UpdateRelease(json);
        if (release.version <= BuildConfig.VERSION_CODE) {
          p.edit()
              .putLong("checked", now)
              .putString("status", "Up to date · " + BuildConfig.VERSION_NAME)
              .apply();
          return;
        }
        if (ready.getParentFile().getUsableSpace() < release.bytes * 3 + 64L * 1024 * 1024)
          throw new IOException("Free space is needed for the app update.");
        p.edit().putString("status", "Downloading Shivti update…").apply();
        HttpsURLConnection download = connect(release.url);
        long length = download.getContentLengthLong();
        if (length >= 0 && length != release.bytes) {
          download.disconnect();
          throw new IOException("Incorrect update length.");
        }
        try (InputStream in = download.getInputStream();
            FileOutputStream out = new FileOutputStream(partial)) {
          byte[] b = new byte[32768];
          long count = 0;
          int n;
          while ((n = in.read(b)) != -1) {
            if (Thread.currentThread().isInterrupted() || !DownloadEngine.wifi(c))
              throw new IOException("Update paused until Wi-Fi returns.");
            count += n;
            if (count > release.bytes) throw new IOException("Update is larger than expected.");
            out.write(b, 0, n);
          }
          out.getFD().sync();
        } finally {
          download.disconnect();
        }
        verify(c, partial, release);
        if (!partial.renameTo(ready)) throw new IOException("Could not save app update.");
        p.edit().putString("pending", json.toString()).putLong("checked", now).commit();
      }
      verify(c, ready, release);
      if (c.getSystemService(PowerManager.class).isInteractive()
          || PlaybackService.updatingAudio
          || c.getSystemService(AudioManager.class).isMusicActive()) {
        p.edit()
            .putString("status", "Update ready · installs when screen is off and audio is stopped.")
            .apply();
        return;
      }
      int existing = p.getInt("session", -1);
      PackageInstaller installer = c.getPackageManager().getPackageInstaller();
      if (existing != -1 && installer.getSessionInfo(existing) != null) {
        long committed = p.getLong("committed", 0);
        if (now >= committed && now - committed < 30 * 60 * 1000L) return;
        installer.abandonSession(existing);
        p.edit().remove("session").apply();
      }
      PackageInstaller.SessionParams params =
          new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
      params.setAppPackageName(c.getPackageName());
      params.setSize(ready.length());
      if (Build.VERSION.SDK_INT >= 31)
        params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
      UpdateInstallPolicy.allow(c);
      int id = installer.createSession(params);
      try (PackageInstaller.Session session = installer.openSession(id)) {
        try (InputStream in = new FileInputStream(ready);
            OutputStream out = session.openWrite("base.apk", 0, ready.length())) {
          byte[] b = new byte[32768];
          int n;
          while ((n = in.read(b)) != -1) out.write(b, 0, n);
          session.fsync(out);
        }
        Intent result =
            new Intent(c, UpdateResultReceiver.class)
                .setAction(c.getPackageName() + ".UPDATE_RESULT");
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
        p.edit()
            .putInt("session", id)
            .putLong("committed", now)
            .putString("status", "Installing Shivti update…")
            .commit();
        session.commit(PendingIntent.getBroadcast(c, id, result, flags).getIntentSender());
      } catch (Exception installFailed) {
        try {
          installer.abandonSession(id);
        } catch (Exception ignored) {
        }
        throw installFailed;
      }
    } catch (Exception failure) {
      UpdateInstallPolicy.restore(c);
      p.edit().putString("status", "Update will retry: " + failure.getMessage()).apply();
    } finally {
      partial.delete();
    }
  }
}
