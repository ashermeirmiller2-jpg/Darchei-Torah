const assert = require('node:assert/strict');
const { createHotlineMenu } = require('./hotline-menu');
const { createCallerLibrary } = require('./hotline-library');
const { normalizeCatalog, decodeToken } = require('./hotline');
const { createShiurNumbers } = require('./hotline-shiur-numbers');
const { smartSearch, buildSession } = require('./hotline-discovery');
const { createHotlineMonitor } = require('./hotline-monitor');

async function run() {
  let clock = Date.parse('2026-11-22T17:00Z');
  const secret = 'hotline-upgrade-test', storage = new Map(), status = new Map();
  const read = async (key) => storage.get(key);
  const write = async (key, value, _message, options = {}) => {
    if (Object.hasOwn(options, 'expectedBytes')) {
      const current = storage.get(key) || null;
      if (current === null ? options.expectedBytes !== null : !options.expectedBytes || !current.equals(options.expectedBytes)) throw Object.assign(new Error('conflict'), { status: 409 });
    }
    storage.set(key, Buffer.from(value));
  };
  const codes = createShiurNumbers({ read, write });
  const records = await codes.assign([
    { id: 'a', title: 'Lesson 1 Chanukah', rabbiName: 'Rabbi Cohen', rabbiId: 'r', folderPath: [{ id: 'r', name: 'Rabbi Cohen' }, { id: 'f', name: 'Halacha series' }], recordingDate: '2026-11-01', category: 'Halacha', categoryId: 'h', durationSeconds: 600, streamUrl: '/audio' },
    { id: 'b', title: 'Lesson 2', rabbiName: 'Rabbi Cohen', rabbiId: 'r', folderPath: [{ id: 'r', name: 'Rabbi Cohen' }, { id: 'f', name: 'Halacha series' }], recordingDate: '2026-11-02', category: 'Halacha', categoryId: 'h', durationSeconds: 600, streamUrl: '/audio' },
    { id: 'c', title: 'Pesach', rabbiName: 'Rabbi Levi', rabbiId: 'levi', category: 'Parsha', categoryId: 'p', durationSeconds: 1200, streamUrl: '/audio' },
    { id: 'd', title: 'Short thought', rabbiName: 'Rabbi Levi', rabbiId: 'levi', category: 'Parsha', categoryId: 'p', durationSeconds: 300, streamUrl: '/audio' },
  ]);
  const restarted = createShiurNumbers({ read, write });
  assert.equal((await restarted.assign([...records].reverse()))[3].shiurNumber, records[0].shiurNumber);
  const [newCode] = await restarted.assign([{ id: 'new' }]);
  assert.ok(Number(newCode.shiurNumber) > Math.max(...records.map((r) => Number(r.shiurNumber))));
  const otherRegistry = createShiurNumbers({ read, write });
  const parallelRegistry = createShiurNumbers({ read, write });
  const [[left], [right]] = await Promise.all([otherRegistry.assign([{ id: 'race-a' }]), parallelRegistry.assign([{ id: 'race-b' }])]);
  assert.notEqual(left.shiurNumber, right.shiurNumber, 'Overlapping deployments must not assign the same number');
  assert.equal(JSON.parse(storage.get('hotline-shiur-numbers.json')).entries['race-a'], left.shiurNumber);
  const failingCodes = createShiurNumbers({ read: async () => null, write: async () => { throw new Error('offline'); } });
  await assert.rejects(failingCodes.assign([{ id: 'x' }]), /offline/);
  assert.equal(failingCodes.numberFor('x'), null, 'Do not advertise a number that was not durably saved');
  assert.equal(smartSearch(records, '26436', true).recordings.length, 2, 'Keypad search includes Rabbi names');
  assert.equal(smartSearch(records, '4252242', true).recordings.length, 2, 'Keypad search includes categories');
  assert.equal(smartSearch(records, '2643604252242', true).recordings.length, 2, 'Multiple words can cross metadata fields');
  assert.ok(smartSearch(records, '26437', true).approximate, 'Offer near matches for a mistyped keypad digit');
  assert.equal(smartSearch(records, 'please find Rabbi Cohen', false).recordings.length, 2);
  const session = buildSession(records, 20, { kind: 'rabbi', id: 'r' });
  assert.equal(session.reduce((sum, r) => sum + r.durationSeconds, 0), 1200);
  assert.equal(buildSession(records, 1).length, 0, 'Unknown or long audio must not overrun the session budget');
  assert.ok(buildSession(records, 10, {}, 2).reduce((sum, r) => sum + r.durationSeconds / 2, 0) <= 600);

  const library = createCallerLibrary({ read, write, secret: () => secret, now: () => clock, audioStatus: (id) => status.get(id) });
  const callerId = library.callerId('+12025550123');
  const source = normalizeCatalog({ recordings: records, featured: records, categories: [{ id: 'h', name: 'Halacha' }, { id: 'p', name: 'Parsha' }] });
  const menu = createHotlineMenu({ library, secret: () => secret, now: () => clock, getCatalog: async () => source, getHolidayNames: () => [], audioStatus: (id) => status.get(id), actionUrl: () => 'https://example.com/gather', audioBaseUrl: () => 'https://example.com' });
  const state = (xml) => {
    assert.doesNotMatch(xml, /<Hangup/);
    const action = xml.match(/<Gather[^>]+action="([^"]+)"/)[1].replace(/&amp;/g, '&');
    assert.ok(action.length < 1800, 'Callbacks remain compact');
    const token = new URL(action).searchParams.get('state');
    return { token, value: decodeToken(token, secret, clock) };
  };
  const step = async (xml, digit = '', extra = {}) => (await menu.respond({ token: state(xml).token, digit, callId: 'call', callerId, ...extra })).replace(/<sub alias="[^"]*">([^<]*)<\/sub>/g, '$1');
  const home = menu.voice('call');
  const browse = await step(home, '2');
  const typed = await step(await step(browse, '4'), '26436');
  assert.equal(state(typed).value.choices.length, 2);
  assert.match(await step(await step(browse, '4'), '99999999'), /No matching/);
  const voice = await step(browse, '6');
  assert.match(voice, /input="speech dtmf".*speechTimeout="auto"/);
  assert.equal(state(await step(voice, '', { speech: 'Find Rabbi Cohen', confidence: '0.9' })).value.choices.length, 2);
  const uncertain = await step(voice, '', { speech: 'Rabbi Cohen', confidence: '0.1' });
  assert.equal(state(uncertain).value.mode, 'voice-confirm');
  assert.equal(state(await step(uncertain, '1')).value.mode, 'recordings');
  assert.equal(state(await step(voice, '1')).value.mode, 'smart-search');
  let playing = await step(await step(browse, '5'), records[0].shiurNumber);
  assert.equal(state(playing).value.recordingId, 'a');
  const speed = await step(await step(playing, '8'), '4');
  playing = await step(speed, '4');
  assert.equal(state(playing).value.rate, 1.5);
  const audioToken = decodeToken(decodeURIComponent(playing.match(/<Play>[^<]+\/audio\/([^<]+)<\/Play>/)[1]), secret);
  assert.equal(audioToken.rate, 1.5);
  assert.equal((await library.get(callerId)).settings.rate, 1.5);
  const active = state(playing).value;
  status.set(active.playbackId, { startedAt: active.playedAt, duration: 600 });
  clock = active.playedAt + 10_000;
  const paused = await step(playing, '8');
  assert.equal(state(paused).value.offsetSeconds, 15, 'Bookmarks use source seconds at the selected rate');
  let tools = await step(paused, '6');
  assert.match(await step(tools, '4'), /shee-oor number/);
  assert.match(await step(tools, '2'), /Series followed/);
  const assigning = await step(await step(tools, '3'), '2');
  assert.match(await step(assigning, '2'), /Personal shortcut 2 saved/);
  const account = await step(await step(tools, '0'), '7');
  const shortcuts = await step(account, '7');
  assert.match(shortcuts, /Halacha series/);
  assert.equal(state(await step(shortcuts, '2')).value.choices.length, 2);
  const followed = await step(account, '6');
  playing = await step(followed, '1');
  assert.equal(state(playing).value.list.kind, 'series');
  assert.equal(state(playing).value.offsetSeconds, 15);
  tools = await step(await step(playing, '8'), '6');
  tools = await step(tools, '1');
  playing = await step(tools, '*');
  const automatic = state(playing).value;
  status.set(automatic.playbackId, { startedAt: automatic.playedAt, duration: 600 });
  clock = automatic.playedAt + 600_000 / automatic.rate;
  const next = await step(playing);
  assert.equal(state(next).value.recordingId, 'b', 'Auto advance follows chronological series order');
  assert.ok((await library.get(callerId)).completed.includes('a'));
  await library.finish(callerId, 'call', state(next).value.playedAt + 20_000);
  const profile = await library.get(callerId);
  const resume = menu.voice('call', '', profile.resume, null, profile.settings);
  assert.equal(state(resume).value.mode, 'resume-offer');
  assert.equal(state(await step(resume, '1')).value.recordingId, 'b');
  const freshMain = await step(resume, '2');
  const scope = await step(await step(freshMain, '2'), '7');
  const sessionList = await step(await step(scope, '1'), '20');
  const sessionPlayback = await step(sessionList, '1');
  assert.equal(state(sessionPlayback).value.autoNext, true);
  assert.equal(state(sessionPlayback).value.list.kind, 'session');
  assert.deepEqual((await library.get(library.callerId('+12025550124'))).shortcuts, {});

  const monitor = createHotlineMonitor({ read, write, now: () => clock });
  monitor.note('audio', 'a'); monitor.note('audio', 'a');
  await monitor.flush();
  const newMonitor = createHotlineMonitor({ read, write, now: () => clock });
  await newMonitor.load();
  assert.equal(newMonitor.summary()[0].count, 2);
  console.log('Smart/voice search, durable numbers, personal shortcuts, series, sessions, speed, bookmarks, automatic next and persistent monitoring passed');
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
