package com.shivtitorah.go;

import java.net.URI;
import org.json.JSONObject;

/** The feed selects a version; the APK must still pass hash, package and signing checks. */
final class UpdateRelease {
  static final long MAX_BYTES = 128L * 1024 * 1024;
  static final String ROOT = "https://darchei-torah.onrender.com/go-updates/";
  final long version, bytes;
  final String sha256, url;

  UpdateRelease(JSONObject json) {
    version = json.optLong("versionCode", -1);
    bytes = json.optLong("bytes", -1);
    sha256 = json.optString("sha256");
    url = json.optString("url");
    if (!"com.shivtitorah.go".equals(json.optString("packageName"))
        || version < 1
        || bytes < 1
        || bytes > MAX_BYTES
        || !sha256.matches("[a-f0-9]{64}")
        || !trusted(url)) throw new IllegalArgumentException("Invalid Shivti update.");
  }

  static boolean trusted(String url) {
    try {
      URI u = URI.create(url);
      return "https".equals(u.getScheme())
          && "darchei-torah.onrender.com".equals(u.getHost())
          && u.getPort() == -1
          && u.getRawUserInfo() == null
          && u.getRawPath().startsWith("/go-updates/")
          && !u.getRawPath().contains("..")
          && !u.getRawPath().contains("%")
          && u.getRawQuery() == null
          && u.getRawFragment() == null;
    } catch (RuntimeException invalid) {
      return false;
    }
  }
}
