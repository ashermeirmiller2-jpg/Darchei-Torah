package com.shivtitorah.go;

import java.io.*;
import java.net.*;
import java.nio.file.*;
import java.util.*;
import java.util.regex.*;

/** HTTP range transfer with persisted validators. Does not discard interrupted bytes. */
final class ResumableDownload {
  interface Progress {
    void update(long current, long total) throws IOException;
  }

  interface Connections {
    HttpURLConnection open(String url) throws IOException;
  }

  private final Connections connections;

  ResumableDownload() {
    this(
        url -> {
          if (!Recording.isAudioUrl(url))
            throw new IOException("Only secure audio links are supported.");
          return (HttpURLConnection) new URL(url).openConnection();
        });
  }

  ResumableDownload(Connections connections) {
    this.connections = connections;
  }

  void transfer(String url, File part, Progress progress) throws IOException {
    File metadata = new File(part.getPath() + ".resume");
    Properties saved = new Properties();
    if (metadata.isFile())
      try (InputStream in = new FileInputStream(metadata)) {
        saved.load(in);
      }
    long offset = part.length();
    String validator = saved.getProperty("validator", "");
    if (!url.equals(saved.getProperty("url")) || validator.isEmpty()) offset = 0;
    HttpURLConnection connection = connect(url, offset, validator);
    try {
      int status = connection.getResponseCode();
      if (status == 416 && offset > 0) {
        String range = connection.getHeaderField("Content-Range");
        if (("bytes */" + offset).equals(range)) {
          progress.update(offset, offset);
          return;
        }
      }
      if (status != 200 && status != 206)
        throw new IOException("Audio server returned " + status + ". Download will retry.");
      String type = connection.getContentType();
      if (type != null
          && !type.toLowerCase(Locale.ROOT).startsWith("audio/")
          && !type.toLowerCase(Locale.ROOT).startsWith("application/octet-stream"))
        throw new IOException("This source did not provide audio.");
      long total;
      boolean append = status == 206 && offset > 0;
      if (status == 206) {
        Matcher range =
            Pattern.compile("bytes (\\d+)-(\\d+)/(\\d+)")
                .matcher(String.valueOf(connection.getHeaderField("Content-Range")));
        if (!range.matches() || Long.parseLong(range.group(1)) != offset)
          throw new IOException("The server returned an invalid resume range.");
        total = Long.parseLong(range.group(3));
        if (Long.parseLong(range.group(2)) < offset || Long.parseLong(range.group(2)) >= total)
          throw new IOException("Invalid audio length.");
      } else {
        offset = 0;
        total = connection.getContentLengthLong();
      }
      if (total > 1024L * 1024 * 1024) throw new IOException("The recording is larger than 1 GB.");
      String nextValidator = connection.getHeaderField("ETag");
      if (nextValidator == null || nextValidator.startsWith("W/"))
        nextValidator = connection.getHeaderField("Last-Modified");
      if (append && nextValidator != null && !nextValidator.equals(validator)) {
        part.delete();
        metadata.delete();
        throw new IOException("The audio changed. Restarting on the next retry.");
      }
      if (!append)
        try (FileOutputStream reset = new FileOutputStream(part, false)) {
          reset.getFD().sync();
        }
      saved.setProperty("url", url);
      saved.setProperty("validator", nextValidator == null ? "" : nextValidator);
      File metadataPart = new File(metadata.getPath() + ".tmp");
      try (OutputStream out = new FileOutputStream(metadataPart)) {
        saved.store(out, null);
      }
      Files.move(metadataPart.toPath(), metadata.toPath(), StandardCopyOption.REPLACE_EXISTING);
      long current = offset;
      progress.update(current, total);
      try (InputStream in = connection.getInputStream();
          FileOutputStream out = new FileOutputStream(part, append)) {
        byte[] buffer = new byte[131072];
        long spaceChecked = 0;
        int count;
        while ((count = in.read(buffer)) != -1) {
          if (Thread.currentThread().isInterrupted())
            throw new InterruptedIOException("Download paused.");
          if (current - spaceChecked >= 1024 * 1024 || spaceChecked == 0) {
            spaceChecked = current;
            if (part.getParentFile().getUsableSpace() < 512L * 1024 * 1024)
              throw new IOException("Free storage space to continue this download.");
          }
          if (current + count > 1024L * 1024 * 1024 || (total >= 0 && current + count > total))
            throw new IOException("The server sent an invalid audio length.");
          out.write(buffer, 0, count);
          current += count;
          progress.update(current, total);
        }
        out.getFD().sync();
      }
      if (current == 0 || (total >= 0 && current != total))
        throw new IOException("Download paused before completion.");
      progress.update(current, total < 0 ? current : total);
    } finally {
      connection.disconnect();
    }
  }

  private HttpURLConnection connect(String url, long offset, String validator) throws IOException {
    for (int i = 0; i < 6; i++) {
      HttpURLConnection c = connections.open(url);
      c.setInstanceFollowRedirects(false);
      c.setConnectTimeout(15000);
      c.setReadTimeout(20000);
      c.setRequestProperty("User-Agent", "ShivtiGo/0.11");
      c.setRequestProperty("Accept-Encoding", "identity");
      if (offset > 0) {
        c.setRequestProperty("Range", "bytes=" + offset + "-");
        c.setRequestProperty("If-Range", validator);
      }
      int code = c.getResponseCode();
      if (code >= 300 && code < 400) {
        String location = c.getHeaderField("Location");
        c.disconnect();
        if (location == null) throw new IOException("Missing audio location.");
        url = new URL(new URL(url), location).toString();
      } else return c;
    }
    throw new IOException("Too many audio redirects.");
  }
}
