package com.shivtitorah.go;

import android.content.*;
import android.content.pm.PackageInstaller;

public final class UpdateResultReceiver extends BroadcastReceiver {
  @Override
  public void onReceive(Context c, Intent intent) {
    if (!(c.getPackageName() + ".UPDATE_RESULT").equals(intent.getAction())) return;
    UpdateInstallPolicy.restore(c);
    android.content.SharedPreferences p = c.getSharedPreferences("updates", Context.MODE_PRIVATE);
    int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
    String text =
        status == PackageInstaller.STATUS_SUCCESS
            ? "Shivti updated successfully."
            : status == PackageInstaller.STATUS_PENDING_USER_ACTION
                ? "Android requires administrator confirmation. Use maintenance to install the"
                    + " signed update."
                : "Update will retry: "
                    + intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
    p.edit().putString("status", text).remove("session").apply();
    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      int id = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1);
      if (id >= 0)
        try {
          c.getPackageManager().getPackageInstaller().abandonSession(id);
        } catch (RuntimeException ignored) {
        }
    }
  }
}
