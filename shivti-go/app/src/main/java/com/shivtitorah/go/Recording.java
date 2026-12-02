package com.shivtitorah.go;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import org.json.JSONObject;

final class Recording {
    final String id, title, rabbi, category, url;
    final JSONObject json;
    Recording(JSONObject json) {
        this.json = json;
        id = json.optString("id"); title = json.optString("title", json.optString("name", "Shiur"));
        rabbi = json.optString("rabbiName", "Shivti Torah"); category = json.optString("category", "Torah");
        String raw = json.optString("streamUrl");
        url = raw.startsWith("/api/recordings/") ? CatalogStore.API + raw : raw;
        if (id.trim().isEmpty() || !isAudioUrl(url) || json.optString("mimeType").startsWith("video/"))
            throw new IllegalArgumentException("Unsupported recording");
    }
    static boolean isAudioUrl(String value) {
        try {
            URI uri = URI.create(value);
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null && uri.getRawUserInfo() == null;
        } catch (RuntimeException e) { return false; }
    }
    private volatile String key;
    String fileKey() {
        if(key!=null)return key;
        try {
            StringBuilder hex = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(id.getBytes(StandardCharsets.UTF_8))) hex.append(Character.forDigit((b & 255) >>> 4,16)).append(Character.forDigit(b & 15,16));
            return key=hex.toString();
        }
        catch (Exception e) { throw new IllegalStateException(e); }
    }
    boolean matches(String query) { return (title + " " + rabbi + " " + category).toLowerCase(Locale.ROOT).contains(query.toLowerCase(Locale.ROOT)); }
}

