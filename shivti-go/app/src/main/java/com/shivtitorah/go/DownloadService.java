package com.shivtitorah.go;

import android.app.*;
import android.content.*;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

public final class DownloadService extends Service {
  private boolean owns;

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    if (owns) return START_NOT_STICKY;
    startForeground(
        DownloadEngine.SUMMARY,
        DownloadEngine.notification(this, "Shiur downloads", "Up to five shiurim at once", -1));
    owns =
        DownloadEngine.start(
            this,
            () ->
                new Handler(Looper.getMainLooper())
                    .post(
                        () -> {
                          DownloadEngine.schedule(this);
                          owns = false;
                          stopForeground(STOP_FOREGROUND_REMOVE);
                          stopSelf();
                        }));
    if (!owns) stopSelf();
    return START_NOT_STICKY;
  }

  @Override
  public void onDestroy() {
    if (owns) {
      DownloadEngine.stop();
      DownloadEngine.schedule(this);
    }
    super.onDestroy();
  }
}
