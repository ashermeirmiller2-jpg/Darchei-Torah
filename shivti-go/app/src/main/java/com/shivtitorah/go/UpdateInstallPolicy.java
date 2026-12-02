package com.shivtitorah.go;

import android.app.*;
import android.app.admin.DevicePolicyManager;
import android.content.*;
import android.os.UserManager;

/** Short device-owner-only installation window. Unknown sources stay blocked throughout. */
public final class UpdateInstallPolicy extends BroadcastReceiver {
  static void allow(Context c) {
    KioskPolicy kiosk = new KioskPolicy(c);
    if (!kiosk.enabled()) return;
    if (!c.getSharedPreferences("updates", 0).edit().putBoolean("install_gate", true).commit())
      throw new IllegalStateException("Could not save update policy recovery.");
    c.getSystemService(DevicePolicyManager.class)
        .clearUserRestriction(
            new ComponentName(c, AdminReceiver.class), UserManager.DISALLOW_INSTALL_APPS);
    c.getSystemService(AlarmManager.class)
        .setAndAllowWhileIdle(
            AlarmManager.ELAPSED_REALTIME_WAKEUP,
            android.os.SystemClock.elapsedRealtime() + 5 * 60 * 1000L,
            watchdog(c));
  }

  static PendingIntent watchdog(Context c) {
    return PendingIntent.getBroadcast(
        c,
        7416,
        new Intent(c, UpdateInstallPolicy.class)
            .setAction(c.getPackageName() + ".RESTORE_UPDATE_POLICY"),
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
  }

  static void restore(Context c) {
    android.content.SharedPreferences p = c.getSharedPreferences("updates", 0);
    if (!p.getBoolean("install_gate", false)) return;
    KioskPolicy kiosk = new KioskPolicy(c);
    if (kiosk.enabled())
      c.getSystemService(DevicePolicyManager.class)
          .addUserRestriction(
              new ComponentName(c, AdminReceiver.class), UserManager.DISALLOW_INSTALL_APPS);
    p.edit().remove("install_gate").commit();
    c.getSystemService(AlarmManager.class).cancel(watchdog(c));
  }

  @Override
  public void onReceive(Context c, Intent i) {
    if ((c.getPackageName() + ".RESTORE_UPDATE_POLICY").equals(i.getAction())) restore(c);
  }
}
