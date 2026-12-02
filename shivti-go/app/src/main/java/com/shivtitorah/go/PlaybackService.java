package com.shivtitorah.go;

import android.app.*;
import android.content.*;
import android.media.*;
import android.media.session.*;
import android.os.*;
import java.io.File;
import java.util.*;

public final class PlaybackService extends Service {
  static volatile boolean updatingAudio;
  private static final String CHANNEL = "shiur_playback";

  final class LocalBinder extends Binder {
    PlaybackService service() {
      return PlaybackService.this;
    }
  }

  private final LocalBinder binder = new LocalBinder();
  private MediaPlayer player;
  private MediaSession session;
  private AudioManager audio;
  private AudioFocusRequest focus;
  private CatalogStore store;
  private final Handler handler = new Handler(Looper.getMainLooper());
  Recording active;
  boolean prepared, loading;
  String lastError = "";
  private float speed = 1f;
  private boolean resumeOnFocus;
  private List<Recording> queue = new ArrayList<>();
  private long sleepAt;
  private final Runnable ticker =
      new Runnable() {
        @Override
        public void run() {
          save();
          if (sleepAt > 0 && SystemClock.elapsedRealtime() >= sleepAt) {
            sleepAt = 0;
            pause();
          }
          handler.postDelayed(this, 5000);
        }
      };
  private final BroadcastReceiver noisy =
      new BroadcastReceiver() {
        @Override
        public void onReceive(Context c, Intent i) {
          if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(i.getAction())) pause();
        }
      };

  @Override
  public void onCreate() {
    super.onCreate();
    store = new CatalogStore(this);
    try {
      String previous = store.prefs.getString("active_recording", "");
      if (!previous.isEmpty()) active = new Recording(new org.json.JSONObject(previous));
    } catch (Exception ignored) {
    }
    audio = getSystemService(AudioManager.class);
    getSystemService(NotificationManager.class)
        .createNotificationChannel(
            new NotificationChannel(CHANNEL, "Shiur playback", NotificationManager.IMPORTANCE_LOW));
    AudioAttributes attributes =
        new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build();
    focus =
        new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(attributes)
            .setOnAudioFocusChangeListener(
                change -> {
                  if (change == AudioManager.AUDIOFOCUS_GAIN && resumeOnFocus) {
                    resumeOnFocus = false;
                    resume();
                  } else if (change == AudioManager.AUDIOFOCUS_LOSS
                      || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                    boolean wasPlaying = isPlaying();
                    pause();
                    resumeOnFocus = change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT && wasPlaying;
                  }
                })
            .build();
    session = new MediaSession(this, "Shivti Torah");
    session.setCallback(
        new MediaSession.Callback() {
          @Override
          public void onPlay() {
            resume();
          }

          @Override
          public void onPause() {
            pause();
          }

          @Override
          public void onStop() {
            pause();
          }

          @Override
          public void onSeekTo(long pos) {
            seek((int) pos);
          }

          @Override
          public void onSkipToNext() {
            next(1);
          }

          @Override
          public void onSkipToPrevious() {
            next(-1);
          }

          @Override
          public void onFastForward() {
            skip(30_000);
          }

          @Override
          public void onRewind() {
            skip(-30_000);
          }
        });
    if (Build.VERSION.SDK_INT >= 33)
      registerReceiver(
          noisy,
          new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
          Context.RECEIVER_NOT_EXPORTED);
    else registerReceiver(noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
    handler.post(ticker);
  }

  @Override
  public IBinder onBind(Intent intent) {
    return binder;
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    if (intent == null && active != null && store.prefs.getBoolean("audio_was_playing", false))
      play(active);
    if (intent != null) {
      String action = intent.getAction();
      if ("PAUSE".equals(action)) pause();
      else if ("PLAY".equals(action)) resume();
      else if ("NEXT".equals(action)) next(1);
    }
    return updatingAudio ? START_STICKY : START_NOT_STICKY;
  }

  void setQueue(List<Recording> recordings) {
    queue = new ArrayList<>(recordings);
  }

  void play(Recording recording) {
    if (active != null && active.id.equals(recording.id) && prepared) {
      resume();
      return;
    }
    save();
    releasePlayer();
    active = recording;
    store
        .prefs
        .edit()
        .putString("active_recording", recording.json.toString())
        .putBoolean("audio_was_playing", true)
        .apply();
    lastError = "";
    loading = true;
    updatingAudio = true;
    startForegroundService(new Intent(this, PlaybackService.class));
    startForeground(1, notification());
    player = new MediaPlayer();
    player.setAudioAttributes(
        new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build());
    player.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
    player.setOnPreparedListener(
        p -> {
          prepared = true;
          loading = false;
          int position = store.prefs.getInt("position_" + active.fileKey(), 0);
          if (position > 0 && position < p.getDuration() - 10_000) p.seekTo(position);
          resume();
        });
    player.setOnCompletionListener(
        p -> {
          store.prefs.edit().remove("position_" + active.fileKey()).apply();
          next(1);
        });
    player.setOnErrorListener(
        (p, what, extra) -> {
          lastError = "This shiur could not play. Check Wi-Fi, then tap Play to retry.";
          releasePlayer();
          stopForeground(STOP_FOREGROUND_REMOVE);
          session.setActive(false);
          audio.abandonAudioFocusRequest(focus);
          return true;
        });
    try {
      File local = store.audioFile(recording);
      if (local.isFile()) {
        try (java.io.FileInputStream in = new java.io.FileInputStream(local)) {
          player.setDataSource(in.getFD());
        }
      } else player.setDataSource(recording.url);
      player.prepareAsync();
    } catch (Exception e) {
      lastError = "Unable to open this recording. Please retry.";
      releasePlayer();
      stopForeground(STOP_FOREGROUND_REMOVE);
    }
    updateSession();
  }

  void resume() {
    resumeOnFocus = false;
    if (!prepared) {
      if (active != null && !loading) play(active);
      return;
    }
    if (audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
      lastError = "Audio is busy. Please try again.";
      return;
    }
    try {
      startForegroundService(new Intent(this, PlaybackService.class));
      startForeground(1, notification());
      player.start();
      player.setPlaybackParams(new PlaybackParams().setSpeed(speed).setPitch(1f));
      session.setActive(true);
      lastError = "";
      updateSession();
    } catch (RuntimeException e) {
      lastError = "Playback could not resume. Please retry.";
    }
  }

  void pause() {
    resumeOnFocus = false;
    if (isPlaying()) player.pause();
    save();
    audio.abandonAudioFocusRequest(focus);
    updateSession();
    stopForeground(STOP_FOREGROUND_DETACH);
  }

  void next(int direction) {
    if (active == null) return;
    int index = -1;
    for (int i = 0; i < queue.size(); i++)
      if (queue.get(i).id.equals(active.id)) {
        index = i;
        break;
      }
    int next = index + direction;
    if (index >= 0 && next >= 0 && next < queue.size()) play(queue.get(next));
    else pause();
  }

  void seek(int millis) {
    if (prepared) {
      player.seekTo(Math.max(0, Math.min(millis, Math.max(0, player.getDuration() - 500))));
      save();
      updateSession();
    }
  }

  void skip(int millis) {
    seek(position() + millis);
  }

  boolean isPlaying() {
    try {
      return prepared && player != null && player.isPlaying();
    } catch (RuntimeException e) {
      return false;
    }
  }

  int position() {
    try {
      return prepared ? player.getCurrentPosition() : 0;
    } catch (RuntimeException e) {
      return 0;
    }
  }

  int duration() {
    try {
      return prepared ? Math.max(0, player.getDuration()) : 0;
    } catch (RuntimeException e) {
      return 0;
    }
  }

  float speed() {
    return speed;
  }

  void changeSpeed() {
    speed = speed >= 2f ? 0.75f : speed + 0.25f;
    if (prepared) {
      boolean playing = isPlaying();
      player.setPlaybackParams(new PlaybackParams().setSpeed(speed).setPitch(1f));
      if (!playing) player.pause();
    }
    updateSession();
  }

  void setSleepMinutes(int minutes) {
    sleepAt = minutes == 0 ? 0 : SystemClock.elapsedRealtime() + minutes * 60_000L;
  }

  long sleepMinutes() {
    return sleepAt == 0
        ? 0
        : Math.max(1, (sleepAt - SystemClock.elapsedRealtime() + 59_999) / 60_000);
  }

  private void save() {
    if (prepared && active != null)
      store.prefs.edit().putInt("position_" + active.fileKey(), position()).apply();
  }

  private void releasePlayer() {
    updatingAudio = false;
    prepared = false;
    loading = false;
    if (player != null) {
      player.release();
      player = null;
    }
  }

  private void updateSession() {
    updatingAudio = loading || isPlaying();
    store.prefs.edit().putBoolean("audio_was_playing", updatingAudio).apply();
    if (active == null) return;
    session.setMetadata(
        new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, active.title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, active.rabbi)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, duration())
            .build());
    session.setPlaybackState(
        new PlaybackState.Builder()
            .setActions(
                PlaybackState.ACTION_PLAY
                    | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_SEEK_TO
                    | PlaybackState.ACTION_SKIP_TO_NEXT
                    | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                    | PlaybackState.ACTION_FAST_FORWARD
                    | PlaybackState.ACTION_REWIND)
            .setState(
                loading
                    ? PlaybackState.STATE_BUFFERING
                    : isPlaying() ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                position(),
                speed)
            .build());
    getSystemService(NotificationManager.class).notify(1, notification());
  }

  private Notification notification() {
    Intent open = new Intent(this, MainActivity.class);
    PendingIntent content =
        PendingIntent.getActivity(
            this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    PendingIntent toggle =
        PendingIntent.getService(
            this,
            1,
            new Intent(this, PlaybackService.class).setAction(isPlaying() ? "PAUSE" : "PLAY"),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    return new Notification.Builder(this, CHANNEL)
        .setSmallIcon(com.shivtitorah.go.R.drawable.ic_shivti)
        .setContentTitle(active == null ? "Shivti Torah" : active.title)
        .setContentText(loading ? "Loading shiur…" : active == null ? "" : active.rabbi)
        .setContentIntent(content)
        .setOnlyAlertOnce(true)
        .setOngoing(isPlaying() || loading)
        .addAction(
            new Notification.Action.Builder(null, isPlaying() ? "Pause" : "Play", toggle).build())
        .setStyle(
            new Notification.MediaStyle()
                .setMediaSession(session.getSessionToken())
                .setShowActionsInCompactView(0))
        .build();
  }

  @Override
  public void onDestroy() {
    save();
    handler.removeCallbacksAndMessages(null);
    unregisterReceiver(noisy);
    releasePlayer();
    audio.abandonAudioFocusRequest(focus);
    session.release();
    stopForeground(STOP_FOREGROUND_REMOVE);
    super.onDestroy();
  }
}
