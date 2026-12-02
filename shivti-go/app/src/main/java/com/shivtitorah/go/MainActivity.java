package com.shivtitorah.go;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioManager;
import android.net.*;
import android.net.wifi.*;
import android.os.*;
import android.provider.Settings;
import android.text.*;
import android.view.*;
import android.view.inputmethod.EditorInfo;
import android.webkit.*;
import android.widget.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.JSONObject;

public final class MainActivity extends Activity {
  private static final int INK = Color.rgb(16, 43, 69),
      MUTED = Color.rgb(74, 94, 112),
      PAPER = Color.rgb(245, 248, 251),
      GOLD = Color.rgb(201, 224, 244);
  private final Handler ui = new Handler(Looper.getMainLooper());
  private final ExecutorService network = Executors.newSingleThreadExecutor();
  private static final String ZEMER = "private_zemer",
      RECORDER = "private_recorder",
      FILES = "private_files";
  private KioskPolicy policy;
  private CatalogStore store;
  private PlaybackService playback;
  private boolean bound, refreshing;
  private QuickControls quickControls;
  private float panelStartX, panelStartY;
  private boolean panelGesture, panelConsumed;
  private TextView downloadProgress;
  private JSONObject catalog = new JSONObject();
  private List<Recording> all = new ArrayList<>(), shown = new ArrayList<>();
  private LinearLayout root, body, footer;
  private TextView miniTitle, miniState, playerTimes;
  private Button miniPlay, fullPlay, speedButton, sleepButton;
  private SeekBar progress;
  private boolean dragging;
  private String page = "home",
      selectedRabbi = "",
      query = "",
      notice = "",
      renderedRecordingId = "";
  private BaseAdapter adapter;
  private WebView site;
  private volatile OfflineSite snapshot;
  private boolean wifiWasUp;
  private boolean offlineNoticeShowing;

  private void offlineWebsiteNotice() {
    if (offlineNoticeShowing || isFinishing()) return;
    offlineNoticeShowing = true;
    new AlertDialog.Builder(this)
        .setTitle("Website is not fully saved yet")
        .setMessage(
            "The website remains your home screen. Connect to Wi-Fi and open Shivti to save its"
                + " pages. Downloaded shiurim are also available from Offline.")
        .setPositiveButton(
            "Retry website",
            (d, w) -> {
              offlineNoticeShowing = false;
              openOfflineHome();
            })
        .setNeutralButton(
            "Wi-Fi",
            (d, w) -> {
              offlineNoticeShowing = false;
              openQuickWifi();
            })
        .setNegativeButton("Stay here", (d, w) -> offlineNoticeShowing = false)
        .setOnCancelListener(d -> offlineNoticeShowing = false)
        .show();
  }

  private void openOfflineHome() {
    page = "home";
    automaticOffline = true;
    build();
  }

  private WebView localHome;
  private long homeGeneration;

  private void showSite() {
    if (localHome == null) {
      localHome = new WebView(this);
      localHome.getSettings().setJavaScriptEnabled(true);
      localHome.getSettings().setAllowFileAccess(false);
      localHome.getSettings().setAllowContentAccess(false);
      localHome.setWebViewClient(
          new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest q) {
              if ("covers.shivti.local".equals(q.getUrl().getHost())) {
                String key = q.getUrl().getLastPathSegment();
                if (key != null && key.matches("[a-f0-9]{64}"))
                  try {
                    java.io.File f = new java.io.File(getFilesDir(), "covers/" + key + ".image");
                    return new WebResourceResponse(
                        "image/jpeg", null, new java.io.FileInputStream(f));
                  } catch (Exception ignored) {
                  }
                return new WebResourceResponse(
                    "image/jpeg", null, new java.io.ByteArrayInputStream(new byte[0]));
              }
              return null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest q) {
              android.net.Uri u = q.getUrl();
              if (!"shivti-go".equals(u.getScheme())) return true;
              if ("controls".equals(u.getHost())) quickControls.show();
              if ("storage".equals(u.getHost())) chooseDownloadStorage();
              if ("play".equals(u.getHost())) {
                String id = u.getQueryParameter("id");
                for (Recording r : all)
                  if (r.id.equals(id)) {
                    if (!store.audioFile(r).isFile() && !internetAvailable()) {
                      message(
                          "Not downloaded yet", "Connect to Wi-Fi to finish saving this shiur.");
                      return true;
                    }
                    if (playback != null) {
                      playback.setQueue(java.util.Collections.singletonList(r));
                      playback.play(r);
                      go("player");
                    }
                    break;
                  }
              }
              return true;
            }
          });
      localHome.setOnTouchListener(
          (v, e) -> {
            if (e.getActionMasked() == MotionEvent.ACTION_DOWN
                && e.getX() < dp(72)
                && e.getY() < dp(60)) ui.postDelayed(siteMenu, 1200);
            if (e.getActionMasked() != MotionEvent.ACTION_DOWN) ui.removeCallbacks(siteMenu);
            return false;
          });
    }
    if (localHome.getParent() instanceof ViewGroup)
      ((ViewGroup) localHome.getParent()).removeView(localHome);
    setContentView(localHome);
    long generation = ++homeGeneration;
    network.execute(
        () -> {
          JSONObject data = store.cached();
          List<Recording> records = CatalogStore.recordings(data.optJSONArray("recordings"));
          Set<String> saved = new HashSet<>();
          for (Recording r : store.downloads()) saved.add(r.id);
          String html = LocalHome.render(data, records, saved);
          ui.post(
              () -> {
                if (isDestroyed() || !page.equals("home") || generation != homeGeneration) return;
                all = records;
                localHome.loadDataWithBaseURL(
                    "https://player.shivti.local/", html, "text/html", "UTF-8", null);
              });
        });
  }

  private boolean automaticOffline, offlineTyping;
  private String lastSaved = "";
  private float downX, downY;
  private LinearLayout webShell;
  private ConnectivityManager connectivity;
  private final ConnectivityManager.NetworkCallback networkCallback =
      new ConnectivityManager.NetworkCallback() {
        @Override
        public void onLost(Network network) {
          ui.post(() -> checkConnection());
        }

        @Override
        public void onCapabilitiesChanged(Network network, NetworkCapabilities caps) {
          ui.post(() -> checkConnection());
        }
      };
  private final Runnable siteMenu = () -> admin();

  private boolean internetAvailable() {
    ConnectivityManager manager = getSystemService(ConnectivityManager.class);
    NetworkCapabilities caps = manager.getNetworkCapabilities(manager.getActiveNetwork());
    return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED);
  }

  private void checkConnection() {
    if (isFinishing() || isDestroyed()) return;
    boolean w = DownloadEngine.wifi(this);
    if (w && !wifiWasUp) {
      DownloadEngine.kick(this);
      AppUpdater.kick(this);
    }
    wifiWasUp = w;
  }

  private void showLegacySite() {
    if (site == null) {
      site = new WebView(this);
      WebSettings settings = site.getSettings();
      settings.setCacheMode(
          snapshot != null ? WebSettings.LOAD_CACHE_ONLY : WebSettings.LOAD_DEFAULT);
      settings.setJavaScriptEnabled(true);
      settings.setDomStorageEnabled(true);
      settings.setAllowFileAccess(false);
      settings.setAllowContentAccess(false);
      settings.setUseWideViewPort(true);
      settings.setSupportMultipleWindows(true);
      settings.setJavaScriptCanOpenWindowsAutomatically(true);
      site.setDownloadListener((url, agent, disposition, type, length) -> websiteDownload(url));
      site.setWebChromeClient(
          new WebChromeClient() {
            @Override
            public boolean onCreateWindow(
                WebView view, boolean dialog, boolean gesture, Message result) {
              if (!gesture) return false;
              WebView popup = new WebView(MainActivity.this);
              popup.setDownloadListener(
                  (url, agent, disposition, type, length) -> {
                    websiteDownload(url);
                    popup.destroy();
                  });
              popup.setWebViewClient(
                  new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(
                        WebView child, WebResourceRequest request) {
                      if (!request.isForMainFrame()) return false;
                      websiteDownload(request.getUrl().toString());
                      child.post(child::destroy);
                      return true;
                    }
                  });
              ((WebView.WebViewTransport) result.obj).setWebView(popup);
              result.sendToTarget();
              return true;
            }
          });
      site.setWebViewClient(
          new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(
                WebView view, WebResourceRequest request) {
              OfflineSite local = snapshot;
              return local == null ? null : local.answer(request);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
              android.net.Uri uri = android.net.Uri.parse(url);
              if ("https".equals(uri.getScheme())
                  && ("shivtitorah.com".equals(uri.getHost())
                      || "www.shivtitorah.com".equals(uri.getHost())))
                installOfflineNavigation(view);
              if ("https".equals(uri.getScheme())
                  && ("shivtitorah.com".equals(uri.getHost())
                      || "www.shivtitorah.com".equals(uri.getHost())))
                view.evaluateJavascript(
                    "(()=>{let"
                        + " s=document.getElementById('shivti-small-player');if(!s){s=document.createElement('style');s.id='shivti-small-player';document.head.appendChild(s)}s.textContent=\"@media(max-width:600px){\\n"
                        + "/* Keep the recognizable masthead, with one scrollable navigation row."
                        + " */\\n"
                        + "div:has(>div>a[href=\\\"/\\\"]"
                        + " [data-expoimage]):has(input[aria-label=\\\"Search"
                        + " shiurim\\\"]){padding:6px 8px!important;gap:4px!important}\\n"
                        + "div:has(>a[href=\\\"/\\\"]"
                        + " [data-expoimage]){padding:0!important;gap:8px!important;flex-wrap:nowrap!important}\\n"
                        + "a[href=\\\"/\\\"]:has([data-expoimage]){gap:6px!important;flex-shrink:0!important}\\n"
                        + "a[href=\\\"/\\\"]"
                        + " [data-expoimage]{width:32px!important;height:32px!important}\\n"
                        + "a[href=\\\"/\\\"]:has([data-expoimage])"
                        + " [dir=\\\"auto\\\"]:first-child{font-size:18px!important;line-height:21px!important}\\n"
                        + "a[href=\\\"/\\\"]:has([data-expoimage]) [dir=\\\"auto\\\"]+"
                        + " [dir=\\\"auto\\\"]{display:none!important}\\n"
                        + "div:has(>input[aria-label=\\\"Search"
                        + " shiurim\\\"]){min-width:0!important;flex:1!important;height:44px!important}\\n"
                        + "input[aria-label=\\\"Search"
                        + " shiurim\\\"]{min-width:0!important;font-size:16px!important}\\n"
                        + "div:has(>a[href=\\\"/explore\\\"]):has(>a[href=\\\"/rabbis\\\"]){gap:3px!important;flex-wrap:nowrap!important}\\n"
                        + "div:has(>a[href=\\\"/explore\\\"]):has(>a[href=\\\"/rabbis\\\"])>a{min-height:44px!important;flex-shrink:0!important;padding:5px"
                        + " 9px!important}\\n"
                        + "div:has(>a[href=\\\"/explore\\\"])>a[href=\\\"/\\\"],div:has(>a[href=\\\"/explore\\\"])>a[href=\\\"/rabbis\\\"]{order:-1}\\n"
                        + "button[aria-label*=\\\"play\\\" i],button[aria-label*=\\\"pause\\\""
                        + " i],[role=\\\"button\\\"][aria-label*=\\\"play\\\""
                        + " i],[role=\\\"button\\\"][aria-label*=\\\"pause\\\""
                        + " i]{min-height:44px!important;min-width:44px!important}\\n"
                        + "}\\n"
                        + "\"})()",
                    null);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
              if (!request.isForMainFrame()) return false;
              android.net.Uri uri = request.getUrl();
              if ("shivti-go".equals(uri.getScheme()) && "controls".equals(uri.getHost())) {
                quickControls.show();
                return true;
              }
              if ("shivti-go".equals(uri.getScheme()) && "play".equals(uri.getHost())) {
                String audio = uri.getQueryParameter("url");
                String id = audio == null ? "" : DownloadRequest.recordingId(audio);
                if (playback != null && audio != null)
                  for (Recording r : all) {
                    if (r.url.equals(audio) || r.id.equals(id)) {
                      view.evaluateJavascript(
                          "document.querySelectorAll('audio').forEach(a=>a.pause())", null);
                      playback.setQueue(Collections.singletonList(r));
                      playback.play(r);
                      go("player");
                      break;
                    }
                  }
                return true;
              }
              if ("shivti-go".equals(uri.getScheme()) && "offline".equals(uri.getHost())) {
                go("home");
                return true;
              }
              if (isWebsiteDownload(uri)) {
                websiteDownload(uri.toString());
                return true;
              }
              return !("https".equals(uri.getScheme())
                  && ("shivtitorah.com".equals(uri.getHost())
                      || "www.shivtitorah.com".equals(uri.getHost())));
            }

            @Override
            public void onReceivedError(
                WebView view, WebResourceRequest request, WebResourceError error) {
              if (request.isForMainFrame() && page.equals("home") && !isFinishing()) {
                if (!internetAvailable()) {
                  offlineWebsiteNotice();
                  return;
                }
                new AlertDialog.Builder(MainActivity.this)
                    .setTitle("Couldn’t load Shivti")
                    .setPositiveButton("Retry", (d, w) -> view.reload())
                    .setNegativeButton("Offline library", (d, w) -> go("home"))
                    .show();
              }
            }
          });
      site.setOnTouchListener(
          (v, event) -> {
            float x = event.getX(), y = event.getY();
            switch (event.getActionMasked()) {
              case MotionEvent.ACTION_DOWN:
                downX = x;
                downY = y;
                if (x < dp(72) && y < dp(60)) ui.postDelayed(siteMenu, 1200);
                break;
              case MotionEvent.ACTION_MOVE:
                if (Math.abs(x - downX) > dp(8) || Math.abs(y - downY) > dp(8))
                  ui.removeCallbacks(siteMenu);
                break;
              default:
                ui.removeCallbacks(siteMenu);
            }
            return false;
          });
      site.loadUrl("https://shivtitorah.com/");
    }
    if (webShell == null) {
      webShell = column();
      webShell.setBackgroundColor(PAPER);
      webShell.addView(site, new LinearLayout.LayoutParams(-1, 0, 1));
    }
    if (webShell.getParent() instanceof ViewGroup)
      ((ViewGroup) webShell.getParent()).removeView(webShell);
    setContentView(webShell);
  }

  private void installOfflineNavigation(WebView view) {
    view.evaluateJavascript(
        "(()=>{if(window.shivtiOfflineObserver)return;document.addEventListener('play',e=>{const"
            + " a=e.target;if(a.tagName==='AUDIO'&&a.currentSrc.startsWith('https://'))location.href='shivti-go://play?url='+encodeURIComponent(a.currentSrc)},true);const"
            + " add=()=>{const"
            + " rabbi=document.querySelector('a[href=\"/rabbis\"]');if(!rabbi)return;const"
            + " nav=rabbi.parentElement;if(nav.querySelector('[data-shivti-offline]'))return;const"
            + " link=rabbi.cloneNode(true);link.setAttribute('href','shivti-go://offline');link.setAttribute('data-shivti-offline','true');link.setAttribute('aria-label','Offline"
            + " shiurim');link.removeAttribute('aria-current');link.style.backgroundColor='transparent';const"
            + " text=link.querySelector('[dir=\"auto\"]');if(text)text.textContent='Offline';else"
            + " link.textContent='Offline';link.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();window.location.href='shivti-go://offline'});nav.insertBefore(link,rabbi.nextSibling);const"
            + " settings=link.cloneNode(false);settings.removeAttribute('data-shivti-offline');settings.textContent='Settings';settings.setAttribute('aria-label','Player"
            + " settings');settings.href='shivti-go://controls';settings.onclick=e=>{e.preventDefault();e.stopPropagation();location.href='shivti-go://controls'};nav.insertBefore(settings,link.nextSibling)};window.shivtiOfflineObserver=new"
            + " MutationObserver(add);window.shivtiOfflineObserver.observe(document.documentElement,{childList:true,subtree:true});add()})()",
        null);
  }

  private boolean isWebsiteDownload(android.net.Uri uri) {
    return !DownloadRequest.recordingId(uri.toString()).isEmpty();
  }

  private void websiteDownload(String url) {
    try (DownloadQueue queue = new DownloadQueue(this)) {
      if (!queue.add(url)) {
        toast("That shiur is already in downloads.");
        return;
      }
    }
    DownloadEngine.kick(this);
    toast(DownloadEngine.wifi(this) ? "Added to downloads" : "Queued · resumes on Wi-Fi");
    if (!page.equals("home")) build();
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    handleControls(intent);
    setIntent(intent);
    if (intent.getBooleanExtra("offline", false)) go("home");
  }

  @Override
  public boolean dispatchTouchEvent(MotionEvent event) {
    if (quickControls == null || (policy != null && policy.nativeShade()))
      return super.dispatchTouchEvent(event);
    if (event.getActionMasked() == MotionEvent.ACTION_DOWN) {
      panelStartX = event.getX();
      panelStartY = event.getY();
      panelGesture = panelStartY < dp(58);
      panelConsumed = false;
    }
    if (panelGesture
        && event.getActionMasked() == MotionEvent.ACTION_MOVE
        && event.getY() - panelStartY > dp(65)
        && Math.abs(event.getX() - panelStartX) < dp(80)) {
      MotionEvent cancel = MotionEvent.obtain(event);
      cancel.setAction(MotionEvent.ACTION_CANCEL);
      super.dispatchTouchEvent(cancel);
      cancel.recycle();
      panelGesture = false;
      panelConsumed = true;
      ui.removeCallbacks(siteMenu);
      quickControls.show();
      return true;
    }
    if (panelConsumed) {
      if (event.getActionMasked() == MotionEvent.ACTION_UP
          || event.getActionMasked() == MotionEvent.ACTION_CANCEL) panelConsumed = false;
      return true;
    }
    return super.dispatchTouchEvent(event);
  }

  private void handleControls(Intent intent) {
    String tab = intent.getStringExtra("shivtiControl");
    if ("wifi".equals(tab)) ui.post(this::openQuickWifi);
    if ("bluetooth".equals(tab)) ui.post(quickControls::bluetooth);
  }

  void quickMessage(String title, String detail) {
    message(title, detail);
  }

  void openAndroidConnection(String action) {
    try {
      startActivity(new Intent(action).setPackage("com.android.settings"));
    } catch (RuntimeException failure) {
      message("Android Settings unavailable", failure.getMessage());
    }
  }

  void openQuickWifi() {
    if (policy.nativeShade()) {
      openAndroidConnection(Settings.ACTION_WIFI_SETTINGS);
      return;
    }
    WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
    new AlertDialog.Builder(this)
        .setTitle("Wi-Fi")
        .setItems(
            new String[] {
              wifi.isWifiEnabled() ? "Turn Wi-Fi off" : "Turn Wi-Fi on", "Connect to network"
            },
            (d, which) -> {
              if (which == 1) {
                wifi();
                return;
              }
              try {
                if (!wifi.setWifiEnabled(!wifi.isWifiEnabled()))
                  message("Wi-Fi unavailable", "The player could not change Wi-Fi.");
              } catch (RuntimeException failure) {
                message("Wi-Fi unavailable", failure.getMessage());
              }
            })
        .show();
  }

  private void updateDownloads() {
    if (downloadProgress == null) return;
    StringBuilder text = new StringBuilder();
    try (DownloadQueue queue = new DownloadQueue(this)) {
      text.append(queue.count()).append(" remaining").append("\n");
      for (DownloadQueue.Item item : queue.preview())
        text.append(item.title).append(" · ").append(item.status()).append("\n");
    }
    downloadProgress.setText(text.toString().trim());
    if (page.equals("downloads") && !store.prefs.getString("latest_saved", "").equals(lastSaved)) {
      lastSaved = store.prefs.getString("latest_saved", "");
      if (!offlineTyping && !lastSaved.isEmpty())
        ui.post(
            () -> {
              if (page.equals("downloads") && !offlineTyping) build();
            });
    }
  }

  private final ServiceConnection connection =
      new ServiceConnection() {
        @Override
        public void onServiceConnected(ComponentName name, IBinder service) {
          playback = ((PlaybackService.LocalBinder) service).service();
          build();
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
          playback = null;
        }
      };
  private final Runnable ticker =
      new Runnable() {
        @Override
        public void run() {
          updatePlayer();
          updateDownloads();
          ui.postDelayed(this, 1000);
        }
      };

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);
    policy = new KioskPolicy(this);
    store = new CatalogStore(this);
    quickControls = new QuickControls(this);
    catalog = store.cached();
    all = CatalogStore.recordings(catalog.optJSONArray("recordings"));
    getWindow().setStatusBarColor(INK);
    getWindow().setNavigationBarColor(INK);
    setVolumeControlStream(AudioManager.STREAM_MUSIC);
    bound = bindService(new Intent(this, PlaybackService.class), connection, BIND_AUTO_CREATE);
    if (BuildConfig.DEVICE_EDITION && !internetAvailable()) {
      page = "home";
      automaticOffline = true;
    }
    if (getIntent().getBooleanExtra("offline", false)) page = "home";
    else if (automaticOffline) ui.post(this::openOfflineHome);
    build();
    handleControls(getIntent());
    if (internetAvailable()) refresh();
    ui.post(ticker);
    DownloadEngine.kick(this);
    AppUpdater.kick(this);
    connectivity = getSystemService(ConnectivityManager.class);
    if (BuildConfig.DEVICE_EDITION) connectivity.registerDefaultNetworkCallback(networkCallback);
    if (Build.VERSION.SDK_INT >= 33
        && !policy.enabled()
        && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
            != android.content.pm.PackageManager.PERMISSION_GRANTED)
      requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 11);
  }

  @Override
  protected void onResume() {
    super.onResume();
    if (quickControls != null) DownloadEngine.kick(this);
    if (Build.VERSION.SDK_INT >= 33 && policy != null && policy.isOwner()) {
      try {
        getSystemService(android.app.admin.DevicePolicyManager.class)
            .setPermissionGrantState(
                new ComponentName(this, AdminReceiver.class),
                getPackageName(),
                Manifest.permission.POST_NOTIFICATIONS,
                android.app.admin.DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED);
      } catch (RuntimeException ignored) {
      }
    }
    if (store != null && BuildConfig.DEVICE_EDITION) checkConnection();
    if (policy != null && policy.enabled()) {
      try {
        policy.activate(this);
        NetworkCard.show(this);
        immerse();
      } catch (RuntimeException e) {
        notice = "Lockdown needs attention: " + e.getMessage();
        build();
      }
    }
  }

  private void immerse() {
    if (policy != null && policy.nativeShade()) {
      getWindow().getDecorView().setSystemUiVisibility(0);
      return;
    }
    if (policy.enabled())
      getWindow()
          .getDecorView()
          .setSystemUiVisibility(
              View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
  }

  @Override
  public void onWindowFocusChanged(boolean focus) {
    super.onWindowFocusChanged(focus);
    if (focus && policy != null) immerse();
  }

  @Override
  public void onBackPressed() {
    if (!page.equals("home")) go("home");
    else if (site != null && site.canGoBack()) site.goBack();
    else if (!policy.enabled()) super.onBackPressed();
  }

  private void go(String destination) {
    if ("downloads".equals(destination)) destination = "home";

    automaticOffline = false;
    page = destination;
    query = "";
    build();
  }

  private void build() {
    if (isFinishing() || isDestroyed()) return;
    offlineTyping = false;
    downloadProgress = null;
    miniTitle = miniState = playerTimes = null;
    miniPlay = fullPlay = speedButton = sleepButton = null;
    progress = null;
    adapter = null;
    if (BuildConfig.DEVICE_EDITION && page.equals("home")) {
      showSite();
      return;
    }
    root = column();
    root.setBackgroundColor(PAPER);
    setContentView(root);
    LinearLayout header = row();
    header.setPadding(dp(12), dp(4), dp(4), dp(4));
    header.setBackgroundColor(INK);
    LinearLayout brand = row();
    ImageView logo = new ImageView(this);
    logo.setImageResource(R.drawable.shivti_logo);
    logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
    brand.addView(logo, new LinearLayout.LayoutParams(dp(42), dp(42)));
    LinearLayout name = column();
    pad(name, 9, 0, 0, 0);
    TextView wordmark = text("Shivti", 23, Color.WHITE, true);
    wordmark.setTypeface(Typeface.create("serif", Typeface.BOLD));
    name.addView(wordmark);
    name.addView(text("A HOME FOR TORAH", 9, GOLD, true));
    brand.addView(name);
    if (BuildConfig.DEVICE_EDITION)
      brand.setOnLongClickListener(
          view -> {
            admin();
            return true;
          });
    header.addView(brand, new LinearLayout.LayoutParams(0, -2, 1));
    Button settings = button("⚙", () -> quickControls.show());
    settings.setTextColor(Color.WHITE);
    settings.setBackgroundColor(Color.TRANSPARENT);
    settings.setContentDescription("Device settings");
    header.addView(settings, new LinearLayout.LayoutParams(dp(46), dp(46)));
    root.addView(header);
    body = column();
    root.addView(body, new LinearLayout.LayoutParams(-1, 0, 1));
    switch (page) {
      case "device":
        devicePage();
        break;
      case "player":
        playerPage();
        break;
      case "rabbis":
        rabbisPage();
        break;
      case "downloads":
        offlinePage();
        break;
      default:
        libraryPage();
    }
    footer = column();
    root.addView(footer);
    buildMini();
    LinearLayout nav = row();
    nav.setBackgroundColor(Color.WHITE);
    for (String[] item :
        new String[][] {
          {"home", "Library"},
          {"rabbis", "Rabbis"},
          {"favorites", "Saved"}
        }) {
      Button b = button(item[1], () -> go(item[0]));
      b.setTextSize(12);
      b.setPadding(0, 0, 0, 0);
      b.setBackgroundColor(page.equals(item[0]) ? GOLD : Color.WHITE);
      nav.addView(b, new LinearLayout.LayoutParams(0, dp(48), 1));
    }
    root.addView(nav);
    updatePlayer();
  }

  private void offlinePage() {
    heading("Offline shiurim");
    List<Recording> saved = store.downloads();
    saved.sort(
        Comparator.comparing((Recording r) -> r.rabbi, String.CASE_INSENSITIVE_ORDER)
            .thenComparing(r -> r.title, String.CASE_INSENSITIVE_ORDER));
    shown = saved;
    TextView summary =
        text(
            saved.size()
                + (saved.size() == 1 ? " shiur saved" : " shiurim saved")
                + " · "
                + store.prefs.getInt("mirror_total", saved.size())
                + " in library",
            13,
            MUTED,
            false);
    pad(summary, 12, 0, 12, 2);
    body.addView(summary);
    downloadProgress = text("", 13, INK, true);
    pad(downloadProgress, 16, 0, 16, 8);
    downloadProgress.setMaxLines(2);
    body.addView(downloadProgress);
    updateDownloads();

    LinearLayout tools = row();
    pad(tools, 12, 0, 12, 8);
    if (internetAvailable())
      tools.addView(
          button("Browse online", () -> go("home")), new LinearLayout.LayoutParams(0, dp(44), 1));
    else
      tools.addView(
          button("Connect Wi-Fi", this::wifi), new LinearLayout.LayoutParams(0, dp(44), 1));
    tools.addView(
        button("Storage", this::chooseDownloadStorage),
        new LinearLayout.LayoutParams(0, dp(44), 1));
    body.addView(tools);
    EditText search = field("Search by title, rabbi or category", false);
    search.setSingleLine(true);
    LinearLayout filters = row();
    filters.addView(search, new LinearLayout.LayoutParams(0, dp(44), 1));
    filters.addView(
        button(
            "Browse",
            () ->
                new AlertDialog.Builder(this)
                    .setItems(
                        new String[] {"All shiurim", "Rabbis", "Categories"},
                        (dlg, which) -> {
                          if (which == 0) {
                            search.setText("");
                            return;
                          }
                          TreeSet<String> values = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
                          for (Recording r : saved) values.add(which == 1 ? r.rabbi : r.category);
                          String[] options = values.toArray(new String[0]);
                          new AlertDialog.Builder(this)
                              .setTitle(which == 1 ? "Rabbis" : "Categories")
                              .setItems(options, (pick, i) -> search.setText(options[i]))
                              .show();
                        })
                    .show()));
    body.addView(filters);
    List<Recording> visible = new ArrayList<>(saved);
    ListView list = new ListView(this);
    BaseAdapter rows =
        new BaseAdapter() {
          public int getCount() {
            return visible.size();
          }

          public Object getItem(int p) {
            return visible.get(p);
          }

          public long getItemId(int p) {
            return p;
          }

          public View getView(int p, View old, ViewGroup parent) {
            Recording r = visible.get(p);
            LinearLayout card = old instanceof LinearLayout ? (LinearLayout) old : row();
            card.removeAllViews();
            pad(card, 8, 6, 8, 6);
            ImageView img = new ImageView(MainActivity.this);
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            String path = store.coverFile(r).getAbsolutePath();
            Bitmap bmp = null;
            if (new java.io.File(path).isFile()) {
              BitmapFactory.decodeFile(path, opts);
              opts.inJustDecodeBounds = false;
              opts.inSampleSize = 1;
              while (Math.max(opts.outWidth, opts.outHeight) / opts.inSampleSize > 192)
                opts.inSampleSize *= 2;
              bmp = BitmapFactory.decodeFile(path, opts);
            }
            if (bmp != null) img.setImageBitmap(bmp);
            else img.setImageResource(R.drawable.shivti_logo);
            img.setScaleType(ImageView.ScaleType.CENTER_CROP);
            card.addView(img, new LinearLayout.LayoutParams(dp(46), dp(50)));
            LinearLayout copy = column();
            pad(copy, 9, 0, 0, 0);
            copy.addView(text(r.title, 16, INK, true));
            copy.addView(text(r.rabbi + " · " + r.category, 12, MUTED, false));
            card.addView(copy, new LinearLayout.LayoutParams(0, -2, 1));
            return card;
          }
        };
    search.addTextChangedListener(
        new TextWatcher() {
          public void beforeTextChanged(CharSequence s, int a, int c, int f) {}

          public void afterTextChanged(Editable e) {}

          public void onTextChanged(CharSequence s, int a, int before, int count) {
            offlineTyping = s.length() > 0;
            visible.clear();
            for (Recording r : saved) if (r.matches(s.toString())) visible.add(r);
            rows.notifyDataSetChanged();
          }
        });
    list.setAdapter(rows);
    list.setOnItemClickListener(
        (p, v, i, id) -> playOffline(visible.get(i), new ArrayList<>(visible)));
    if (saved.isEmpty())
      body.addView(text("Connect to Wi-Fi to start syncing your shiurim.", 14, MUTED, false));
    body.addView(list, new LinearLayout.LayoutParams(-1, 0, 1));
  }

  private void playOffline(Recording r, List<Recording> saved) {
    if (playback == null) {
      toast("Player is starting. Tap again in a moment.");
      return;
    }
    if (site != null)
      site.evaluateJavascript(
          "document.querySelectorAll('audio,video').forEach(m=>m.pause())", null);
    playback.setQueue(saved);
    playback.play(r);
    go("player");
  }

  private void libraryPage() {
    String title =
        page.equals("favorites")
            ? "Your saved shiurim"
            : page.equals("downloads")
                ? "Listen offline"
                : page.equals("rabbi")
                    ? selectedRabbi
                    : page.equals("all") ? "The shiur library" : "Featured shiurim";
    if (!page.equals("home") && !page.equals("all")) heading(title);
    if (!notice.isEmpty()) {
      TextView status = text(notice, 12, MUTED, false);
      pad(status, 16, 2, 16, 8);
      body.addView(status);
    }
    if (!page.equals("downloads")) {
      EditText search = field("Search shiurim or rabbis", false);
      search.setBackground(background(Color.WHITE));
      pad(search, 12, 0, 8, 0);
      search.setSingleLine(true);
      search.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
      search.setText(query);
      LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, dp(48));
      p.setMargins(dp(12), 0, dp(12), dp(8));
      body.addView(search, p);
      search.addTextChangedListener(
          new TextWatcher() {
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {}

            public void onTextChanged(CharSequence s, int start, int before, int count) {
              query = s.toString();
              updateShown();
            }

            public void afterTextChanged(Editable e) {}
          });
    }
    if (page.equals("home") || page.equals("all")) {
      LinearLayout tabs = row();
      pad(tabs, 12, 0, 12, 6);
      tabs.addView(
          button("Featured", () -> go("home")), new LinearLayout.LayoutParams(0, dp(44), 1));
      tabs.addView(
          button("All shiurim", () -> go("all")), new LinearLayout.LayoutParams(0, dp(44), 1));
      tabs.addView(
          button(refreshing ? "…" : "↻", this::refresh),
          new LinearLayout.LayoutParams(0, dp(44), 1));
      body.addView(tabs);
    }
    ListView list = new ListView(this);
    list.setDivider(new android.graphics.drawable.ColorDrawable(PAPER));
    list.setDividerHeight(dp(5));
    list.setClipToPadding(false);
    list.setPadding(dp(12), 0, dp(12), dp(12));
    adapter =
        new BaseAdapter() {
          public int getCount() {
            return shown.size();
          }

          public Object getItem(int p) {
            return shown.get(p);
          }

          public long getItemId(int p) {
            return p;
          }

          public View getView(int p, View old, android.view.ViewGroup parent) {
            LinearLayout card = old instanceof LinearLayout ? (LinearLayout) old : column();
            card.removeAllViews();
            card.setBackground(background(Color.WHITE));
            pad(card, 14, 14, 14, 14);
            Recording r = shown.get(p);
            card.addView(text(r.title, 16, INK, true));
            TextView meta =
                text(
                    r.rabbi
                        + "  ·  "
                        + r.category
                        + (store.audioFile(r).isFile() ? "  ·  Offline" : ""),
                    12,
                    MUTED,
                    false);
            pad(meta, 0, 5, 0, 0);
            card.addView(meta);
            return card;
          }
        };
    list.setAdapter(adapter);
    TextView empty =
        text(
            refreshing
                ? "Loading the shiur library…"
                : page.equals("downloads")
                    ? "Save a shiur from its player to listen without Wi-Fi."
                    : "No shiurim here yet. Try Refresh or another search.",
            14,
            MUTED,
            false);
    pad(empty, 22, 20, 22, 20);
    body.addView(empty);
    list.setEmptyView(empty);
    body.addView(list, new LinearLayout.LayoutParams(-1, 0, 1));
    list.setOnItemClickListener(
        (parent, view, position, id) -> {
          if (playback == null) return;
          playback.setQueue(shown);
          playback.play(shown.get(position));
          go("player");
        });
    updateShown();
  }

  private void updateShown() {
    List<Recording> source = all;
    if (page.equals("downloads")) source = store.downloads();
    else if (page.equals("home") && query.trim().isEmpty()) {
      List<Recording> featured = CatalogStore.recordings(catalog.optJSONArray("featuredShiurim"));
      if (!featured.isEmpty()) source = featured;
    }
    Set<String> favorites = store.favorites();
    shown = new ArrayList<>();
    for (Recording r : source)
      if (r.matches(query)
          && (!page.equals("favorites") || favorites.contains(r.id))
          && (!page.equals("rabbi") || r.rabbi.equals(selectedRabbi))) shown.add(r);
    if (adapter != null) adapter.notifyDataSetChanged();
  }

  private void rabbisPage() {
    heading("Learn with your rabbi");
    TreeMap<String, Integer> counts = new TreeMap<>();
    for (Recording r : all) counts.merge(r.rabbi, 1, Integer::sum);
    List<String> names = new ArrayList<>(counts.keySet());
    ListView list = new ListView(this);
    list.setAdapter(
        new ArrayAdapter<String>(this, android.R.layout.simple_list_item_1, names) {
          @Override
          public View getView(int position, View old, android.view.ViewGroup parent) {
            TextView label = (TextView) super.getView(position, old, parent);
            label.setText(names.get(position) + "  ·  " + counts.get(names.get(position)));
            label.setTextColor(INK);
            label.setMinHeight(dp(60));
            return label;
          }
        });
    list.setOnItemClickListener(
        (parent, view, position, id) -> {
          selectedRabbi = names.get(position);
          go("rabbi");
        });
    body.addView(list, new LinearLayout.LayoutParams(-1, 0, 1));
    if (names.isEmpty()) body.addView(button("Refresh library", this::refresh));
  }

  private void playerPage() {
    if (playback == null || playback.active == null) {
      heading("Choose a shiur to begin");
      return;
    }
    Recording r = playback.active;
    renderedRecordingId = r.id;
    LinearLayout content = scrollBody();
    pad(content, 18, 12, 18, 18);
    content.addView(
        button(
            store.audioFile(r).isFile() ? "‹ Offline shiurim" : "‹ Back to shiurim",
            () -> go(store.audioFile(r).isFile() ? "downloads" : "home")));
    TextView mark = text("שבתי", 36, INK, true);
    mark.setGravity(Gravity.CENTER);
    pad(mark, 12, 14, 12, 14);
    content.addView(mark);
    TextView title = text(r.title, 22, INK, true);
    title.setGravity(Gravity.CENTER);
    content.addView(title);
    TextView teacher = text(r.rabbi + " · " + r.category, 13, MUTED, false);
    teacher.setGravity(Gravity.CENTER);
    pad(teacher, 0, 8, 0, 12);
    content.addView(teacher);
    progress = new SeekBar(this);
    progress.setMax(1000);
    content.addView(progress);
    progress.setOnSeekBarChangeListener(
        new SeekBar.OnSeekBarChangeListener() {
          public void onProgressChanged(SeekBar seek, int value, boolean user) {}

          public void onStartTrackingTouch(SeekBar seek) {
            dragging = true;
          }

          public void onStopTrackingTouch(SeekBar seek) {
            if (playback != null)
              playback.seek((int) ((long) seek.getProgress() * playback.duration() / 1000));
            dragging = false;
          }
        });
    playerTimes = text("", 12, MUTED, false);
    playerTimes.setGravity(Gravity.CENTER);
    content.addView(playerTimes);
    LinearLayout controls = row();
    controls.addView(
        button("↶ 30s", () -> playback.skip(-30_000)), new LinearLayout.LayoutParams(0, dp(58), 1));
    fullPlay =
        button(
            "Play",
            () -> {
              if (playback.isPlaying()) playback.pause();
              else playback.resume();
            });
    fullPlay.setBackground(background(INK));
    fullPlay.setTextColor(Color.WHITE);
    controls.addView(fullPlay, new LinearLayout.LayoutParams(0, dp(58), 1));
    controls.addView(
        button("30s ↷", () -> playback.skip(30_000)), new LinearLayout.LayoutParams(0, dp(58), 1));
    content.addView(controls);
    LinearLayout extras = row();
    speedButton =
        button(
            "Speed",
            () -> {
              try {
                playback.changeSpeed();
              } catch (RuntimeException e) {
                toast("This player does not support changing playback speed.");
              }
            });
    extras.addView(speedButton, new LinearLayout.LayoutParams(0, dp(48), 1));
    sleepButton =
        button(
            "Sleep timer",
            () ->
                new AlertDialog.Builder(this)
                    .setTitle("Sleep timer")
                    .setItems(
                        new String[] {"Off", "15 minutes", "30 minutes", "60 minutes"},
                        (d, which) -> playback.setSleepMinutes(new int[] {0, 15, 30, 60}[which]))
                    .show());
    extras.addView(sleepButton, new LinearLayout.LayoutParams(0, dp(48), 1));
    content.addView(extras);
    content.addView(
        button(
            store.favorites().contains(r.id) ? "★ Saved · tap to unsave" : "☆ Save to favorites",
            () -> {
              store.toggleFavorite(r);
              build();
            }));
    if (store.audioFile(r).isFile())
      content.addView(
          button(
              "Remove offline copy",
              () ->
                  new AlertDialog.Builder(this)
                      .setMessage("Remove this download? It stays in the online library.")
                      .setPositiveButton(
                          "Remove",
                          (d, w) -> {
                            store.deleteDownload(r);
                            build();
                          })
                      .setNegativeButton("Keep", null)
                      .show()));
    else content.addView(button("↓ Download for offline listening", () -> download(r)));
    content.addView(
        button(
            "Next shiur →",
            () -> {
              playback.next(1);
              build();
            }));
  }

  private void buildMini() {
    if (page.equals("player") || playback == null || playback.active == null) return;
    LinearLayout mini = row();
    mini.setBackgroundColor(INK);
    pad(mini, 12, 7, 8, 7);
    LinearLayout copy = column();
    miniTitle = text(playback.active.title, 13, Color.WHITE, true);
    miniTitle.setMaxLines(1);
    copy.addView(miniTitle);
    miniState = text("", 11, GOLD, false);
    copy.addView(miniState);
    copy.setOnClickListener(v -> go("player"));
    mini.addView(copy, new LinearLayout.LayoutParams(0, dp(42), 1));
    miniPlay =
        button(
            "Play",
            () -> {
              if (playback.isPlaying()) playback.pause();
              else playback.resume();
            });
    mini.addView(miniPlay, new LinearLayout.LayoutParams(dp(70), dp(44)));
    footer.addView(mini);
  }

  private void updatePlayer() {
    if (playback == null || playback.active == null) return;
    if (page.equals("player") && !renderedRecordingId.equals(playback.active.id)) {
      build();
      return;
    }
    String label = playback.loading ? "Loading…" : playback.isPlaying() ? "Pause" : "Play";
    if (miniTitle != null) miniTitle.setText(playback.active.title);
    if (miniState != null)
      miniState.setText(playback.lastError.isEmpty() ? playback.active.rabbi : playback.lastError);
    if (miniPlay != null) miniPlay.setText(label);
    if (fullPlay != null) fullPlay.setText(label);
    if (playerTimes != null)
      playerTimes.setText(
          playback.lastError.isEmpty()
              ? time(playback.position()) + " / " + time(playback.duration())
              : playback.lastError);
    if (progress != null && !dragging)
      progress.setProgress(
          playback.duration() == 0 ? 0 : (int) (1000L * playback.position() / playback.duration()));
    if (speedButton != null)
      speedButton.setText(String.format(Locale.ROOT, "Speed · %.2fx", playback.speed()));
    if (sleepButton != null)
      sleepButton.setText(
          playback.sleepMinutes() == 0
              ? "Sleep timer"
              : "Sleep · " + playback.sleepMinutes() + "m");
  }

  private void devicePage() {
    heading(BuildConfig.DEVICE_EDITION ? "Your Shivti Go" : "Listening settings");
    LinearLayout content = scrollBody();
    pad(content, 16, 4, 16, 16);
    content.addView(
        text(
            BuildConfig.DEVICE_EDITION
                ? policy.enabled()
                    ? "Shivti Torah"
                    : policy.isOwner()
                        ? "Device owner ready"
                        : "Test mode · device-owner setup required"
                : "Shivti Torah · regular listening app",
            16,
            INK,
            true));
    TextView info =
        text(
            "Shivti Torah "
                + BuildConfig.VERSION_NAME
                + "\n"
                + Build.MANUFACTURER
                + " "
                + Build.MODEL
                + " · Android "
                + Build.VERSION.RELEASE,
            12,
            MUTED,
            false);
    pad(info, 0, 8, 0, 16);
    content.addView(info);
    content.addView(text("Volume", 14, INK, true));
    AudioManager audio = getSystemService(AudioManager.class);
    SeekBar volume = new SeekBar(this);
    volume.setMax(audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC));
    volume.setProgress(audio.getStreamVolume(AudioManager.STREAM_MUSIC));
    content.addView(volume);
    volume.setOnSeekBarChangeListener(
        new SeekBar.OnSeekBarChangeListener() {
          public void onProgressChanged(SeekBar s, int value, boolean user) {
            if (user) audio.setStreamVolume(AudioManager.STREAM_MUSIC, value, 0);
          }

          public void onStartTrackingTouch(SeekBar s) {}

          public void onStopTrackingTouch(SeekBar s) {}
        });
    content.addView(button("Connect to Wi-Fi", this::wifi));
    content.addView(
        text(
            BuildConfig.DEVICE_EDITION
                ? "Pair Bluetooth headphones in Android settings before activating Shivti-only"
                    + " mode. Wired headphones also work."
                : "Use the player's Bluetooth settings to pair headphones. Wired headphones also"
                    + " work.",
            12,
            MUTED,
            false));
    content.addView(button("Refresh shiur library", this::refresh));
    content.addView(button("Download storage", this::chooseDownloadStorage));
    if (BuildConfig.DEVICE_EDITION) {
      String location = store.prefersCard() ? "SD card" : "Internal storage";
      content.addView(button("Download storage · " + location, this::chooseDownloadStorage));
    }
  }

  private void chooseDownloadStorage() {
    new AlertDialog.Builder(this)
        .setTitle("Storage for new downloads")
        .setSingleChoiceItems(
            new String[] {
              "Internal storage · "
                  + android.text.format.Formatter.formatFileSize(
                      this, getFilesDir().getUsableSpace())
                  + " free",
              store.hasWritableCard()
                  ? "SD card · "
                      + android.text.format.Formatter.formatFileSize(this, store.cardFree())
                      + " free"
                  : "SD card · not inserted"
            },
            store.prefersCard() ? 1 : 0,
            (d, which) -> {
              if (which == 1 && !store.hasWritableCard()) {
                d.dismiss();
                message("SD card unavailable", "Insert a writable SD card recognized by Android.");
                return;
              }
              store.preferCard(which == 1);
              d.dismiss();
              build();
            })
        .setNegativeButton("Cancel", null)
        .show();
  }

  private void wifi() {
    if (!BuildConfig.DEVICE_EDITION || !policy.isOwner()) {
      if (policy.hasPin())
        authenticate(() -> startActivity(new Intent(Settings.ACTION_WIFI_SETTINGS)));
      else startActivity(new Intent(Settings.ACTION_WIFI_SETTINGS));
      return;
    }
    LinearLayout form = column();
    pad(form, 20, 8, 20, 8);
    EditText ssid = field("Network name (SSID)", false), password = field("Wi-Fi password", true);
    Button nearby =
        button(
            "Choose nearby network",
            () -> {
              try {
                String permission = Manifest.permission.ACCESS_FINE_LOCATION;
                if (checkSelfPermission(permission)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                  requestPermissions(
                      new String[] {Manifest.permission.ACCESS_COARSE_LOCATION, permission}, 75);
                  toast("Allow nearby network lookup, then tap again.");
                  return;
                }
                WifiManager wm =
                    (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
                TreeSet<String> names = new TreeSet<>();
                for (ScanResult scan : wm.getScanResults())
                  if (!scan.SSID.isEmpty()) names.add(scan.SSID);
                wm.startScan();
                if (names.isEmpty()) {
                  toast("Scanning. Tap again shortly, or enter the network name.");
                  return;
                }
                String[] choices = names.toArray(new String[0]);
                new AlertDialog.Builder(this)
                    .setTitle("Wi-Fi networks")
                    .setItems(choices, (d, i) -> ssid.setText(choices[i]))
                    .show();
              } catch (RuntimeException denied) {
                toast("Network scan unavailable. Enter the network name below.");
              }
            });
    form.addView(nearby);
    form.addView(ssid);
    form.addView(password);
    CheckBox open = new CheckBox(this);
    open.setText("Open network (no password)");
    form.addView(open);
    new AlertDialog.Builder(this)
        .setTitle("Connect to Wi-Fi")
        .setMessage(
            "WPA/WPA2 personal networks. Use a hotspot for networks that require a browser"
                + " sign-in.")
        .setView(form)
        .setNegativeButton("Cancel", null)
        .setPositiveButton(
            "Connect",
            (d, w) -> {
              String name = ssid.getText().toString(), secret = password.getText().toString();
              if (name.isEmpty()
                  || name.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 32
                  || (!open.isChecked() && (secret.length() < 8 || secret.length() > 63))) {
                toast("Enter a network name and an 8–63 character password.");
                return;
              }
              try {
                WifiManager manager =
                    (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
                manager.setWifiEnabled(true);
                WifiConfiguration config = new WifiConfiguration();
                config.SSID = quote(name);
                if (open.isChecked())
                  config.allowedKeyManagement.set(WifiConfiguration.KeyMgmt.NONE);
                else {
                  config.allowedKeyManagement.set(WifiConfiguration.KeyMgmt.WPA_PSK);
                  config.preSharedKey = quote(secret);
                }
                int id = manager.addNetwork(config);
                if (id < 0 || !manager.enableNetwork(id, true)) throw new IllegalStateException();
                toast("Connecting… Refresh the library after Wi-Fi connects.");
              } catch (RuntimeException e) {
                toast(
                    "The player could not configure Wi-Fi. Use Administrator to unlock its"
                        + " settings.");
              }
            })
        .show();
  }

  private void admin() {
    if (!policy.hasPin()) {
      choosePin();
      return;
    }
    authenticate(this::adminMenu);
  }

  private void choosePin() {
    LinearLayout form = column();
    pad(form, 20, 8, 20, 8);
    EditText first = pinField("Choose a 6–12 digit PIN"), second = pinField("Enter PIN again");
    form.addView(first);
    form.addView(second);
    AlertDialog dialog =
        new AlertDialog.Builder(this)
            .setTitle("Administrator PIN")
            .setMessage("Keep this PIN private. It lets you unlock and maintain the player.")
            .setView(form)
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Save", null)
            .create();
    dialog.setOnShowListener(
        x ->
            dialog
                .getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener(
                    v -> {
                      String pin = first.getText().toString();
                      if (!pin.equals(second.getText().toString())) {
                        second.setError("PINs do not match");
                        return;
                      }
                      try {
                        policy.setPin(pin);
                        dialog.dismiss();
                        adminMenu();
                      } catch (IllegalArgumentException e) {
                        first.setError(e.getMessage());
                      }
                    }));
    dialog.show();
  }

  private void authenticate(Runnable success) {
    EditText pin = pinField("Administrator PIN");
    AlertDialog dialog =
        new AlertDialog.Builder(this)
            .setTitle("Administrator")
            .setView(pin)
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Unlock", null)
            .create();
    dialog.setOnShowListener(
        x ->
            dialog
                .getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener(
                    v -> {
                      if (policy.verify(pin.getText().toString())) {
                        dialog.dismiss();
                        success.run();
                      } else {
                        pin.setText("");
                        pin.setError("Incorrect PIN, or retry after 60 seconds.");
                      }
                    }));
    dialog.show();
  }

  private void adminMenu() {
    LinkedHashMap<String, Runnable> actions = new LinkedHashMap<>();
    if (policy.enabled()) {
      actions.put("Open Zemer", () -> openPrivateApp(ZEMER));
      actions.put("Open Recorder", () -> openPrivateApp(RECORDER));
      if (!policy.privatePackage(FILES).isEmpty())
        actions.put("Open Files", () -> openPrivateApp(FILES));
      if (getPackageManager().getLaunchIntentForPackage(KioskPolicy.DRIVE_PACKAGE) != null)
        actions.put("Open Google Drive", () -> openPrivateApp(KioskPolicy.DRIVE_PACKAGE));
    } else {
      actions.put("Activate managed mode", this::activateManagedMode);
    }
    actions.put(
        "App updates",
        () ->
            new AlertDialog.Builder(this)
                .setTitle("Automatic updates")
                .setMessage(AppUpdater.status(this))
                .setPositiveButton(
                    "Check now",
                    (d, w) -> {
                      AppUpdater.start(this, true, () -> {});
                      toast("Checking for a signed Shivti update over Wi-Fi.");
                    })
                .setNegativeButton("Close", null)
                .show());
    actions.put(
        policy.nativeShade() ? "Return to strict kiosk panel" : "Use actual Android panel",
        () ->
            new AlertDialog.Builder(this)
                .setTitle("Android panel and app protection")
                .setMessage(
                    "The real Android panel opens real Wi-Fi and Bluetooth settings. Other Settings"
                        + " pages may be visible. Developer options, installation and app controls"
                        + " stay restricted. Other launcher apps are made unavailable without"
                        + " deleting their data. Private apps require your PIN; returning to Shivti"
                        + " hides them again and may stop their recording/playback. Test the"
                        + " Settings links on this player before sharing it.")
                .setPositiveButton(
                    "Apply",
                    (d, w) -> {
                      try {
                        policy.chooseNativeShade(!policy.nativeShade());
                        policy.activate(this);
                        immerse();
                        NetworkCard.show(this);
                        toast(
                            policy.nativeShade()
                                ? "Android panel enabled. Swipe from the top edge."
                                : "Strict kiosk panel enabled.");
                      } catch (RuntimeException failure) {
                        message("Protection check", failure.getMessage());
                      }
                    })
                .setNegativeButton("Cancel", null)
                .show());
    actions.put("Private app setup", this::privateAppSetup);
    actions.put(
        "Unlock Android for maintenance",
        () -> {
          policy.disable(this);
          getWindow().getDecorView().setSystemUiVisibility(0);
          build();
          startActivity(new Intent(Settings.ACTION_SETTINGS));
        });
    actions.put("Change administrator PIN", this::choosePin);
    actions.put("Remove device management", this::confirmRemoveManagement);
    String[] labels = actions.keySet().toArray(new String[0]);
    new AlertDialog.Builder(this)
        .setTitle("Administrator")
        .setItems(labels, (d, which) -> actions.get(labels[which]).run())
        .show();
  }

  private void activateManagedMode() {
    if (!policy.isOwner()) {
      message(
          "Device owner required", "Enroll Shivti Go as device owner from your computer first.");
      return;
    }
    if (policy.privatePackage(ZEMER).isEmpty() || policy.privatePackage(RECORDER).isEmpty()) {
      message(
          "Choose private apps first",
          "Select and test the installed Zemer and Recorder apps before activating managed mode.");
      return;
    }
    for (String slot : new String[] {ZEMER, RECORDER}) {
      if (getPackageManager().getLaunchIntentForPackage(policy.privatePackage(slot)) == null) {
        message(
            "Private app unavailable", "Choose both installed apps again in Private app setup.");
        return;
      }
    }
    new AlertDialog.Builder(this)
        .setTitle("Activate managed mode?")
        .setMessage(
            "Test Wi-Fi, playback, Zemer, and Recorder first. Activation restricts other apps and"
                + " USB debugging. Your PIN opens maintenance.")
        .setPositiveButton(
            "Activate",
            (d, w) -> {
              try {
                policy.activate(this);
                NetworkCard.show(this);
                immerse();
                go("home");
              } catch (RuntimeException e) {
                message("Managed mode could not activate", e.getMessage());
              }
            })
        .setNegativeButton("Cancel", null)
        .show();
  }

  private void openPrivateApp(String slot) {
    try {
      policy.openPrivateApp(this, slot);
    } catch (RuntimeException e) {
      message("Private app unavailable", e.getMessage());
    }
  }

  private void privateAppSetup() {
    if (policy.enabled()) {
      message(
          "Private app setup",
          "Unlock Android for maintenance before changing your private app choices.");
      return;
    }
    new AlertDialog.Builder(this)
        .setTitle("Private app setup")
        .setItems(
            new String[] {"Choose Zemer", "Choose Recorder", "Choose Files"},
            (d, which) ->
                choosePrivateApp(
                    new String[] {ZEMER, RECORDER, FILES}[which],
                    new String[] {"Zemer", "Recorder", "Files"}[which]))
        .setNegativeButton("Done", null)
        .show();
  }

  private void choosePrivateApp(String slot, String title) {
    android.content.pm.PackageManager packages = getPackageManager();
    Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
    Map<String, String> choices = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
    Set<String> assigned = new HashSet<>();
    for (String other : new String[] {ZEMER, RECORDER, FILES}) {
      if (!other.equals(slot)) assigned.add(policy.privatePackage(other));
    }
    for (android.content.pm.ResolveInfo app : packages.queryIntentActivities(launcher, 0)) {
      String packageName = app.activityInfo.packageName;
      if (!packageName.equals(getPackageName()) && !assigned.contains(packageName)) {
        choices.put(app.loadLabel(packages) + "  (" + packageName + ")", packageName);
      }
    }
    String[] labels = choices.keySet().toArray(new String[0]);
    new AlertDialog.Builder(this)
        .setTitle("Choose installed " + title)
        .setItems(
            labels,
            (d, which) -> {
              policy.setPrivatePackage(slot, choices.get(labels[which]));
              toast(title + " selected.");
              privateAppSetup();
            })
        .setNegativeButton("Cancel", null)
        .show();
  }

  private void confirmRemoveManagement() {
    new AlertDialog.Builder(this)
        .setTitle("Remove device management?")
        .setMessage("This returns control to Android and permits uninstalling Shivti Go.")
        .setPositiveButton(
            "Remove",
            (d, w) -> {
              try {
                policy.removeOwnership(this);
                build();
                toast("Management removed.");
              } catch (RuntimeException e) {
                message("Removal failed", "Unlock for maintenance and try again.");
              }
            })
        .setNegativeButton("Cancel", null)
        .show();
  }

  private void download(Recording r) {
    websiteDownload(r.url);
  }

  private void refresh() {
    if (refreshing) return;
    refreshing = true;
    notice = all.isEmpty() ? "Connecting to the shiur library…" : "Updating your shiur library…";
    build();
    network.execute(
        () -> {
          try {
            JSONObject payload = store.refresh();
            List<Recording> records = CatalogStore.recordings(payload.optJSONArray("recordings"));
            ui.post(
                () -> {
                  catalog = payload;
                  all = records;
                  refreshing = false;
                  notice = "";
                  build();
                });
          } catch (Exception e) {
            ui.post(
                () -> {
                  refreshing = false;
                  notice =
                      "Could not refresh. Check Wi-Fi and try again. Saved offline shiurim remain"
                          + " available.";
                  build();
                });
          }
        });
  }

  private LinearLayout scrollBody() {
    ScrollView scroll = new ScrollView(this);
    LinearLayout content = column();
    scroll.addView(content);
    body.addView(scroll, new LinearLayout.LayoutParams(-1, 0, 1));
    return content;
  }

  private void heading(String value) {
    TextView h = text(value, 24, INK, true);
    h.setTypeface(Typeface.create("serif", Typeface.BOLD));
    pad(h, 16, 14, 16, 12);
    body.addView(h);
  }

  private LinearLayout column() {
    LinearLayout v = new LinearLayout(this);
    v.setOrientation(LinearLayout.VERTICAL);
    return v;
  }

  private LinearLayout row() {
    LinearLayout v = new LinearLayout(this);
    v.setOrientation(LinearLayout.HORIZONTAL);
    v.setGravity(Gravity.CENTER_VERTICAL);
    return v;
  }

  private TextView text(String value, int size, int color, boolean bold) {
    TextView v = new TextView(this);
    v.setText(value);
    v.setTextSize(size);
    v.setTextColor(color);
    if (bold) v.setTypeface(null, Typeface.BOLD);
    return v;
  }

  private Button button(String label, Runnable action) {
    Button b = new Button(this);
    b.setText(label);
    b.setAllCaps(false);
    b.setTextColor(INK);
    b.setTextSize(14);
    b.setPadding(dp(4), 0, dp(4), 0);
    b.setMinWidth(0);
    b.setMinimumWidth(0);
    b.setMinHeight(dp(44));
    b.setBackground(background(Color.rgb(226, 237, 246)));
    b.setOnClickListener(v -> action.run());
    return b;
  }

  private GradientDrawable background(int color) {
    GradientDrawable d = new GradientDrawable();
    d.setColor(color);
    d.setCornerRadius(dp(10));
    return d;
  }

  private EditText field(String hint, boolean secret) {
    EditText f = new EditText(this);
    f.setHint(hint);
    f.setTextColor(INK);
    f.setTextSize(14);
    f.setSingleLine(true);
    f.setInputType(
        secret
            ? android.text.InputType.TYPE_CLASS_TEXT
                | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
            : android.text.InputType.TYPE_CLASS_TEXT);
    return f;
  }

  private EditText pinField(String hint) {
    EditText f = field(hint, true);
    f.setInputType(
        android.text.InputType.TYPE_CLASS_NUMBER
            | android.text.InputType.TYPE_NUMBER_VARIATION_PASSWORD);
    f.setFilters(new InputFilter[] {new InputFilter.LengthFilter(12)});
    return f;
  }

  private void pad(View v, int a, int b, int c, int d) {
    v.setPadding(dp(a), dp(b), dp(c), dp(d));
  }

  private int dp(int n) {
    return Math.round(n * getResources().getDisplayMetrics().density);
  }

  private static String time(int millis) {
    int seconds = millis / 1000;
    return String.format(Locale.ROOT, "%d:%02d", seconds / 60, seconds % 60);
  }

  private static String quote(String value) {
    return "\"" + value.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
  }

  private void toast(String value) {
    Toast.makeText(this, value, Toast.LENGTH_LONG).show();
  }

  private void message(String title, String detail) {
    new AlertDialog.Builder(this)
        .setTitle(title)
        .setMessage(detail)
        .setPositiveButton("OK", null)
        .show();
  }

  @Override
  protected void onDestroy() {
    if (quickControls != null) quickControls.close();
    if (site != null) {
      if (site.getParent() instanceof ViewGroup) ((ViewGroup) site.getParent()).removeView(site);
      site.destroy();
    }
    if (connectivity != null && BuildConfig.DEVICE_EDITION)
      connectivity.unregisterNetworkCallback(networkCallback);
    ui.removeCallbacksAndMessages(null);
    network.shutdown();
    if (bound) unbindService(connection);
    super.onDestroy();
  }
}
