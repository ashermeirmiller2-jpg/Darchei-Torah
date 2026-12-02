package com.shivtitorah.go;

import android.app.job.*;

public final class DownloadJobService extends JobService {
  private volatile boolean stopped;

  @Override
  public boolean onStartJob(JobParameters params) {
    stopped = false;
    if (!DownloadEngine.wifi(this)) {
      jobFinished(params, true);
      return true;
    }
    return DownloadEngine.start(
        this,
        () -> {
          if (!stopped) {
            boolean remaining;
            try (DownloadQueue queue = new DownloadQueue(this)) {
              remaining = queue.count()>0;
            }
            jobFinished(params, remaining);
          }
        });
  }

  @Override
  public boolean onStopJob(JobParameters params) {
    stopped = true;
    DownloadEngine.stop();
    return true;
  }
}
