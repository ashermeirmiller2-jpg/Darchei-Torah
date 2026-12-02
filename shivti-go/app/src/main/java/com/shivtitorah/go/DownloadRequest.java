package com.shivtitorah.go;

import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.json.JSONObject;

/** Normalizes both ID links and the website's encoded stream-path links. */
final class DownloadRequest {
    private static final String PREFIX = "/api/recordings/";
    static boolean trustedHost(URI uri) {
        String host = uri.getHost();
        return "https".equalsIgnoreCase(uri.getScheme()) && uri.getRawUserInfo() == null
            && ("shivtitorah.com".equals(host) || "www.shivtitorah.com".equals(host)
                || "darchei-torah.onrender.com".equals(host));
    }
    static String recordingId(String address) {
        try {
            URI uri = URI.create(address);
            if (!trustedHost(uri) || !uri.getRawPath().startsWith(PREFIX)) return "";
            String value = uri.getRawPath().substring(PREFIX.length());
            if (value.endsWith("/download")) value = value.substring(0, value.length() - 9);
            value = URLDecoder.decode(value.replace("+", "%2B"), StandardCharsets.UTF_8.name());
            if (value.startsWith(PREFIX)) value = value.substring(PREFIX.length());
            if (value.endsWith("/download")) value = value.substring(0, value.length() - 9);
            return value.isEmpty() || value.contains("/") || value.contains("\\") || value.equals(".") || value.equals("..") ? "" : value;
        } catch (Exception invalid) { return ""; }
    }
    static Recording resolve(String address, List<Recording> records) throws Exception {
        if (!Recording.isAudioUrl(address)) throw new IllegalArgumentException("Invalid download link.");
        String id = recordingId(address);
        for (Recording record : records) {
            if ((!id.isEmpty() && record.id.equals(id)) || record.url.equals(address)) return record;
        }
        if (id.isEmpty()) throw new IllegalArgumentException("This shiur is not in the available catalog. Reconnect and try again.");
        String canonical = CatalogStore.API + PREFIX + URLEncoder.encode(id, StandardCharsets.UTF_8.name()).replace("+", "%20") + "/download";
        return new Recording(new JSONObject().put("id", id).put("title", "Saved shiur")
            .put("rabbiName", "Shivti Torah").put("streamUrl", canonical).put("mimeType", "audio/mpeg"));
    }
}
