package com.shivtitorah.go;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.ActivityOptions;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.UserManager;
import java.util.ArrayList;
import java.util.List;

@android.annotation.TargetApi(29)
final class KioskPolicy {
  private final Context context;
  private final DevicePolicyManager dpm;
  private final ComponentName admin;
  final SharedPreferences prefs;
  private static final String[] RESTRICTIONS = {
    UserManager.DISALLOW_INSTALL_APPS,
    UserManager.DISALLOW_UNINSTALL_APPS,
    UserManager.DISALLOW_INSTALL_UNKNOWN_SOURCES,
    UserManager.DISALLOW_INSTALL_UNKNOWN_SOURCES_GLOBALLY,
    UserManager.DISALLOW_USB_FILE_TRANSFER,
    UserManager.DISALLOW_DEBUGGING_FEATURES,
    UserManager.DISALLOW_BLUETOOTH_SHARING,
    UserManager.DISALLOW_SAFE_BOOT,
    UserManager.DISALLOW_FACTORY_RESET,
    UserManager.DISALLOW_ADD_USER,
    UserManager.DISALLOW_USER_SWITCH,
    UserManager.DISALLOW_MODIFY_ACCOUNTS,
    UserManager.DISALLOW_CREATE_WINDOWS,
    UserManager.DISALLOW_APPS_CONTROL,
    UserManager.DISALLOW_CONFIG_DEFAULT_APPS,
    UserManager.DISALLOW_CONFIG_CREDENTIALS,
    UserManager.DISALLOW_CONFIG_VPN,
    UserManager.DISALLOW_CONFIG_TETHERING
  };

  KioskPolicy(Context context) {
    this.context = context;
    dpm = context.getSystemService(DevicePolicyManager.class);
    admin = new ComponentName(context, AdminReceiver.class);
    prefs = context.getSharedPreferences("device", Context.MODE_PRIVATE);
  }

  boolean isOwner() {
    return BuildConfig.DEVICE_EDITION
        && dpm != null
        && dpm.isDeviceOwnerApp(context.getPackageName());
  }

  boolean enabled() {
    return isOwner() && prefs.getBoolean("locked", false);
  }

  boolean hasPin() {
    return !prefs.getString("pin", "").isEmpty();
  }

  void setPin(String pin) {
    prefs.edit().putString("pin", PinHash.create(pin)).commit();
  }

  boolean verify(String pin) {
    if (System.currentTimeMillis() < prefs.getLong("retryAt", 0)) return false;
    if (PinHash.matches(pin, prefs.getString("pin", ""))) {
      prefs.edit().remove("attempts").remove("retryAt").commit();
      return true;
    }
    int attempts = prefs.getInt("attempts", 0) + 1;
    prefs
        .edit()
        .putInt("attempts", attempts % 5)
        .putLong("retryAt", attempts >= 5 ? System.currentTimeMillis() + 60_000 : 0)
        .commit();
    return false;
  }

  boolean nativeShade() {
    return enabled() && prefs.getBoolean("native_shade", false);
  }

  void chooseNativeShade(boolean enabled) {
    prefs.edit().putBoolean("native_shade", enabled).commit();
  }

  void activate(Activity activity) {
    if (!isOwner()) throw new IllegalStateException("Device-owner setup is required first.");
    if (!hasPin()) throw new IllegalStateException("Set your administrator PIN first.");
    boolean nativeRequested = prefs.getBoolean("native_shade", false);
    try {
      restrictToShivti();
      IntentFilter home = new IntentFilter(Intent.ACTION_MAIN);
      home.addCategory(Intent.CATEGORY_HOME);
      home.addCategory(Intent.CATEGORY_DEFAULT);
      dpm.addPersistentPreferredActivity(
          admin, home, new ComponentName(context, MainActivity.class));
      dpm.clearUserRestriction(admin, UserManager.DISALLOW_MOUNT_PHYSICAL_MEDIA);
      dpm.clearUserRestriction(admin, UserManager.DISALLOW_CONFIG_BLUETOOTH);
      for (String restriction : RESTRICTIONS) dpm.addUserRestriction(admin, restriction);
      dpm.setCameraDisabled(admin, true);
      dpm.setUninstallBlocked(admin, context.getPackageName(), true);
      if (!dpm.setKeyguardDisabled(admin, true))
        throw new IllegalStateException("Remove the Android screen-lock PIN before activation.");
      if (nativeRequested) {
        new NativeAppPolicy(context).block();
        // Only expose stock SystemUI after every selected app is unavailable.
        activity.stopLockTask();
        if (!dpm.setStatusBarDisabled(admin, false))
          throw new IllegalStateException("Android rejected the notification panel.");
        if (context.getSystemService(ActivityManager.class).getLockTaskModeState()
            != ActivityManager.LOCK_TASK_MODE_NONE)
          throw new IllegalStateException("Android did not leave kiosk mode.");
      } else {
        if (!dpm.setStatusBarDisabled(admin, true))
          throw new IllegalStateException("Android rejected kiosk status-bar policy.");
        activity.startLockTask();
        if (context.getSystemService(ActivityManager.class).getLockTaskModeState()
            != ActivityManager.LOCK_TASK_MODE_LOCKED)
          throw new IllegalStateException("The player did not enter managed lock mode.");
      }
      List<String> missing = missingRestrictions();
      if (!missing.isEmpty())
        throw new IllegalStateException(
            "The firmware did not enforce: " + String.join(", ", missing));
      prefs.edit().putBoolean("locked", true).commit();
      if (!nativeRequested) new NativeAppPolicy(context).restore();
    } catch (RuntimeException e) {
      if (nativeRequested) {
        prefs.edit().putBoolean("native_shade", false).commit();
        // Fail back to the established package allowlist, never to maintenance.
        activate(activity);
        throw new IllegalStateException(
            "Actual Android panel was not enabled. Kiosk protection remains active: "
                + e.getMessage(),
            e);
      }
      attempt(() -> dpm.setStatusBarDisabled(admin, true));
      attempt(activity::startLockTask);
      throw e;
    }
  }

  private int lockFeatures(boolean showHome) {
    int features = DevicePolicyManager.LOCK_TASK_FEATURE_GLOBAL_ACTIONS;
    features |=
        DevicePolicyManager.LOCK_TASK_FEATURE_HOME
            | DevicePolicyManager.LOCK_TASK_FEATURE_NOTIFICATIONS
            | DevicePolicyManager.LOCK_TASK_FEATURE_SYSTEM_INFO;
    if (Build.VERSION.SDK_INT >= 30)
      features |= DevicePolicyManager.LOCK_TASK_FEATURE_BLOCK_ACTIVITY_START_IN_TASK;
    return features;
  }

  private void restrictToShivti() {
    dpm.setLockTaskPackages(admin, new String[] {context.getPackageName()});
    dpm.setLockTaskFeatures(admin, lockFeatures(false));
  }

  static final String DRIVE_PACKAGE = "com.google.android.apps.docs";

  String privatePackage(String slot) {
    return prefs.getString(slot, "");
  }

  void setPrivatePackage(String slot, String packageName) {
    prefs.edit().putString(slot, packageName).apply();
  }

  void openPrivateApp(Activity activity, String slot) {
    if (!enabled()) throw new IllegalStateException("Activate managed mode first.");
    String packageName = DRIVE_PACKAGE.equals(slot) ? DRIVE_PACKAGE : privatePackage(slot);
    if (packageName.isEmpty())
      throw new IllegalStateException("Choose the installed app in Private app setup first.");
    if (nativeShade()) new NativeAppPolicy(context).reveal(packageName);
    Intent launch = context.getPackageManager().getLaunchIntentForPackage(packageName);
    if (launch == null) {
      if (nativeShade()) new NativeAppPolicy(context).block();
      throw new IllegalStateException("That app could not be opened. Check Private app setup.");
    }
    try {
      dpm.setLockTaskPackages(admin, new String[] {context.getPackageName(), packageName});
      dpm.setLockTaskFeatures(admin, lockFeatures(true));
      ActivityOptions options = ActivityOptions.makeBasic();
      options.setLockTaskEnabled(true);
      activity.startActivity(launch, options.toBundle());
    } catch (RuntimeException failure) {
      if (nativeShade()) new NativeAppPolicy(context).block();
      restrictToShivti();
      throw failure;
    }
  }

  List<String> missingRestrictions() {
    List<String> missing = new ArrayList<>();
    if (!isOwner()) {
      missing.add("device owner");
      return missing;
    }
    android.os.Bundle actual = dpm.getUserRestrictions(admin);
    for (String r : RESTRICTIONS) if (!actual.getBoolean(r)) missing.add(r);
    return missing;
  }

  void disable(Activity activity) {
    prefs.edit().putBoolean("locked", false).commit();
    try {
      activity.stopLockTask();
    } catch (RuntimeException ignored) {
    }
    if (!isOwner()) return;
    attempt(() -> new NativeAppPolicy(context).restore());
    // Clear every policy even if one operation is rejected by vendor firmware.
    for (String r : RESTRICTIONS) attempt(() -> dpm.clearUserRestriction(admin, r));
    attempt(() -> dpm.setStatusBarDisabled(admin, false));
    attempt(() -> dpm.setKeyguardDisabled(admin, false));
    attempt(() -> dpm.setCameraDisabled(admin, false));
    attempt(() -> dpm.setUninstallBlocked(admin, context.getPackageName(), false));
    attempt(() -> dpm.clearPackagePersistentPreferredActivities(admin, context.getPackageName()));
    attempt(() -> dpm.setLockTaskPackages(admin, new String[0]));
  }

  void removeOwnership(Activity activity) {
    disable(activity);
    if (isOwner()) dpm.clearDeviceOwnerApp(context.getPackageName());
  }

  private void attempt(Runnable operation) {
    try {
      operation.run();
    } catch (RuntimeException ignored) {
    }
  }
}
