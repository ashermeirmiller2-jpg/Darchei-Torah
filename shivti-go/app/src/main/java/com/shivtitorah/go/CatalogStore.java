package com.shivtitorah.go;

import android.content.Context;
import android.content.SharedPreferences;
import android.media.MediaMetadataRetriever;
import android.os.Environment;
import android.util.AtomicFile;
import java.io.*;
import java.net.URL;
import java.util.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

final class CatalogStore {
  static final String API = "https://darchei-torah.onrender.com";
  private static final Object CATALOG_LOCK = new Object();
  private final Context context;
  private final AtomicFile cache;
  final SharedPreferences prefs;

  CatalogStore(Context context) {
    this.context = context.getApplicationContext();
    cache = new AtomicFile(new File(context.getFilesDir(), "catalog.json"));
    prefs = context.getSharedPreferences("listening", Context.MODE_PRIVATE);
  }

  JSONObject cached() {
    synchronized (CATALOG_LOCK) {
      try (InputStream in = cache.openRead()) {
        return new JSONObject(
            new String(readLimited(in, 32 * 1024 * 1024), java.nio.charset.StandardCharsets.UTF_8));
      } catch (Exception e) {
        return new JSONObject();
      }
    }
  }

  JSONObject refresh() throws Exception {
    {
      HttpsURLConnection connection = connect(API + "/api/home");
      byte[] bytes;
      try (InputStream in = connection.getInputStream()) {
        bytes = readLimited(in, 32 * 1024 * 1024);
      } finally {
        connection.disconnect();
      }
      JSONObject payload =
          new JSONObject(new String(bytes, java.nio.charset.StandardCharsets.UTF_8));
      if (payload.optJSONArray("recordings") == null)
        throw new IOException("The shiur library is temporarily unavailable.");
      synchronized (CATALOG_LOCK) {
        FileOutputStream out = cache.startWrite();
        try {
          out.write(bytes);
          cache.finishWrite(out);
        } catch (Exception e) {
          cache.failWrite(out);
          throw e;
        }
      }
      return payload;
    }
  }

  static List<Recording> recordings(JSONArray array) {
    List<Recording> result = new ArrayList<>();
    Set<String> ids = new HashSet<>();
    if (array != null)
      for (int i = 0; i < array.length(); i++) {
        try {
          Recording r = new Recording(array.getJSONObject(i));
          if (ids.add(r.id)) result.add(r);
        } catch (Exception ignored) {
        }
      }
    return result;
  }

  Set<String> favorites() {
    return new HashSet<>(prefs.getStringSet("favorites", Collections.emptySet()));
  }

  void toggleFavorite(Recording r) {
    Set<String> ids = favorites();
    if (!ids.add(r.id)) ids.remove(r.id);
    prefs.edit().putStringSet("favorites", ids).apply();
  }

  private File internalAudio() {
    return new File(context.getFilesDir(), "audio");
  }

  private List<File> cardAudio(boolean writable) {
    List<File> directories = new ArrayList<>();
    for (File directory : context.getExternalFilesDirs(null)) {
      if (directory == null || !Environment.isExternalStorageRemovable(directory)) continue;
      String state = Environment.getExternalStorageState(directory);
      if (Environment.MEDIA_MOUNTED.equals(state)
          || (!writable && Environment.MEDIA_MOUNTED_READ_ONLY.equals(state))) {
        directories.add(new File(directory, "audio"));
      }
    }
    return directories;
  }

  boolean prefersCard() {
    return prefs.getBoolean("sd_downloads", false);
  }

  long cardFree() {
    List<File> c = cardAudio(true);
    return c.isEmpty() ? 0 : c.get(0).getParentFile().getUsableSpace();
  }

  boolean hasWritableCard() {
    return !cardAudio(true).isEmpty();
  }

  void preferCard(boolean useCard) {
    prefs.edit().putBoolean("sd_downloads", useCard).apply();
  }

  private File audioIn(File directory, Recording r) {
    return new File(directory, r.fileKey() + ".audio");
  }

  File audioFile(Recording r) {
    File internal = audioIn(internalAudio(), r);
    if (internal.isFile()) return internal;
    for (File directory : cardAudio(false)) {
      File candidate = audioIn(directory, r);
      if (candidate.isFile()) return candidate;
    }
    return internal;
  }

  File downloadDirectory() throws IOException {
    File directory = internalAudio();
    if (prefersCard()) {
      List<File> cards = cardAudio(true);
      if (cards.isEmpty()) throw new IOException("Insert your SD card to resume.");
      directory = cards.get(0);
    }
    if (!directory.isDirectory() && !directory.mkdirs() && !directory.isDirectory())
      throw new IOException("Download storage is unavailable.");
    return directory;
  }

  File existingDownloadDirectory(String path) throws IOException {
    List<File> available = new ArrayList<>(cardAudio(true));
    available.add(internalAudio());
    for (File directory : available)
      if (directory.getCanonicalPath().equals(new File(path).getCanonicalPath())) {
        if (!directory.isDirectory() && !directory.mkdirs() && !directory.isDirectory())
          throw new IOException("Download storage is unavailable.");
        return directory;
      }
    throw new IOException("Insert the original SD card to resume.");
  }

  void download(Recording r) throws Exception {
    resumeDownload(r, downloadDirectory(), (current, total) -> {});
  }

  void resumeDownload(Recording r, File directory, ResumableDownload.Progress progress)
      throws Exception {
    File target = audioIn(directory, r);
    if (!target.isFile()) {
      File temporary = new File(target.getPath() + ".part");
      new ResumableDownload().transfer(r.url, temporary, progress);
      MediaMetadataRetriever metadata = new MediaMetadataRetriever();
      try {
        metadata.setDataSource(temporary.getAbsolutePath());
        String duration = metadata.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
        if (duration == null || Long.parseLong(duration) <= 0)
          throw new IOException("This source did not provide playable audio.");
      } catch (Exception invalid) {
        temporary.delete();
        new File(temporary.getPath() + ".resume").delete();
        throw new IOException("The audio source could not be decoded. Waiting to retry.", invalid);
      } finally {
        try {
          metadata.release();
        } catch (Exception ignored) {
        }
      }
      if (!temporary.renameTo(target)) throw new IOException("Unable to finish saving the shiur.");
      new File(temporary.getPath() + ".resume").delete();
    }
    saveDownloadMetadata(r);
    prefs.edit().putString("latest_saved", r.id).apply();
  }

  private static final Object METADATA_LOCK = new Object();

  private File metadataDirectory() {
    File dir = new File(context.getFilesDir(), "saved-recordings");
    dir.mkdirs();
    return dir;
  }

  private void saveDownloadMetadata(Recording r) throws IOException {
    synchronized (METADATA_LOCK) {
      AtomicFile file = new AtomicFile(new File(metadataDirectory(), r.fileKey() + ".json"));
      FileOutputStream out = file.startWrite();
      try {
        out.write(r.json.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
        file.finishWrite(out);
      } catch (Exception error) {
        file.failWrite(out);
        throw new IOException("Could not save shiur metadata", error);
      }
    }
  }

  Set<String> savedKeys() {
    migrateDownloadMetadata();
    Set<String> result = new HashSet<>();
    File[] files = metadataDirectory().listFiles();
    if (files != null)
      for (File f : files)
        if (f.getName().endsWith(".json"))
          result.add("download_" + f.getName().substring(0, f.getName().length() - 5));
    return result;
  }

  private void migrateDownloadMetadata() {
    synchronized (METADATA_LOCK) {
      SharedPreferences.Editor edit = prefs.edit();
      boolean changed = false;
      for (Map.Entry<String, ?> entry : prefs.getAll().entrySet())
        if (entry.getKey().startsWith("download_")) {
          try {
            saveDownloadMetadata(new Recording(new JSONObject((String) entry.getValue())));
            edit.remove(entry.getKey());
            changed = true;
          } catch (Exception ignored) {
          }
        }
      if (changed) edit.commit();
    }
  }

  List<Recording> downloads() {
    migrateDownloadMetadata();
    List<Recording> result = new ArrayList<>();
    synchronized (METADATA_LOCK) {
      File[] files = metadataDirectory().listFiles();
      if (files != null)
        for (File f : files)
          if (f.getName().endsWith(".json")) {
            try (InputStream in = new FileInputStream(f)) {
              Recording r =
                  new Recording(
                      new JSONObject(
                          new String(
                              readLimited(in, 1024 * 1024),
                              java.nio.charset.StandardCharsets.UTF_8)));
              if (audioFile(r).isFile()) result.add(r);
            } catch (Exception ignored) {
            }
          }
    }
    result.sort(Comparator.comparing(r -> r.title));
    return result;
  }

  File coverFile(Recording r) {
    return new File(new File(context.getFilesDir(), "covers"), r.fileKey() + ".image");
  }

  String storageLabel(Recording r) {
    return audioFile(r)
            .getAbsolutePath()
            .startsWith(context.getFilesDir().getAbsolutePath() + File.separator)
        ? "Device"
        : "SD card";
  }

  void saveCover(Recording r) {
    File target = coverFile(r);
    if (target.isFile()) return;
    String url = r.json.optString("coverUrl", r.json.optString("rabbiPhotoUrl"));
    if (url.startsWith("/api/")) url = API + url;
    HttpsURLConnection connection = null;
    File temporary = new File(target.getPath() + ".part");
    try {
      if (!target.getParentFile().isDirectory() && !target.getParentFile().mkdirs()) return;
      connection = connect(url);
      connection.setReadTimeout(5000);
      String type = connection.getContentType();
      if (type == null || !type.toLowerCase(Locale.ROOT).startsWith("image/")) return;
      byte[] bytes;
      try (InputStream in = connection.getInputStream()) {
        bytes = readLimited(in, 3 * 1024 * 1024);
      }
      try (OutputStream out = new FileOutputStream(temporary)) {
        out.write(bytes);
      }
      temporary.renameTo(target);
    } catch (Exception ignored) {
      // Artwork failure never discards a completed audio download.
    } finally {
      if (connection != null) connection.disconnect();
      temporary.delete();
    }
  }

  File shellFile() {
    return new File(context.getFilesDir(), "public-home.html");
  }

  void cachePublicShell() {
    File f = shellFile();
    if (f.isFile() && System.currentTimeMillis() - f.lastModified() < 86400000L) return;
    HttpsURLConnection c = null;
    try {
      c = (HttpsURLConnection) new URL("https://shivtitorah.com/").openConnection();
      c.setInstanceFollowRedirects(false);
      c.setConnectTimeout(5000);
      c.setReadTimeout(7000);
      if (c.getResponseCode() != 200
          || c.getContentType() == null
          || !c.getContentType().contains("text/html")) return;
      byte[] data;
      try (InputStream in = c.getInputStream()) {
        data = readLimited(in, 2 * 1024 * 1024);
      }
      File tmp = new File(f.getPath() + ".tmp");
      try (FileOutputStream out = new FileOutputStream(tmp)) {
        out.write(data);
      }
      tmp.renameTo(f);
    } catch (IOException ignored) {
    } finally {
      if (c != null) c.disconnect();
    }
  }

  void deleteDownload(Recording r) {
    if (audioFile(r).delete()) {
      new File(metadataDirectory(), r.fileKey() + ".json").delete();
      prefs.edit().remove("download_" + r.fileKey()).apply();
    }
  }

  static HttpsURLConnection connect(String address) throws IOException {
    for (int redirects = 0; redirects < 6; redirects++) {
      if (!Recording.isAudioUrl(address))
        throw new IOException("Only secure Shivti catalog connections are allowed.");
      HttpsURLConnection c = (HttpsURLConnection) new URL(address).openConnection();
      c.setInstanceFollowRedirects(false);
      c.setConnectTimeout(15000);
      c.setReadTimeout(45000);
      c.setRequestProperty("User-Agent", "ShivtiGo/0.1");
      int status = c.getResponseCode();
      if (status >= 300 && status < 400) {
        String location = c.getHeaderField("Location");
        c.disconnect();
        if (location == null) throw new IOException("Missing recording location.");
        address = new URL(new URL(address), location).toString();
        continue;
      }
      if (status < 200 || status >= 300) {
        c.disconnect();
        throw new IOException("Shivti is temporarily unavailable (" + status + "). Please retry.");
      }
      return c;
    }
    throw new IOException("Too many redirects.");
  }

  private static byte[] readLimited(InputStream in, int max) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] buffer = new byte[16384];
    int n;
    while ((n = in.read(buffer)) != -1) {
      if (out.size() + n > max) throw new IOException("Catalog too large.");
      out.write(buffer, 0, n);
    }
    return out.toByteArray();
  }
}
