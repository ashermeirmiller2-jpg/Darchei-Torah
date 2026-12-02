package com.shivtitorah.go;

import android.app.admin.DevicePolicyManager;
import android.content.*;
import android.content.pm.*;
import android.view.inputmethod.*;
import java.util.*;

/** Reversible package unavailability, independent of which Settings page launches an intent. */
final class NativeAppPolicy {
  private final Context c;
  private final DevicePolicyManager dpm;
  private final ComponentName admin;
  private final android.content.SharedPreferences prefs;
  static final Set<String> KNOWN =
      new HashSet<>(
          Arrays.asList(
              "com.android.music",
              "com.android.musicfx",
              "com.android.soundpicker",
              "com.android.wallpapercropper",
              "com.android.wallpaper.livepicker",
              "com.mediatek.voiceunlock",
              "com.mediatek.magtapp",
              "com.amazon.mp3",
              "com.google.android.apps.wellbeing",
              "com.jtech.zemer",
              "com.android.calendar",
              "com.mediatek.voicecommand",
              "com.mediatek.duraspeed",
              "deezer.android.app",
              "com.spotify.music",
              "org.videolan.vlc",
              "com.android.soundrecorder",
              "com.google.android.calculator",
              "com.android.deskclock",
              "com.apple.android.music",
              "com.android.egg",
              "com.android.agingtest",
              "com.teleepoch.AutoTests",
              "com.mediatek.miravision.ui",
              "com.google.android.feedback",
              "com.android.chrome",
              "com.rhmsoft.omnia",
              "com.android.providers.downloads.ui",
              "com.google.android.healthconnect.controller",
              "com.android.dialer",
              "com.bsktek.update",
              "com.android.traceur",
              "com.android.vending",
              "com.android.fmradio",
              "com.android.wallpaperpicker",
              "com.android.gallery3d",
              "com.android.launcher3",
              "com.mediatek.schpwronoff",
              "com.android.storagemanager",
              "com.android.printspooler",
              "com.pandora.android",
              "com.audible.application",
              "com.google.android.apps.nbu.files",
              "com.google.android.apps.docs",
              "com.android.dynsystem",
              "com.android.htmlviewer",
              "com.android.systemui.accessibility.accessibilitymenu"));

  NativeAppPolicy(Context c) {
    this.c = c;
    dpm = c.getSystemService(DevicePolicyManager.class);
    admin = new ComponentName(c, AdminReceiver.class);
    prefs = c.getSharedPreferences("device", Context.MODE_PRIVATE);
  }

  private Set<String> critical() {
    Set<String> keep =
        new HashSet<>(
            Arrays.asList(
                c.getPackageName(),
                "android",
                "com.android.settings",
                "com.android.systemui",
                "com.android.phone",
                "com.android.server.telecom",
                "com.android.emergency",
                "com.android.bluetooth",
                "com.google.android.permissioncontroller",
                "com.google.android.packageinstaller",
                "com.android.intentresolver",
                "com.google.android.captiveportallogin",
                "com.google.android.webview"));
    for (InputMethodInfo input : c.getSystemService(InputMethodManager.class).getInputMethodList())
      keep.add(input.getPackageName());
    return keep;
  }

  Set<String> targets() {
    Set<String> packages = new HashSet<>(KNOWN);
    packages.addAll(prefs.getStringSet("blocked_packages", Collections.emptySet()));
    Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
    for (ResolveInfo item :
        c.getPackageManager()
            .queryIntentActivities(
                launcher,
                PackageManager.MATCH_DISABLED_COMPONENTS
                    | PackageManager.MATCH_UNINSTALLED_PACKAGES))
      packages.add(item.activityInfo.packageName);
    for (String slot : new String[] {"private_zemer", "private_recorder", "private_files"}) {
      String name = prefs.getString(slot, "");
      if (!name.isEmpty()) packages.add(name);
    }
    packages.removeAll(critical());
    packages.removeIf(
        pkg -> {
          try {
            c.getPackageManager().getPackageInfo(pkg, PackageManager.MATCH_UNINSTALLED_PACKAGES);
            return false;
          } catch (PackageManager.NameNotFoundException missing) {
            return true;
          }
        });
    return packages;
  }

  void block() {
    Set<String> packages = targets();
    Set<String> changed =
        new HashSet<>(prefs.getStringSet("managed_hidden", Collections.emptySet()));
    // Persist the recovery list before each mutation. Never erase an existing admin's hidden
    // policy.
    PackageBlocker.block(
        packages,
        new PackageBlocker.Access() {
          public boolean hidden(String pkg) {
            return dpm.isApplicationHidden(admin, pkg);
          }

          public boolean hide(String pkg) {
            return dpm.setApplicationHidden(admin, pkg, true);
          }

          public void record(String pkg) {
            changed.add(pkg);
            if (!prefs.edit().putStringSet("managed_hidden", new HashSet<>(changed)).commit())
              throw new IllegalStateException("Could not save app recovery information.");
          }
        });
    prefs.edit().putStringSet("blocked_packages", new HashSet<>(packages)).commit();
  }

  void restore() {
    Set<String> remaining =
        new HashSet<>(prefs.getStringSet("managed_hidden", Collections.emptySet()));
    for (String pkg : new HashSet<>(remaining))
      try {
        if (!dpm.isApplicationHidden(admin, pkg) || dpm.setApplicationHidden(admin, pkg, false))
          remaining.remove(pkg);
      } catch (RuntimeException ignored) {
      }
    prefs.edit().putStringSet("managed_hidden", remaining).commit();
    if (!remaining.isEmpty())
      throw new IllegalStateException("Could not restore apps: " + String.join(", ", remaining));
  }

  void reveal(String pkg) {
    if (critical().contains(pkg)
        || !prefs.getStringSet("blocked_packages", Collections.emptySet()).contains(pkg))
      throw new IllegalStateException("This app was not approved as a private app.");
    if (!dpm.setApplicationHidden(admin, pkg, false) || dpm.isApplicationHidden(admin, pkg))
      throw new IllegalStateException("Android could not make the private app available.");
  }
}
