package com.shivtitorah.go;

import android.app.*;
import android.content.*;
import android.os.*;
import android.provider.Settings;
import java.io.*;

/** Physical-test harness only; never included in the release application. */
public final class PolicySmokeInstrumentation extends Instrumentation {
    @Override public void onCreate(Bundle args) { super.onCreate(args); start(); }
    @Override public void onStart() {
        Context context = getTargetContext(); Bundle result = new Bundle();
        MainActivity activity = null;
        KioskPolicy policy = new KioskPolicy(context);
        try {
            activity = (MainActivity) startActivitySync(new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            final MainActivity target = activity;
            if (!policy.isOwner()) throw new AssertionError("Missing test device owner");
            policy.setPin("829146");
            if (!policy.verify("829146") || policy.verify("000000")) throw new AssertionError("PIN check failed");
            runOnMainSync(() -> policy.activate(target));
            if (!policy.enabled()) throw new AssertionError("Lockdown flag missing");
            if (!policy.missingRestrictions().isEmpty()) throw new AssertionError("Missing restrictions");
            if (context.getSystemService(ActivityManager.class).getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_LOCKED) throw new AssertionError("Not in managed lock mode");
            Intent home = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME);
            if (!context.getPackageName().equals(context.getPackageManager().resolveActivity(home, 0).activityInfo.packageName)) throw new AssertionError("Home app did not persist");
            Thread.sleep(1200);
            runOnMainSync(() -> policy.disable(target));
            if (policy.enabled()) throw new AssertionError("Maintenance did not clear lock flag");
            if (context.getSystemService(ActivityManager.class).getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE) throw new AssertionError("Maintenance did not exit lock task");
            if (!context.getSystemService(android.app.admin.DevicePolicyManager.class).getUserRestrictions(new ComponentName(context, AdminReceiver.class)).isEmpty()) throw new AssertionError("Maintenance left restrictions behind");
            result.putString("result", "PASS: owner activation, administrator PIN, restrictions, persistent Home, lock-task state, and maintenance rollback");
        } catch (Throwable error) {
            result.putString("result", "FAIL: " + error.toString());
        } finally {
            if (activity != null) { MainActivity target = activity; runOnMainSync(() -> policy.disable(target)); }
            try {
                getUiAutomation().adoptShellPermissionIdentity("android.permission.WRITE_SECURE_SETTINGS");
                Settings.Global.putInt(context.getContentResolver(), Settings.Global.ADB_ENABLED, 1);
                getUiAutomation().dropShellPermissionIdentity();
            } catch (Throwable ignored) { }
            try (FileOutputStream out = context.openFileOutput("policy-smoke-result.txt", Context.MODE_PRIVATE)) { out.write(result.getString("result", "Missing result").getBytes(java.nio.charset.StandardCharsets.UTF_8)); }
            catch (IOException ignored) { }
            finish(result.getString("result", "").startsWith("PASS") ? Activity.RESULT_OK : Activity.RESULT_CANCELED, result);
        }
    }
}

