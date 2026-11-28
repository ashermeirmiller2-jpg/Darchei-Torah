const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { createMp3Index } = require('./hotline-mp3');

const MiB = 1024 * 1024;
const fileNamePattern = /^[a-f0-9]{64}\.mp3$/;

function createPreparedAudio(directory, {
  maxBytes = 300 * MiB, maxFileBytes = 24 * MiB, reserveBytes = 256 * MiB,
  lifetimeMs = 7 * 24 * 60 * 60_000, timeoutMs = 240_000, now = Date.now,
} = {}) {
  const entries = new Map();
  const retryAfter = new Map();
  let bytes = 0;
  let running = false;
  let initialized = false;

  async function initialize() {
    const parent = await fsp.stat(path.dirname(directory)).catch(() => null);
    if (!parent?.isDirectory()) return;
    await fsp.mkdir(directory, { recursive: true });
    entries.clear();
    bytes = 0;
    for (const name of await fsp.readdir(directory)) {
      const file = path.join(directory, name);
      if (name === 'preparing.tmp') {
        await fsp.unlink(file);
        continue;
      }
      if (!fileNamePattern.test(name)) continue;
      const info = await fsp.stat(file);
      const index = createMp3Index();
      if (info.size <= maxFileBytes && bytes + info.size <= maxBytes && now() - info.mtimeMs < lifetimeMs) {
        for await (const chunk of fs.createReadStream(file)) index.append(chunk);
      }
      if (index.valid && index.duration > 0) {
        entries.set(name.slice(0, -4), {
          path: file, index, size: info.size, createdAt: info.mtimeMs, contentType: 'audio/mpeg',
        });
        bytes += info.size;
      } else {
        await fsp.unlink(file);
      }
    }
    initialized = true;
  }

  async function prepareNext(candidates, prepare) {
    if (running) return null;
    running = true;
    try {
      if (!initialized) await initialize();
      if (!initialized || !candidates.length) return null;
      const wanted = new Set(candidates.map(item => item.key));
      for (const key of retryAfter.keys()) if (!wanted.has(key)) retryAfter.delete(key);
      for (const [key, entry] of entries) {
        if (wanted.has(key) && now() - entry.createdAt < lifetimeMs) continue;
        await fsp.unlink(entry.path).catch(error => { if (error.code !== 'ENOENT') throw error; });
        entries.delete(key);
        bytes -= entry.size;
      }
      const budget = Math.min(maxFileBytes, maxBytes - bytes);
      const disk = await fsp.statfs(directory);
      const available = disk.bavail * disk.bsize - reserveBytes;
      const limit = Math.min(budget, available);
      if (limit <= 0) return null;
      const item = candidates.find(item => !entries.has(item.key) && (retryAfter.get(item.key) || 0) <= now()
        // A 32 kbps MP3 uses about 4,000 bytes per second, plus a small header.
        && (!item.duration || item.duration * 4000 + 4096 <= limit));
      if (!item) return null;
      const signal = AbortSignal.timeout(timeoutMs);
      const file = path.join(directory, item.key + '.mp3');
      const temporary = path.join(directory, 'preparing.tmp');
      const index = createMp3Index();
      let size = 0;
      try {
        const source = await prepare(item.token, signal);
        const meter = new Transform({
          transform(chunk, _encoding, done) {
            size += chunk.length;
            if (size > limit) return done(Object.assign(new Error('Prepared audio exceeds its disk budget'), { code: 'PREPARED_BUDGET' }));
            index.append(chunk);
            done(null, chunk);
          },
        });
        await pipeline(source, meter, fs.createWriteStream(temporary, { flags: 'wx' }), { signal });
        if (!index.valid || index.duration < 1 || item.duration && index.duration < item.duration * 0.9) {
          throw Object.assign(new Error('Prepared audio is incomplete'), { code: 'PREPARED_INCOMPLETE' });
        }
        const info = await fsp.stat(temporary);
        await fsp.rename(temporary, file);
        entries.set(item.key, { path: file, index, size, createdAt: info.mtimeMs, contentType: 'audio/mpeg' });
        bytes += size;
        retryAfter.delete(item.key);
        return { source: item.token.kind, duration: Math.round(index.duration) };
      } catch (error) {
        retryAfter.set(item.key, now() + 30 * 60_000);
        await fsp.unlink(temporary).catch(() => {});
        error.preparationSource = item.token.kind;
        error.preparationSeconds = item.duration;
        throw error;
      }
    } finally {
      running = false;
    }
  }

  function get(key) {
    const entry = entries.get(key);
    return entry && now() - entry.createdAt < lifetimeMs ? entry : null;
  }

  function status() {
    return { ready: entries.size, bytes, maxBytes };
  }

  return { get, prepareNext, status };
}

module.exports = { createPreparedAudio };
