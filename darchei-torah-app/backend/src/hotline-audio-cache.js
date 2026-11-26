const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { withDeadline } = require('./hotline-reliability');

function createHotlineAudioCache(directory, { maxBytes = 256 * 1024 * 1024, maxEntries = 6, maxDownloads = 3, maxFileBytes = Math.min(maxBytes, 96 * 1024 * 1024), loadTimeoutMs = 6000, lifetimeMs = 6 * 60 * 60 * 1000 } = {}) {
  const entries = new Map();
  const pending = new Map();
  let totalBytes = 0;
  let generation = 0;

  async function evict() {
    for (const [key, entry] of entries) {
      if (Date.now() - entry.createdAt <= lifetimeMs && entries.size <= maxEntries && totalBytes <= maxBytes) continue;
      entries.delete(key); totalBytes -= entry.size;
      await fsp.unlink(entry.path).catch(() => {});
    }
  }

  function keyFor(token) {
    return crypto.createHash('sha256').update(JSON.stringify([token.kind, token.id || token.url])).digest('hex');
  }

  async function open(token, openSource, response = null, onStart = () => {}, onFailure = () => {}, admittedAt = Date.now()) {
    await evict();
    const key = keyFor(token);
    if (entries.has(key)) return touch(key);
    if (pending.has(key)) {
      const entry = await withDeadline(pending.get(key), loadTimeoutMs, 'Audio is still loading');
      if (!entry?.path) throw new Error('Audio could not be cached');
      return entry;
    }
    if (pending.size >= maxDownloads) {
      if (Date.now() - admittedAt > 1500) throw new Error("Audio is busy. Please retry.");
      await withDeadline(Promise.race([...pending.values()].map(p => p.catch(() => null))), 1500, 'Audio is busy. Please retry.');
      return open(token, openSource, response, onStart, onFailure, admittedAt);
    }
    const download = (async () => {
      await fsp.mkdir(directory, { recursive: true });
      const filePath = path.join(directory, `${key}-${generation++}.audio`);
      let source;
      let live = false;
      let sourceFailed = false;
      try {
        source = await openSource(token);
        // Do not send an empty or stalled source to SignalWire as if it were valid audio.
        await withDeadline(new Promise((resolve, reject) => {
          if (source.stream.readableLength > 0) return resolve();
          const cleanup = () => {
            source.stream.removeListener('readable', ready);
            source.stream.removeListener('end', empty);
            source.stream.removeListener('error', failed);
          };
          const ready = () => { cleanup(); source.stream.readableLength ? resolve() : reject(new Error('Audio source is empty')); };
          const empty = () => { cleanup(); reject(new Error('Audio source is empty')); };
          const failed = (error) => { cleanup(); reject(error); };
          source.stream.once('readable', ready);
          source.stream.once('end', empty);
          source.stream.once('error', failed);
        }), 2000, 'Audio source did not send data');
        // Oversized audio is streamed without keeping an unbounded temporary copy.
        if (Number(source.size) > maxFileBytes) {
          if (!response) { source.stream.destroy(); throw new Error('Audio is too large to cache'); }
          if (response.destroyed || response.writableEnded) { source.stream.destroy(); return { streamed: true }; }
          response.type(source.contentType);
          source.stream.on('error', () => { onFailure(); if (!response.writableEnded) response.end(); });
          onStart();
          source.stream.pipe(response);
          return { streamed: true };
        }
        if (response && !response.destroyed && !response.writableEnded) {
          response.type(source.contentType);
          // SignalWire starts receiving bytes while the temporary seek copy is written.
          onStart();
          source.stream.pipe(response);
          live = true;
        }
        let size = 0;
        const meter = new PassThrough();
        meter.on('data', (chunk) => {
          size += chunk.length;
          if (size > maxFileBytes) meter.destroy(new Error('Temporary audio cache limit reached'));
        });
        const branch = new PassThrough();
        source.stream.once('error', (error) => {
          sourceFailed = true; if (live) onFailure(); branch.destroy(error);
          if (live && !response.writableEnded) response.end();
        });
        source.stream.pipe(branch);
        await pipeline(branch, meter, fs.createWriteStream(filePath));
        if (!size) throw new Error('Audio source is empty');
        const entry = { path: filePath, contentType: source.contentType, size, createdAt: Date.now() };
        entries.set(key, entry); totalBytes += size;
        await evict();
        return entries.get(key) || null;
      } catch (error) {
        if (!live || sourceFailed) source?.stream.destroy();
        await fsp.unlink(filePath).catch(() => {});
        // A full cache or disk error must not cut off a healthy live stream.
        if (live && !sourceFailed) return { streamed: true };
        throw error;
      }
    })();
    pending.set(key, download);
    download.finally(() => { if (pending.get(key) === download) pending.delete(key); }).catch(() => {});
    return response ? download : withDeadline(download, loadTimeoutMs, 'Audio source took too long');
  }

  function touch(key) {
    const entry = entries.get(key);
    if (entry) { entries.delete(key); entries.set(key, entry); }
    return entry;
  }
  async function get(token) {
    await evict();
    const key = keyFor(token);
    return touch(key) || (pending.has(key)
      ? withDeadline(pending.get(key), 150).catch(() => null)
      : null);
  }

  return { open, get, keyFor };
}

module.exports = { createHotlineAudioCache };
