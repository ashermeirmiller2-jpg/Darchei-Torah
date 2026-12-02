package com.shivtitorah.go;

import android.app.*;
import android.app.job.*;
import android.content.*;
import android.net.*;
import android.os.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.JSONObject;

final class DownloadEngine {
  static final String CHANNEL = "shiur_downloads";
  static final int SUMMARY = 900, JOB = 7411;
  private static DownloadEngine running;
  private final Context context;
  private final DownloadQueue queue;
  private final CatalogStore store;
  private final ExecutorService workers = Executors.newFixedThreadPool(5);
  private final Set<String> claimed = ConcurrentHashMap.newKeySet();
  private final Set<String> attempted = ConcurrentHashMap.newKeySet();
  private volatile boolean cancelled;

  private DownloadEngine(Context c) {
    context = c.getApplicationContext();
    queue = new DownloadQueue(context);
    store = new CatalogStore(context);
  }

  static boolean wifi(Context c) {
    ConnectivityManager cm = c.getSystemService(ConnectivityManager.class);
    NetworkCapabilities caps = cm.getNetworkCapabilities(cm.getActiveNetwork());
    return caps != null
        && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
        && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
  }

  static void channel(Context c) {
    c.getSystemService(NotificationManager.class)
        .createNotificationChannel(
            new NotificationChannel(
                CHANNEL, "Shiur downloads", NotificationManager.IMPORTANCE_LOW));
  }

  static Notification notification(Context c, String title, String text, int percent) {
    channel(c);
    Intent intent =
        new Intent(c, MainActivity.class)
            .putExtra("offline", true)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
    return new Notification.Builder(c, CHANNEL)
        .setSmallIcon(R.drawable.ic_shivti)
        .setContentTitle(title)
        .setContentText(text)
        .setContentIntent(
            PendingIntent.getActivity(
                c, 92, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE))
        .setOnlyAlertOnce(true)
        .setOngoing(true)
        .setProgress(100, Math.max(0, percent), percent < 0)
        .build();
  }

  static void schedule(Context c) {
    try (DownloadQueue q = new DownloadQueue(c)) {
      JobScheduler js = c.getSystemService(JobScheduler.class);
      if (q.count() > 0 && js.getPendingJob(JOB) == null)
        js.schedule(
            new JobInfo.Builder(JOB, new ComponentName(c, DownloadJobService.class))
                .setRequiredNetwork(
                    new NetworkRequest.Builder()
                        .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                        .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                        .build())
                .setPersisted(true)
                .setMinimumLatency(30000)
                .setBackoffCriteria(30000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                .build());
      if (js.getPendingJob(JOB + 1) == null)
        js.schedule(
            new JobInfo.Builder(JOB + 1, new ComponentName(c, DownloadJobService.class))
                .setRequiredNetwork(
                    new NetworkRequest.Builder()
                        .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                        .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                        .build())
                .setPersisted(true)
                .setPeriodic(15 * 60 * 1000L)
                .build());
    }
  }

  private static final ExecutorService starts = Executors.newSingleThreadExecutor();

  static void kick(Context c) {
    Context app = c.getApplicationContext();
    starts.execute(() -> kickBackground(app));
  }

  private static void kickBackground(Context c) {
    schedule(c);
    if (wifi(c))
      try {
        c.startForegroundService(new Intent(c, DownloadService.class));
      } catch (RuntimeException unavailable) {
        /* Scheduled job owns the retry. */
      }
  }

  static synchronized boolean start(Context c, Runnable done) {
    if (running != null) return false;
    DownloadEngine engine = new DownloadEngine(c);
    running = engine;
    new Thread(
            () -> {
              try {
                engine.run();
              } finally {
                engine.workers.shutdownNow();
                engine.queue.close();
                synchronized (DownloadEngine.class) {
                  if (running == engine) running = null;
                }
                done.run();
              }
            },
            "shivti-downloads")
        .start();
    return true;
  }

  static synchronized void stop() {
    if (running != null) {
      running.cancelled = true;
      running.workers.shutdown();
    }
  }

  private void run() {
    try {
      long last = store.prefs.getLong("mirror_scan", 0), now = System.currentTimeMillis();
      if (wifi(context) && (now < last || now - last >= 60000)) {
        try {
          List<Recording> records =
              CatalogStore.recordings(store.refresh().optJSONArray("recordings"));
          queue.mirror(records, store);
          store.cachePublicShell();
          store
              .prefs
              .edit()
              .putLong("mirror_scan", now)
              .putInt("mirror_total", records.size())
              .apply();
        } catch (Exception unavailable) {
          /* Existing transfers still run; periodic job retries discovery. */
        }
      }
      while (!cancelled && wifi(context)) {
        List<DownloadQueue.Item> batch = new ArrayList<>();
        for (DownloadQueue.Item item : queue.items()) if (attempted.add(item.url)) batch.add(item);
        if (batch.isEmpty()) break;
        batch.sort(Comparator.comparing(i -> i.url.startsWith("mirror:")));
        try {
          if (store.downloadDirectory().getUsableSpace() < 512L * 1024 * 1024) {
            queue.waiting(batch.get(0), "Storage nearly full · select an SD card or free space");
            break;
          }
        } catch (IOException unavailable) {
          queue.waiting(batch.get(0), unavailable.getMessage());
          break;
        }

        CompletionService<Void> completed = new ExecutorCompletionService<>(workers);
        int next = 0, inFlight = 0;
        while ((next < batch.size() || inFlight > 0) && !cancelled && wifi(context)) {
          while (next < batch.size() && inFlight < 5 && !cancelled) {
            DownloadQueue.Item item = batch.get(next++);
            completed.submit(
                () -> {
                  transfer(item);
                  return null;
                });
            inFlight++;
          }
          try {
            completed.take().get();
          } catch (Exception ignored) {
          }
          inFlight--;
          try {
            if (store.downloadDirectory().getUsableSpace() < 512L * 1024 * 1024) break;
          } catch (IOException missing) {
            break;
          }
        }
      }
    } finally {
      workers.shutdownNow();
      try {
        while (!workers.awaitTermination(1, TimeUnit.SECONDS)) {}
      } catch (InterruptedException interrupted) {
        Thread.currentThread().interrupt();
      }
    }
  }

  private void transfer(DownloadQueue.Item item) {
    String id = null;
    boolean ownsId = false;
    int notificationId = 2000 + (item.url.hashCode() & 0x3fffffff);
    NotificationManager notifications = context.getSystemService(NotificationManager.class);
    try {
      if (cancelled || !wifi(context)) throw new IOException("Waiting for Wi-Fi");
      Recording recording;
      if (!item.metadata.isEmpty()) recording = new Recording(new JSONObject(item.metadata));
      else {
        List<Recording> records =
            CatalogStore.recordings(store.cached().optJSONArray("recordings"));
        try {
          recording = DownloadRequest.resolve(item.url, records);
        } catch (IllegalArgumentException missing) {
          records = CatalogStore.recordings(store.refresh().optJSONArray("recordings"));
          recording = DownloadRequest.resolve(item.url, records);
        }
      }
      id = recording.id;
      ownsId = claimed.add(id);
      if (!ownsId) {
        queue.waiting(item, "Already downloading this shiur");
        return;
      }
      File directory =
          item.directory.isEmpty()
              ? store.downloadDirectory()
              : store.existingDownloadDirectory(item.directory);
      if (store.audioFile(recording).isFile()) {
        queue.remove(item.url);
        return;
      }
      if (directory.getUsableSpace() < 512L * 1024 * 1024)
        throw new IOException("Storage nearly full");
      queue.prepare(item, recording, directory.getAbsolutePath());
      long[] last = {0};
      store.resumeDownload(
          recording,
          directory,
          (current, total) -> {
            if (cancelled || Thread.currentThread().isInterrupted())
              throw new InterruptedIOException("Download paused.");

            long now = SystemClock.elapsedRealtime();
            if (now - last[0] >= 2000 || current == total) {
              if (!wifi(context)) throw new IOException("Waiting for Wi-Fi");
              last[0] = now;
              queue.progress(item, current, total);
              int percent = total > 0 ? (int) Math.min(100, current * 100 / total) : -1;
              notifications.notify(
                  notificationId,
                  notification(
                      context,
                      item.title,
                      percent < 0 ? "Downloading…" : percent + "% downloaded",
                      percent));
            }
          });
      queue.remove(item.url);
      notifications.cancel(notificationId);
      // Artwork is optional and can be filled in later.
      if (!cancelled && wifi(context)) store.saveCover(recording);
    } catch (Exception failure) {
      String error = !wifi(context) ? "Waiting for Wi-Fi" : failure.getMessage();
      queue.waiting(item, error);
      if (!item.url.startsWith("mirror:"))
        notifications.notify(
            notificationId,
            notification(context, item.title, error == null ? "Waiting to retry" : error, -1));
    } finally {
      if (ownsId) claimed.remove(id);
    }
  }
}
