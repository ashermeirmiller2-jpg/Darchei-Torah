package com.shivtitorah.go;

import android.Manifest;
import android.app.*;
import android.app.admin.DevicePolicyManager;
import android.bluetooth.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.widget.*;
import java.util.*;

final class QuickControls {
  private final MainActivity activity;
  private final DevicePolicyManager policy;
  private final ComponentName admin;
  private final Handler handler = new Handler(Looper.getMainLooper());
  private AlertDialog panel;
  private LinearLayout content;
  private TextView progress;
  private BroadcastReceiver bluetoothReceiver;

  QuickControls(MainActivity activity) {
    this.activity = activity;
    policy = activity.getSystemService(DevicePolicyManager.class);
    admin = new ComponentName(activity, AdminReceiver.class);
  }

  private int dp(int n) {
    return Math.round(n * activity.getResources().getDisplayMetrics().density);
  }

  private TextView label(String text, int size) {
    TextView v = new TextView(activity);
    v.setText(text);
    v.setTextSize(size);
    v.setTextColor(Color.rgb(16, 43, 69));
    v.setPadding(0, dp(6), 0, dp(6));
    return v;
  }

  private Button button(String text, Runnable action) {
    Button b = new Button(activity);
    b.setText(text);
    b.setAllCaps(false);
    b.setMinHeight(dp(48));
    b.setOnClickListener(v -> action.run());
    return b;
  }

  void show() {
    if (new KioskPolicy(activity).nativeShade()) {
      new AlertDialog.Builder(activity)
          .setTitle("Android settings")
          .setItems(
              new String[] {"Wi-Fi", "Bluetooth", "Brightness", "Date and time", "Battery"},
              (d, i) ->
                  activity.openAndroidConnection(
                      new String[] {
                            Settings.ACTION_WIFI_SETTINGS,
                            Settings.ACTION_BLUETOOTH_SETTINGS,
                            Settings.ACTION_DISPLAY_SETTINGS,
                            Settings.ACTION_DATE_SETTINGS,
                            Settings.ACTION_BATTERY_SAVER_SETTINGS
                          }
                          [i]))
          .show();
      return;
    }
    if (panel != null && panel.isShowing()) return;
    content = new LinearLayout(activity);
    content.setOrientation(LinearLayout.VERTICAL);
    content.setPadding(dp(14), dp(8), dp(14), dp(12));
    content.setBackgroundColor(Color.rgb(245, 248, 251));
    Intent battery =
        activity.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
    int percent =
        battery == null
            ? -1
            : battery.getIntExtra("level", -1)
                * 100
                / Math.max(1, battery.getIntExtra("scale", 100));
    content.addView(
        label(
            android.text.format.DateFormat.format("EEE, MMM d · h:mm a", new Date())
                + "  ·  "
                + percent
                + "%",
            16));
    LinearLayout first = new LinearLayout(activity);
    first.addView(
        button("Wi-Fi", () -> activity.openQuickWifi()),
        new LinearLayout.LayoutParams(0, dp(50), 1));
    first.addView(
        button("Bluetooth", this::bluetooth), new LinearLayout.LayoutParams(0, dp(50), 1));
    content.addView(first);
    LinearLayout second = new LinearLayout(activity);
    PowerManager power = activity.getSystemService(PowerManager.class);
    second.addView(
        button("Battery saver · " + (power.isPowerSaveMode() ? "On" : "Off"), this::batterySaver),
        new LinearLayout.LayoutParams(0, -2, 1));
    second.addView(button("Time", this::time), new LinearLayout.LayoutParams(0, -2, 1));
    content.addView(second);
    content.addView(label("Brightness", 14));
    SeekBar brightness = new SeekBar(activity);
    brightness.setMax(245);
    brightness.setProgress(
        Math.max(
            0,
            Settings.System.getInt(
                    activity.getContentResolver(), Settings.System.SCREEN_BRIGHTNESS, 128)
                - 10));
    brightness.setOnSeekBarChangeListener(
        new SeekBar.OnSeekBarChangeListener() {
          public void onProgressChanged(SeekBar v, int value, boolean user) {
            if (user) setBrightness(value + 10);
          }

          public void onStartTrackingTouch(SeekBar v) {}

          public void onStopTrackingTouch(SeekBar v) {}
        });
    content.addView(brightness);
    progress = label("", 13);
    content.addView(progress);
    content.addView(button("Close", () -> panel.dismiss()));
    ScrollView scroll = new ScrollView(activity);
    scroll.addView(content);
    panel = new AlertDialog.Builder(activity).setView(scroll).create();
    panel.setOnDismissListener(d -> handler.removeCallbacks(update));
    panel.show();
    Window window = panel.getWindow();
    window.setGravity(Gravity.TOP);
    window.setLayout(-1, -2);
    handler.post(update);
  }

  private final Runnable update =
      new Runnable() {
        public void run() {
          if (panel == null || !panel.isShowing()) return;
          StringBuilder text = new StringBuilder("Downloads");
          try (DownloadQueue queue = new DownloadQueue(activity)) {
            List<DownloadQueue.Item> items = queue.preview();
            if (items.isEmpty()) text.append("\nAll shiurim are saved");
            for (DownloadQueue.Item item : items)
              text.append("\n").append(item.title).append("\n").append(item.status());
          }
          progress.setText(text.toString());
          handler.postDelayed(this, 1000);
        }
      };

  private void setBrightness(int value) {
    WindowManager.LayoutParams params = activity.getWindow().getAttributes();
    params.screenBrightness = value / 255f;
    activity.getWindow().setAttributes(params);
    try {
      if (policy.isDeviceOwnerApp(activity.getPackageName())) {
        policy.setSystemSetting(admin, Settings.System.SCREEN_BRIGHTNESS_MODE, "0");
        policy.setSystemSetting(admin, Settings.System.SCREEN_BRIGHTNESS, Integer.toString(value));
      }
    } catch (RuntimeException failure) {
      Toast.makeText(activity, "Brightness changed for Shivti.", Toast.LENGTH_SHORT).show();
    }
  }

  private void batterySaver() {
    if (activity.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS)
        != PackageManager.PERMISSION_GRANTED) {
      activity.quickMessage(
          "Enable battery saver control",
          "One setup command is needed on your computer before this control can change Android"
              + " battery saver.");
      return;
    }
    try {
      boolean enabled = activity.getSystemService(PowerManager.class).isPowerSaveMode();
      Settings.Global.putInt(activity.getContentResolver(), "low_power", enabled ? 0 : 1);
      Toast.makeText(
              activity,
              "Battery saver requested. Android may keep it off while charging.",
              Toast.LENGTH_LONG)
          .show();
      panel.dismiss();
    } catch (RuntimeException failure) {
      activity.quickMessage(
          "Battery saver unavailable", "The player’s firmware rejected this change.");
    }
  }

  private void time() {
    String[] choices = {"Automatic time", "Set time", "Set date", "Time zone"};
    new AlertDialog.Builder(activity)
        .setTitle("Time")
        .setItems(
            choices,
            (d, which) -> {
              try {
                if (!policy.isDeviceOwnerApp(activity.getPackageName()))
                  throw new IllegalStateException("Device-owner setup is required.");
                Calendar now = Calendar.getInstance();
                if (which == 0) {
                  policy.setAutoTimeEnabled(admin, true);
                  policy.setAutoTimeZoneEnabled(admin, true);
                }
                if (which == 1)
                  new TimePickerDialog(
                          activity,
                          (v, h, m) -> {
                            Calendar c = Calendar.getInstance();
                            c.set(Calendar.HOUR_OF_DAY, h);
                            c.set(Calendar.MINUTE, m);
                            c.set(Calendar.SECOND, 0);
                            setTime(c);
                          },
                          now.get(Calendar.HOUR_OF_DAY),
                          now.get(Calendar.MINUTE),
                          android.text.format.DateFormat.is24HourFormat(activity))
                      .show();
                if (which == 2)
                  new DatePickerDialog(
                          activity,
                          (v, y, m, day) -> {
                            Calendar c = Calendar.getInstance();
                            c.set(y, m, day);
                            setTime(c);
                          },
                          now.get(Calendar.YEAR),
                          now.get(Calendar.MONTH),
                          now.get(Calendar.DAY_OF_MONTH))
                      .show();
                if (which == 3) {
                  String[] zones = TimeZone.getAvailableIDs();
                  new AlertDialog.Builder(activity)
                      .setTitle("Time zone")
                      .setItems(
                          zones,
                          (dialog, index) -> {
                            try {
                              policy.setAutoTimeZoneEnabled(admin, false);
                              if (!policy.setTimeZone(admin, zones[index]))
                                throw new IllegalStateException();
                            } catch (RuntimeException error) {
                              activity.quickMessage(
                                  "Time zone unavailable",
                                  "The player rejected the selected time zone.");
                            }
                          })
                      .show();
                }
              } catch (RuntimeException failure) {
                activity.quickMessage("Time unavailable", failure.getMessage());
              }
            })
        .show();
  }

  private void setTime(Calendar c) {
    try {
      policy.setAutoTimeEnabled(admin, false);
      if (!policy.setTime(admin, c.getTimeInMillis())) throw new IllegalStateException();
    } catch (RuntimeException failure) {
      activity.quickMessage("Time unavailable", "The player rejected the time change.");
    }
  }

  private boolean bluetoothPermission() {
    if (Build.VERSION.SDK_INT < 31) return true;
    for (String p :
        new String[] {Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN}) {
      if (activity.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) {
        if (policy.isDeviceOwnerApp(activity.getPackageName()))
          policy.setPermissionGrantState(
              admin,
              activity.getPackageName(),
              p,
              DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED);
        if (activity.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) {
          activity.requestPermissions(
              new String[] {
                Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN
              },
              73);
          return false;
        }
      }
    }
    return true;
  }

  void bluetooth() {
    if (new KioskPolicy(activity).nativeShade()) {
      activity.openAndroidConnection(Settings.ACTION_BLUETOOTH_SETTINGS);
      return;
    }
    try {
      if (!bluetoothPermission()) return;
      BluetoothAdapter adapter = activity.getSystemService(BluetoothManager.class).getAdapter();
      if (adapter == null) {
        activity.quickMessage("Bluetooth unavailable", "No Bluetooth adapter was found.");
        return;
      }
      String[] options = {
        adapter.isEnabled() ? "Turn Bluetooth off" : "Turn Bluetooth on", "Pair headphones"
      };
      new AlertDialog.Builder(activity)
          .setTitle("Bluetooth")
          .setItems(
              options,
              (d, which) -> {
                try {
                  if (which == 0) {
                    boolean ok = adapter.isEnabled() ? adapter.disable() : adapter.enable();
                    if (!ok)
                      activity.quickMessage("Bluetooth", "The player could not change Bluetooth.");
                  } else discover(adapter);
                } catch (RuntimeException failure) {
                  activity.quickMessage("Bluetooth unavailable", failure.getMessage());
                }
              })
          .show();
    } catch (RuntimeException failure) {
      activity.quickMessage("Bluetooth unavailable", failure.getMessage());
    }
  }

  private void waitForBluetooth(BluetoothAdapter adapter, int attempt) {
    handler.postDelayed(
        () -> {
          if (activity.isDestroyed() || activity.isFinishing()) return;
          if (adapter.isEnabled()) discover(adapter);
          else if (attempt < 12) waitForBluetooth(adapter, attempt + 1);
          else activity.quickMessage("Bluetooth", "The adapter did not become ready. Try again.");
        },
        500);
  }

  private boolean connectedAudio(BluetoothDevice device) {
    android.media.AudioManager am = activity.getSystemService(android.media.AudioManager.class);
    for (android.media.AudioDeviceInfo output :
        am.getDevices(android.media.AudioManager.GET_DEVICES_OUTPUTS))
      if (device.getAddress().equalsIgnoreCase(output.getAddress())) return true;
    return false;
  }

  private void discover(BluetoothAdapter adapter) {
    if (!adapter.isEnabled()) {
      if (adapter.enable()) waitForBluetooth(adapter, 0);
      else activity.quickMessage("Bluetooth", "Could not turn Bluetooth on.");
      return;
    }
    if (Build.VERSION.SDK_INT < 31) {
      activity.quickMessage(
          "Pair headphones",
          "Use administrator maintenance to pair headphones on Android 11 or earlier.");
      return;
    }
    Map<String, BluetoothDevice> devices = new LinkedHashMap<>();
    LinearLayout list = new LinearLayout(activity);
    list.setOrientation(LinearLayout.VERTICAL);
    Runnable render =
        () -> {
          list.removeAllViews();
          for (BluetoothDevice device : devices.values()) {
            String name = device.getName();
            list.addView(
                button(
                    (name == null ? "Headphones" : name)
                        + (connectedAudio(device)
                            ? " · Connected"
                            : device.getBondState() == BluetoothDevice.BOND_BONDED
                                ? " · Paired"
                                : ""),
                    () -> {
                      if (device.getBondState() == BluetoothDevice.BOND_BONDED) {
                        activity.quickMessage(
                            "Paired headphones",
                            "Turn your headphones on. If they do not reconnect, turn Bluetooth off"
                                + " and on.");
                        return;
                      }
                      adapter.cancelDiscovery();
                      if (!device.createBond())
                        activity.quickMessage(
                            "Pairing unavailable",
                            "Put your headphones in pairing mode and try again.");
                    }));
          }
        };
    for (BluetoothDevice device : adapter.getBondedDevices())
      devices.put(device.getAddress(), device);
    render.run();
    ScrollView scroll = new ScrollView(activity);
    scroll.addView(list);
    AlertDialog dialog =
        new AlertDialog.Builder(activity)
            .setTitle("Headphones · scanning…")
            .setView(scroll)
            .setNegativeButton("Done", null)
            .create();
    if (bluetoothReceiver != null) {
      activity.unregisterReceiver(bluetoothReceiver);
      bluetoothReceiver = null;
    }
    bluetoothReceiver =
        new BroadcastReceiver() {
          @Override
          public void onReceive(Context c, Intent intent) {
            BluetoothDevice device = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
            if (device != null) {
              devices.put(device.getAddress(), device);
              render.run();
            }
            if (BluetoothAdapter.ACTION_DISCOVERY_FINISHED.equals(intent.getAction()))
              dialog.setTitle("Headphones");
          }
        };
    IntentFilter filter = new IntentFilter(BluetoothDevice.ACTION_FOUND);
    filter.addAction(BluetoothAdapter.ACTION_DISCOVERY_FINISHED);
    filter.addAction(BluetoothDevice.ACTION_BOND_STATE_CHANGED);
    if (Build.VERSION.SDK_INT >= 33)
      activity.registerReceiver(bluetoothReceiver, filter, Context.RECEIVER_EXPORTED);
    else activity.registerReceiver(bluetoothReceiver, filter);
    dialog.setOnDismissListener(
        d -> {
          adapter.cancelDiscovery();
          if (bluetoothReceiver != null) {
            activity.unregisterReceiver(bluetoothReceiver);
            bluetoothReceiver = null;
          }
        });
    dialog.setButton(
        AlertDialog.BUTTON_NEUTRAL,
        "Scan again",
        (android.content.DialogInterface.OnClickListener) null);
    dialog.show();
    dialog
        .getButton(AlertDialog.BUTTON_NEUTRAL)
        .setOnClickListener(
            v -> {
              adapter.cancelDiscovery();
              adapter.startDiscovery();
              dialog.setTitle("Headphones · scanning…");
            });
    if (!adapter.startDiscovery()) dialog.setTitle("Headphones · scan unavailable");
  }

  void close() {
    handler.removeCallbacksAndMessages(null);
    if (panel != null) panel.dismiss();
    if (bluetoothReceiver != null) {
      activity.unregisterReceiver(bluetoothReceiver);
      bluetoothReceiver = null;
    }
  }
}
