const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Readable, Writable } = require('node:stream');
const { once } = require('node:events');
const { createHotlineAudioCache } = require('./hotline-audio-cache');
const { unavailableAudio, withDeadline } = require('./hotline-reliability');

async function run() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'hotline-cache-test-'));
  try {
    let downloads = 0;
    const bytes = Buffer.from('test-mp3-content');
    const source = async () => { downloads += 1; return { stream: Readable.from([bytes]), contentType: 'audio/mpeg', size: bytes.length }; };
    const token = { kind: 'drive', id: 'one' };
    const cache = createHotlineAudioCache(directory, { maxEntries: 1 });
    const [first, concurrent] = await Promise.all([cache.open(token, source), cache.open(token, source)]);
    assert.equal(downloads, 1, 'Concurrent callers share one download');
    assert.equal(first.path, concurrent.path);
    assert.deepEqual(await fs.readFile(first.path), bytes);
    const seek = await cache.open({ ...token, offsetSeconds: 300 }, source);
    assert.equal(downloads, 1, 'Seeking reuses the completed file');
    assert.equal(seek.path, first.path);
    await cache.open({ kind: 'drive', id: 'two' }, source);
    await assert.rejects(fs.stat(first.path), { code: 'ENOENT' });
    await assert.rejects(cache.open({ kind: 'drive', id: 'bad' }, async () => { throw new Error('Source offline'); }), /Source offline/);
    await assert.rejects(cache.open({ kind: 'drive', id: 'empty' }, async () => ({ stream: Readable.from([]), contentType: 'audio/mpeg' })), /empty/);
    const collected = [];
    const response = new Writable({ write(chunk, _encoding, done) { collected.push(chunk); done(); } });
    response.type = () => response;
    const streamed = once(response, 'finish');
    const tiny = createHotlineAudioCache(path.join(directory, 'tiny'), { maxBytes: 4 });
    assert.equal((await tiny.open(token, source, response)).streamed, true);
    await streamed;
    assert.deepEqual(Buffer.concat(collected), bytes, 'Oversized audio still plays in full');
    const healthyChunks = [];
    const healthyResponse = new Writable({ write(chunk, _encoding, done) { healthyChunks.push(chunk); done(); } });
    healthyResponse.type = () => healthyResponse;
    const healthyEnd = once(healthyResponse, 'finish');
    await tiny.open({ kind: 'drive', id: 'unknown-size' }, async () => ({ stream: Readable.from([Buffer.from('abc'), Buffer.from('def'), Buffer.from('ghi')]), contentType: 'audio/mpeg' }), healthyResponse);
    await healthyEnd;
    assert.equal(Buffer.concat(healthyChunks).toString(), 'abcdefghi', 'A cache-size failure must not truncate live playback');
    const failedResponse = new Writable({ write(_chunk, _encoding, done) { done(); } });
    failedResponse.type = () => failedResponse;
    const failedEnd = once(failedResponse, 'finish');
    await assert.rejects(cache.open({ kind: 'drive', id: 'interrupted' }, async () => ({
      contentType: 'audio/mpeg', stream: Readable.from((async function* () {
        yield bytes;
        await new Promise((resolve) => setTimeout(resolve, 5));
        throw new Error('Source disconnected');
      })()),
    }), failedResponse), /Source disconnected/);
    await failedEnd;
    const wav = unavailableAudio();
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wav.readUInt32LE(4), wav.length - 8);
    await assert.rejects(withDeadline(new Promise(() => {}), 5), /timed out/);
    console.log('Hotline audio reuse, eviction, concurrent calls, source failures, and fallback WAV passed');
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
