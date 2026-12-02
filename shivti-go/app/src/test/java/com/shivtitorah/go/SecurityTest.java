package com.shivtitorah.go;

import org.junit.Test;
import org.json.JSONObject;
import static org.junit.Assert.*;

public class SecurityTest {
    @Test public void pinUsesSaltAndRejectsWrongValues() {
        String a = PinHash.create("829146"), b = PinHash.create("829146");
        assertNotEquals(a, b);
        assertTrue(PinHash.matches("829146", a));
        assertFalse(PinHash.matches("829147", a));
        assertFalse(PinHash.matches("829146", "broken:hash"));
        assertFalse(a.contains("829146"));
    }
    @Test public void noDefaultOrWeakAdministratorPin() {
        for (String pin : new String[]{"", "123", "12345", "abcdef", "1234567890123"}) {
            try { PinHash.create(pin); fail("Accepted invalid PIN"); } catch (IllegalArgumentException expected) { }
        }
    }
    @Test public void recordingSourcesCannotOpenFilesOrCleartextLinks() {
        for (String uri : new String[]{"file:///sdcard/music.mp3", "content://media/1", "http://example.com/a.mp3", "javascript:alert(1)", "https://user:password@example.com/a", "/sdcard/a.mp3", "https:///bad"}) assertFalse(uri, Recording.isAudioUrl(uri));
        assertTrue(Recording.isAudioUrl("https://darchei-torah.onrender.com/api/recordings/abc"));
        assertTrue(Recording.isAudioUrl("https://proxier.torahanytime.com/a.mp3"));
    }
    @Test public void privateDownloadFilenameCannotTraverseDirectories() throws Exception {
        JSONObject json = new JSONObject().put("id", "../../outside").put("title", "A shiur").put("streamUrl", "https://example.com/audio.mp3");
        Recording r = new Recording(json);
        assertTrue(r.fileKey().matches("[a-f0-9]{64}"));
        assertEquals(r.fileKey(), new Recording(json).fileKey());
    }
    @Test public void videoAndMissingSourcesAreExcluded() throws Exception {
        JSONObject video = new JSONObject().put("id", "x").put("mimeType", "video/mp4").put("streamUrl", "https://example.com/movie.mp4");
        try { new Recording(video); fail("Video accepted"); } catch (IllegalArgumentException expected) { }
        try { new Recording(new JSONObject().put("id", "x")); fail("Missing source accepted"); } catch (IllegalArgumentException expected) { }
    }
    @Test public void existingShivtiCatalogFieldsAreUnderstood() throws Exception {
        JSONObject json = new JSONObject().put("id", "shiur-123").put("title", "Kiddushin Iyun").put("rabbiName", "Rabbi Feldman").put("category", "Kiddushin").put("mimeType", "audio/mpeg").put("streamUrl", "/api/recordings/shiur-123");
        Recording r = new Recording(json);
        assertEquals(CatalogStore.API + "/api/recordings/shiur-123", r.url);
        assertTrue(r.matches("FELDMAN")); assertTrue(r.matches("iyun")); assertFalse(r.matches("unrelated"));
    }
}

