package com.shivtitorah.go;

import android.content.*;
import android.database.Cursor;
import android.database.sqlite.*;
import java.util.*;

final class DownloadQueue extends SQLiteOpenHelper {
  static final class Item {
    String url, title, state, error, metadata, directory;
    long current, total;

    Item(Cursor c) {
      url = c.getString(0);
      title = c.getString(1);
      state = c.getString(2);
      error = c.getString(3);
      metadata = c.getString(4);
      directory = c.getString(5);
      current = c.getLong(6);
      total = c.getLong(7);
    }

    int percent() {
      return total > 0 ? (int) Math.min(100, current * 100 / total) : -1;
    }

    String status() {
      return state.equals("downloading")
          ? (percent() < 0 ? "Downloading…" : percent() + "%")
          : state.equals("queued") ? "Queued" : error;
    }
  }

  DownloadQueue(Context context) {
    super(context, "downloads.db", null, 1);
    setWriteAheadLoggingEnabled(true);
  }

  @Override
  public void onCreate(SQLiteDatabase db) {
    db.execSQL(
        "CREATE TABLE jobs (url TEXT PRIMARY KEY, title TEXT NOT NULL, state TEXT NOT NULL, error"
            + " TEXT NOT NULL DEFAULT '', metadata TEXT NOT NULL DEFAULT '', directory TEXT NOT"
            + " NULL DEFAULT '', current INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT"
            + " -1)");
  }

  @Override
  public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {}

  synchronized boolean add(String url) {
    ContentValues v = new ContentValues();
    v.put("url", url);
    v.put("title", "Shiur download");
    v.put("state", "queued");
    return getWritableDatabase()
            .insertWithOnConflict("jobs", null, v, SQLiteDatabase.CONFLICT_IGNORE)
        != -1;
  }

  int count() {
    return (int) android.database.DatabaseUtils.queryNumEntries(getReadableDatabase(), "jobs");
  }

  void mirror(List<Recording> records, CatalogStore store) {
    SQLiteDatabase db = getWritableDatabase();
    Set<String> saved = store.savedKeys();
    db.beginTransaction();
    try {
      for (Recording r : records) {
        if (saved.contains("download_" + r.fileKey())) continue;
        ContentValues v = new ContentValues();
        v.put("url", "mirror:" + r.id);
        v.put("title", r.title);
        v.put("metadata", r.json.toString());
        v.put("state", "queued");
        db.insertWithOnConflict("jobs", null, v, SQLiteDatabase.CONFLICT_IGNORE);
      }
      db.setTransactionSuccessful();
    } finally {
      db.endTransaction();
    }
  }

  synchronized List<Item> preview() {
    List<Item> result = new ArrayList<>();
    try (Cursor c =
        getReadableDatabase()
            .rawQuery(
                "SELECT url,title,state,error,metadata,directory,current,total FROM jobs ORDER BY"
                    + " CASE state WHEN 'downloading' THEN 0 WHEN 'waiting' THEN 1 ELSE 2 END,rowid"
                    + " LIMIT 5",
                null)) {
      while (c.moveToNext()) result.add(new Item(c));
    }
    return result;
  }

  synchronized List<Item> items() {
    List<Item> result = new ArrayList<>();
    try (Cursor c =
        getReadableDatabase()
            .rawQuery(
                "SELECT url,title,state,error,metadata,directory,current,total FROM jobs ORDER BY"
                    + " rowid",
                null)) {
      while (c.moveToNext()) result.add(new Item(c));
    }
    return result;
  }

  synchronized void prepare(Item item, Recording r, String directory) {
    ContentValues v = new ContentValues();
    v.put("metadata", r.json.toString());
    v.put("title", r.title);
    v.put("directory", directory);
    getWritableDatabase().update("jobs", v, "url=?", new String[] {item.url});
    item.metadata = r.json.toString();
    item.title = r.title;
    item.directory = directory;
  }

  synchronized void progress(Item item, long current, long total) {
    ContentValues v = new ContentValues();
    v.put("current", current);
    v.put("total", total);
    v.put("state", "downloading");
    v.put("error", "");
    getWritableDatabase().update("jobs", v, "url=?", new String[] {item.url});
  }

  synchronized void waiting(Item item, String error) {
    ContentValues v = new ContentValues();
    v.put("state", "waiting");
    v.put("error", error == null ? "Waiting to retry" : error);
    getWritableDatabase().update("jobs", v, "url=?", new String[] {item.url});
  }

  synchronized void remove(String url) {
    getWritableDatabase().delete("jobs", "url=?", new String[] {url});
  }
}
