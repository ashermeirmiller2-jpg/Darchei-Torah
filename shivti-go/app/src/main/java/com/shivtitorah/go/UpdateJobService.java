package com.shivtitorah.go;

import android.app.job.*;

public final class UpdateJobService extends JobService {
  private volatile boolean stopped;

  @Override
  public boolean onStartJob(JobParameters params) {
    stopped = false;
    if (!DownloadEngine.wifi(this)) return false;
    return AppUpdater.start(
        this,
        false,
        () -> {
          if (!stopped) jobFinished(params, false);
        });
  }

  @Override
  public boolean onStopJob(JobParameters params) {
    stopped = true;
    return true;
  }
}
