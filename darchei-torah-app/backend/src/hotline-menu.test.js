const assert = require('node:assert/strict');
const { createCallerLibrary } = require('./hotline-library');
const { createHotlineMenu, pageItems } = require('./hotline-menu');
const { normalizeCatalog, decodeToken, encodeToken } = require('./hotline');

async function run() {
  const secret = 'menu-test-secret';
  let clock = Date.now();
  let unavailable = false;
  let requests = 0;
  const recordings = Array.from({ length: 1000 }, (_, index) => ({
    id: `recording-${index}`, streamUrl: '/audio', title: `Understanding the Mishnah, part ${index + 1}`,
    rabbiId: 'rabbi', rabbiName: 'Rabbi Cohen', categoryId: index % 2 ? 'biyun' : 'bekiyus',
    category: index % 2 ? 'Biyun' : 'Bekiyus', recordingDate: '2026-11-05', durationSeconds: 3600,
  }));
  for (const [index, duration] of [[0, 540], [2, 660], [4, 661]]) {
    recordings[index].durationSeconds = duration;
    recordings[index].categoryPath = [{ id: 'shmuzin', name: 'Shmuzin' }];
  }
  const catalog = normalizeCatalog({ recordings, featured: recordings, parsha: [recordings[0], recordings[1]], categories: [
    { id: 'kiddushin', name: 'Kiddushin' }, { id: 'bekiyus', name: 'Bekiyus', parentId: 'kiddushin' }, { id: 'biyun', name: 'Biyun', parentId: 'kiddushin' }, { id: 'shmuzin', name: 'Shmuzin' },
  ] });
  assert.equal(catalog.featured.length, 1000);
  assert.equal(catalog.rabbis[0].recordings.length, 1000);
  const storage = new Map();
  const library = createCallerLibrary({
    read: async (key) => storage.get(key), write: async (key, value) => storage.set(key, value),
    secret: () => secret, now: () => clock,
  });
  const callerId = library.callerId('+12025550123');
  const otherCaller = library.callerId('+12025550124');
  const options = { library, getCatalog: async () => { requests += 1; if (unavailable) throw new Error('Slow source'); return catalog; }, secret: () => secret, actionUrl: () => 'https://example.com/api/hotline/gather', audioBaseUrl: () => 'https://example.com', now: () => clock };
  const menu = createHotlineMenu(options);
  const multilingual = createHotlineMenu({ ...options, offerLanguages: true });
  function state(xml) {
    assert.match(xml, /actionOnEmptyResult="true" finishOnKey="#?"/);
    assert.doesNotMatch(xml, /<Hangup|Goodbye|Page [0-9]+ of|previous page|next page/i);
    const action = xml.match(/<Gather[^>]+action="([^"]+)"/)[1].replace(/&amp;/g, '&');
    assert.ok(action.length < 1600, 'Large catalogs must use compact callback URLs');
    const token = new URL(action).searchParams.get('state');
    return { token, value: decodeToken(token, secret, clock) };
  }
  const stepWith = (engine, xml, digit = '', callId = 'call-a', caller = null) => engine.respond({ digit, token: state(xml).token, callId, callerId: caller });
  const step = stepWith.bind(null, multilingual);
  const englishOnly = menu.voice('call-a', 'https://example.com/intro.mp3');
  assert.doesNotMatch(englishOnly, /language=|Para español/);
  assert.match(englishOnly, /<Say voice="Polly\.Joey">Welcome to Shivti Torah/);
  for (const key of ['9', '#']) {
    const response = await stepWith(menu, englishOnly, key);
    assert.doesNotMatch(response, /language=/);
    assert.equal(state(response).value.language, 'en');
  }
  const initial = multilingual.voice('call-a', 'https://example.com/intro.mp3');
  assert.match(initial, /<Play>https:\/\/example.com\/intro.mp3/);
  assert.ok(initial.indexOf('<Gather') < initial.indexOf('<Play>'), 'Keypad input works during the intro');
  assert.ok(initial.indexOf('<Play>') < initial.indexOf('Welcome to Shivti Torah'), 'Intro plays before the welcome');
  assert.ok(initial.indexOf('Para español, oprima nueve.') < initial.indexOf('Press 1 for Featured'));
  assert.ok(initial.indexOf('הַקִּישׁוּ סוּלָמִית') >= 0);
  assert.ok(initial.indexOf('הַקִּישׁוּ סוּלָמִית') < initial.indexOf('Para español, oprima nueve.'));
  const hebrew = await step(initial, '#');
  assert.match(hebrew, /<Say voice="gcloud\.he-IL-Standard-B" language="he-IL">ברוכים הבאים/);
  assert.doesNotMatch(hebrew, /<Play>|Press 1/);
  assert.equal(state(hebrew).value.language, 'he');
  assert.match(await step(hebrew, '#'), /Welcome to Shivti Torah/);
  const browseHebrew = await step(hebrew, '2');
  assert.match(browseHebrew, /לחיפוש לפי שם הרב/);
  const resultsHebrew = await step(await step(browseHebrew, '2'), '11526');
  assert.match(resultsHebrew, /שיעורים שהוקלטו בתאריך/);
  const playingHebrew = await step(resultsHebrew, '1');
  assert.match(playingHebrew, /השיעור המושמע כעת/);
  assert.match(await step(playingHebrew, '8'), /לחזרה של שלושים שניות/);
  assert.match(await step(hebrew, '7'), /החשבון שלי/);
  assert.match(await step(await step(hebrew, '0'), '1'), /עזרה לקו שבתי תורה/);
  const spanish = await step(initial, '9');
  assert.match(spanish, /<Say voice="Polly\.Enrique" language="es-ES">Bienvenido/);
  assert.doesNotMatch(spanish, /<Play>|Press 1/);
  assert.equal(state(spanish).value.language, 'es');
  assert.match(await step(spanish, '9'), /Welcome to Shivti Torah/);
  const exploreSpanish = await step(spanish, '2');
  assert.match(exploreSpanish, /Oprima 1 para buscar por nombre/);
  const dateSpanish = await step(exploreSpanish, '2');
  const resultsSpanish = await step(dateSpanish, '11526');
  assert.match(resultsSpanish, /5 de noviembre de 2026/);
  const playingSpanish = await step(resultsSpanish, '1');
  assert.match(playingSpanish, /Escuchando: Rabbi Cohen/);
  const controlsSpanish = await step(playingSpanish, '8');
  assert.match(controlsSpanish, /retroceder 30 segundos/);
  assert.match(await step(controlsSpanish, '8'), /guardar esta clase/);
  assert.match(await step(spanish, '7'), /Mi cuenta/);
  assert.match(await step(spanish, '5'), /Cuántos minutos tiene/);
  assert.match(await step(spanish, '3'), /Elija un rabino/);
  assert.match(await step(await step(spanish, '0'), '1'), /Ayuda de Shivti Torah/);
  assert.match(await step(spanish, '2', 'other-call'), /Welcome to Shivti Torah/);
  requests = 0;
  const home = await stepWith(menu, englishOnly);
  assert.doesNotMatch(home, /<Play>/);
  assert.equal(requests, 0, 'Main menu does not wait for the catalog');
  const shortcuts = await step(home, '0');
  assert.match(await step(shortcuts, '1'), /Lists continue automatically/);
  assert.match(await step(home, '6'), /Now playing/);
  const parsha = await step(home, '3');
  assert.match(parsha, /Press 1 for Rabbi Cohen/);
  assert.doesNotMatch(parsha, /Understanding the Mishnah/);
  const parshaRecordings = await step(parsha, '1');
  assert.match(parshaRecordings, /Biyun/);
  assert.doesNotMatch(parshaRecordings, /Understanding the Mishnah/);
  assert.match(await step(parshaRecordings, '*'), /Press 1 for Rabbi Cohen/);
  const shmuz = await step(home, '5');
  const timed = await step(shmuz, '10');
  assert.deepEqual(state(timed).value.choices, ['recording-0', 'recording-2']);
  assert.match(await step(shmuz, '2'), /no matching results/);
  const root = await step(home, '4');
  assert.match(root, /Press 1 for Kiddushin/g);
  assert.doesNotMatch(root, /Press 1 for Bekiyus/g);
  const children = await step(root, '1');
  assert.match(children, /Press 1 for Bekiyus/g);
  assert.match(children, /Press 2 for Biyun/);
  const list = await step(children, '1');
  assert.match(list, /500 shee-oo-rim/);
  assert.deepEqual(pageItems(recordings, 1).items.map((recording) => recording.id), recordings.slice(6, 12).map((recording) => recording.id));
  assert.match(list, /Press 1 for Rabbi Cohen\. Nov 5 2026\. Bekiyus/);
  assert.match(list, /timeout="2"/);
  let continuing = list;
  const heard = [];
  for (let index = 0; index < Math.ceil(500 / 6); index += 1) {
    const current = state(continuing).value;
    assert.equal(current.page, index);
    heard.push(...current.choices);
    if (index + 1 < Math.ceil(500 / 6)) continuing = await step(continuing);
  }
  assert.deepEqual(heard, recordings.filter((recording) => recording.categoryId === 'bekiyus').map((recording) => recording.id));
  assert.match(continuing, /Rabbi Cohen\. Nov 5 2026\. Bekiyus/);
  assert.match(continuing, /Press 9 to hear the list from the beginning/);
  assert.equal(state(await step(continuing, '9')).value.page, 0);
  assert.match(await step(list, '*'), /Press 1 for Bekiyus/g);
  assert.match(await step(children, '*'), /Press 1 for Kiddushin/g);
  catalog.recordings.reverse();
  const stableSelection = await step(list, '1');
  assert.equal(state(stableSelection).value.recordingId, 'recording-0', 'Selections must match what the caller heard even after a catalog reorder');
  catalog.recordings.reverse();
  let playing = await step(list, '1');
  let playingState = state(playing).value;
  assert.match(playing, /Now playing: Rabbi Cohen\. Nov 5 2026\. Bekiyus/);
  assert.match(playing, /<Play>/);
  clock = playingState.playedAt + 60_000;
  playing = await step(playing, '1');
  assert.equal(state(playing).value.offsetSeconds, 30, 'Rewind follows elapsed playback time');
  clock = state(playing).value.playedAt + 20_000;
  const paused = await step(playing, '2');
  assert.doesNotMatch(paused, /<Play>/);
  assert.equal(state(paused).value.offsetSeconds, 50);
  clock += 20 * 60_000;
  const resumed = await step(paused, '2');
  assert.equal(state(resumed).value.offsetSeconds, 50, 'Time spent paused must not advance playback');
  const replayed = await step(resumed, '#');
  assert.equal(state(replayed).value.offsetSeconds, 0);
  const next = await step(replayed, '5');
  assert.equal(state(next).value.recordingId, 'recording-2');
  const help = await step(next, '8');
  assert.match(help, /2 to pause or resume/);
  assert.equal(state(help).value.paused, true);
  unavailable = true;
  const returningHome = await step(next, '0');
  assert.match(returningHome, /Press 7 for My Account/);
  const pending = await step(home, '4');
  assert.equal(state(pending).value.mode, 'loading');
  let waiting = pending;
  for (let index = 0; index < 30; index += 1) waiting = await step(waiting);
  assert.equal(state(waiting).value.mode, 'loading');
  assert.equal(state(await step(waiting, '0')).value.mode, 'main');
  unavailable = false;
  assert.match(await step(waiting), /Press 1 for Kiddushin/g);
  const continued = await step(await step(returningHome, '7'), '3');
  assert.equal(state(continued).value.recordingId, state(next).value.recordingId);
  const otherCall = await step(continued, '1', 'call-b');
  assert.equal(state(otherCall).value.mode, 'main');
  const expired = encodeToken({ v: 2, mode: 'recordings', callId: 'call-a' }, secret, clock - 7 * 60 * 60_000);
  state(await menu.respond({ token: expired, callId: 'call-a', digit: '1' }));
  for (const xml of [home, root, children, list, playing, paused]) {
    for (const digit of ['', '0', '*', '#', '1', '2', '3', '4', '5', '6', '7', '8', '9']) state(await step(xml, digit));
  }
  const search = await step(shortcuts, '2');
  assert.match(search, /numDigits="24"/);
  const searchResults = await step(search, '6474624');
  assert.match(searchResults, /Rabbi Cohen\. Nov 5 2026/);
  assert.doesNotMatch(searchResults, /Understanding the Mishnah/);
  assert.match(await step(search, '99'), /no matching results/);
  const browse = await step(home, '2');
  assert.match(browse, /Press 1 to search by Rabbi last name/);
  const rabbiSearch = await step(browse, '1');
  assert.match(rabbiSearch, /numDigits="3"/);
  assert.match(await step(rabbiSearch, '264'), /Press 1 for Rabbi Cohen/);
  assert.match(await step(rabbiSearch, '722'), /no matching results/);
  const dates = await step(browse, '2');
  assert.match(dates, /finishOnKey="#"/);
  const dateResults = await step(dates, '11526');
  assert.match(dateResults, /November 5, 2026/);
  assert.match(dateResults, /1000 shee-oo-rim/);
  assert.match(dateResults, /Rabbi Cohen\. Nov 5 2026/);
  assert.equal(state(await step(dates, '110526')).value.list.id, '2026-11-05');
  assert.match(await step(dates, '011526'), /January 15, 2026/);
  assert.match(await step(dates, '23026'), /date is invalid/);
  assert.match(await step(dates, '110626'), /No shee-oo-rim were found/);
  assert.equal(state(await step(dateResults, '*')).value.mode, 'dates');
  const started = await step(list, '1', 'call-a', callerId);
  const controls = await step(started, '8', 'call-a', callerId);
  const saving = await step(controls, '8', 'call-a', callerId);
  assert.match(await step(saving, '1', 'call-a', callerId), /Saved to favorites/);
  assert.match(await step(saving, '2', 'call-a', callerId), /Saved to favorites/);
  const favorites = await step(home, '7', 'call-a', callerId);
  assert.match(await step(favorites, '1', 'call-a', callerId), /Rabbi Cohen\. Nov 5 2026\. Bekiyus/);
  assert.match(await step(favorites, '2', 'call-a', callerId), /Rabbi Cohen/);
  const restarted = await step(saving, '3', 'call-a', callerId);
  clock = state(restarted).value.playedAt + 38_000;
  await library.finish(callerId, 'call-a');
  const freshCall = menu.voice('new-call');
  const bookmark = await step(await step(freshCall, '7', 'new-call', callerId), '3', 'new-call', callerId);
  assert.equal(state(bookmark).value.offsetSeconds, 38);
  assert.match(await step(await step(freshCall, '7', 'new-call', otherCaller), '3', 'new-call', otherCaller), /no saved listening position/);
  assert.ok([...storage.entries()].every(([key, bytes]) => !key.includes('12025550123') && !bytes.includes('recording-0')));
  console.log('Hotline continuous lists, titles, long calls, pause/resume, seeking, isolation, and loading recovery passed');
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
