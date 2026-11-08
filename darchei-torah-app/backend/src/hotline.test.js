const assert = require('node:assert/strict');
const {
  audioTokenFor,
  controlForDigit,
  decodeToken,
  encodeToken,
  exactWebhookUrl,
  isHotlineEnabled,
  menuPrompt,
  menuSectionForDigit,
  normalizeCatalog,
  categorySelectionPrompt,
  playbackOffset,
  playbackPrompt,
  selectionForDigit,
  selectionPrompt,
  say,
  spokenRecordingLabel,
  spokenRecordingSummary,
  verifySignalWireSignature,
} = require('./hotline');
const { RestClient } = require('@signalwire/compatibility-api');

const secret = 'test-secret';
const recordings = [
  { id: 'drive-1', title: 'Sunday Nov 8 2026 Long original title', streamUrl: '/api/recordings/drive-1', recordingDate: '2026-11-08', rabbiName: 'Rabbi Cohen', rabbiId: 'cohen', categoryId: 'halacha', category: 'Halacha', categoryPath: [{ id: 'halacha', name: 'Halacha' }], durationSeconds: 600 },
  { id: 'drive-2', title: 'Saturday Nov 7 2026 Another long title', streamUrl: '/api/recordings/drive-2', recordingDate: '2026-11-07', rabbiName: 'Rabbi Cohen', rabbiId: 'cohen', categoryId: 'emunah', category: 'Emunah', categoryPath: [{ id: 'emunah', name: 'Emunah' }], featured: true, durationSeconds: 600 },
  { id: 'torahanytime-1', title: 'Wednesday Nov 5 2026 Pfeifer title', streamUrl: 'https://audio.example/pfeifer.mp3', source: 'torahanytime', recordingDate: '2026-11-05', rabbiName: 'Rabbi Pfeifer', rabbiId: 'pfeifer', categoryId: 'halacha', category: 'Halacha', categoryPath: [{ id: 'halacha', name: 'Halacha' }], durationSeconds: 600 },
];

function run() {
  const enabledEnv = {
    HOTLINE_ENABLED: 'true',
    SIGNALWIRE_SIGNING_KEY: secret,
    HOTLINE_PUBLIC_BASE_URL: 'https://example.com',
    SIGNALWIRE_VOICE_WEBHOOK_URL: 'https://example.com/api/hotline/voice',
    SIGNALWIRE_GATHER_WEBHOOK_URL: 'https://example.com/api/hotline/gather',
  };
  assert.equal(isHotlineEnabled({ ...enabledEnv, HOTLINE_ENABLED: 'false' }), false);
  assert.equal(isHotlineEnabled(enabledEnv), true);
  assert.equal(isHotlineEnabled({ ...enabledEnv, SIGNALWIRE_SIGNING_KEY: '' }), false);
  assert.equal(isHotlineEnabled({ ...enabledEnv, SIGNALWIRE_VOICE_WEBHOOK_URL: 'http://example.com/api/hotline/voice' }), false);

  const token = encodeToken({ id: 'drive-1' }, secret, 1_000_000);
  assert.deepEqual(decodeToken(token, secret, 1_000_001), { id: 'drive-1', exp: 1_900 });
  assert.equal(decodeToken(`${token}x`, secret, 1_000_001), null);
  assert.equal(decodeToken(encodeToken({ id: 'old' }, secret, 1_000_000), secret, 2_000_000), null);

  const catalog = normalizeCatalog({
    recordings,
    featured: [recordings[1]],
    parsha: [recordings[0]],
    categories: [{ id: 'halacha', name: 'Halacha' }, { id: 'emunah', name: 'Emunah' }],
  });
  assert.equal(catalog.pfeifer[0].id, 'torahanytime-1');
  assert.equal(catalog.rabbis[0].recordings.length, 2);
  assert.equal(catalog.categories.length, 2);
  assert.equal(selectionForDigit(catalog.categories, '1').id, 'halacha');
  assert.deepEqual(catalog.categories[0].recordingIds, ['drive-1', 'torahanytime-1']);
  assert.equal(controlForDigit('1'), -30);
  assert.equal(controlForDigit('3'), 30);
  assert.equal(controlForDigit('4'), -60);
  assert.equal(controlForDigit('6'), 60);
  assert.equal(controlForDigit('7'), -300);
  assert.equal(controlForDigit('9'), 300);
  assert.equal(controlForDigit('*'), 'previous-menu');
  assert.equal(controlForDigit('2'), null);
  assert.equal(playbackOffset(10, -30, 600), 0);
  assert.equal(playbackOffset(10, 30, 600), 40);
  assert.equal(playbackOffset(590, 300, 600), 600);
  assert.equal(playbackOffset(10, 30, null), null);
  const playbackState = {
    mode: 'playback',
    ids: ['drive-1'],
    index: 0,
    offsetSeconds: 30,
    returnMenu: { kind: 'category', id: 'halacha', ids: ['drive-1'], prompt: 'Halacha.' },
  };
  const signedPlaybackState = encodeToken(playbackState, secret, 1_000_000);
  assert.deepEqual(decodeToken(signedPlaybackState, secret, 1_000_001), { ...playbackState, exp: 1_900 });

  const menu = menuPrompt('https://example.com/gather', 'https://example.com/shivti-intro.mp3');
  assert.equal(menu.indexOf('<Play>https://example.com/shivti-intro.mp3</Play>') < menu.indexOf('Welcome to Shivti Torah.'), true);
  assert.match(menu, /Press 1 for featured shee-oor-im/);
  assert.match(menu, /Press 2 to browse by Rabbi/);
  assert.match(menu, /Press 3 to browse by Category/);
  assert.match(menu, /Press 4 for this week&apos;s Parsha/);
  assert.doesNotMatch(menu, /Press 5|Rabbi Pfeifer/);
  assert.match(menu, /<Say voice="man">Welcome to Shivti Torah\.<\/Say>/);
  const menuWithoutIntro = menuPrompt('https://example.com/gather');
  assert.doesNotMatch(menuWithoutIntro, /<Play>/);
  assert.doesNotMatch(menuPrompt('https://example.com/gather', 'http://example.com/intro.mp3'), /<Play>/);
  assert.deepEqual(menuSectionForDigit('1', catalog), ['Featured shiurim', catalog.featured]);
  assert.deepEqual(menuSectionForDigit('4', catalog), ["This week's Parsha", catalog.parsha]);
  assert.equal(menuSectionForDigit('5', catalog), null);
  assert.match(categorySelectionPrompt(catalog.categories), /Choose a category/);
  assert.match(say('Featured shiurim. Please choose a shiur.'), /Featured shee-oor-im\. Please choose a shee-oor\./);
  assert.doesNotMatch(say('Featured shiurim. Please choose a shiur.'), /\bshiurim?\b/);
  assert.equal(spokenRecordingSummary(recordings[0]), 'Nov 8. Rabbi Cohen. Halacha');
  assert.equal(spokenRecordingSummary({ title: 'No metadata title' }), '');
  const selection = selectionPrompt(catalog.featured, 'Featured shiurim.');
  assert.match(selection, /Nov 7\. Rabbi Cohen\. Emunah/);
  assert.doesNotMatch(selection, /Another long title/);
  const dateRecording = { ...recordings[0], title: 'Sunday Nov 8 2026 Weekly shiur - Rabbi Cohen' };
  assert.equal(spokenRecordingLabel(dateRecording), 'Sunday Nov 8 2026');
  assert.equal(spokenRecordingLabel(recordings[0]), 'Sunday Nov 8 2026');
  assert.equal(spokenRecordingLabel({ title: 'Sunday November 8 2026 Weekly shiur' }), 'Sunday November 8 2026 Weekly shiur');
  const playbackAction = 'https://example.com/api/hotline/gather?state=playback-token';
  const playback = playbackPrompt(playbackAction, dateRecording, 'https://example.com/audio');
  assert.match(playback, /<Gather input="dtmf" numDigits="1" timeout="15" action="https:\/\/example.com\/api\/hotline\/gather\?state=playback-token" method="POST"><Say voice="man">Now playing: Nov 8\. Rabbi Cohen\. Halacha\.<\/Say><Play>https:\/\/example.com\/audio<\/Play>/);
  assert.ok(playback.indexOf('<Play>') > playback.indexOf('<Gather'));
  assert.ok(playback.indexOf('</Play>') < playback.indexOf('</Gather>'));
  assert.match(playback, /Now playing/);
  assert.match(playback, /Press 1 to go back 30 seconds/);
  assert.match(playback, /Press 9 to go forward 5 minutes/);
  assert.doesNotMatch(playback, /Press 2|Press 5 to|Press 4 to return to the menu/);
  assert.equal((playback.match(/<Say /g) || []).length, (playback.match(/<Say voice="man">/g) || []).length);
  assert.match(say('Test'), /^<Say voice="man">Test<\/Say>$/);
  assert.doesNotMatch(playback, /drive credentials|private key/i);
  assert.equal(decodeToken(audioTokenFor(recordings[0], secret, 30), secret).offsetSeconds, 30);

  const url = 'https://example.com/api/hotline/voice';
  const params = { CallSid: 'CA123', Digits: '1' };
  const crypto = require('node:crypto');
  const signatureData = Object.keys(params).sort().reduce((result, key) => `${result}${key}${params[key]}`, url);
  const signature = crypto.createHmac('sha1', secret).update(signatureData).digest('base64');
  assert.equal(verifySignalWireSignature({ signature, signingKey: secret, url, params }), true);
  assert.equal(verifySignalWireSignature({ signature: 'bad', signingKey: secret, url, params }), false);
  assert.equal(verifySignalWireSignature({ signature: undefined, signingKey: secret, url, params }), false);
  assert.equal(exactWebhookUrl('https://example.com/api/hotline/gather', '/api/hotline/gather?state=abc'), 'https://example.com/api/hotline/gather?state=abc');
  assert.equal(exactWebhookUrl('https://example.com/api/hotline/gather', '/api/hotline/voice?state=abc'), null);

  assert.match(audioTokenFor(recordings[0], secret), /^ey/);
  assert.deepEqual(decodeToken(audioTokenFor(recordings[2], secret), secret).kind, 'external');
  console.log('hotline menu, playback, security, and error handling tests passed');
}

run();


// Exercise the production menu handler without Drive/network dependencies.
async function runNavigation() {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const hotline = require('./hotline');
  const catalog = normalizeCatalog({
    categories: [
      { id: 'kiddushin', name: 'Kiddushin' },
      { id: 'bekiyus', name: 'Bekiyus', parentId: 'kiddushin' },
      { id: 'biyun', name: 'Biyun', parentId: 'kiddushin' },
      { id: 'empty', name: 'Empty' },
    ],
    recordings: [
      { ...recordings[0], id: 'bekiyus-a', categoryId: 'bekiyus', categoryPath: [] },
      { ...recordings[1], id: 'biyun-a', categoryId: 'biyun', categoryPath: [] },
    ],
  });
  assert.deepEqual(hotline.categoryMenuItems(catalog).map((item) => item.id), ['kiddushin']);
  assert.deepEqual(hotline.categoryMenuItems(catalog, 'kiddushin').map((item) => item.id), ['bekiyus', 'biyun']);
  assert.deepEqual(catalog.categories[0].recordingIds, ['bekiyus-a', 'biyun-a']);
  const mixed = { ...catalog, recordings: [...catalog.recordings, { ...recordings[0], categoryId: 'kiddushin' }] };
  assert.equal(hotline.categoryMenuItems(mixed, 'kiddushin').at(-1).recordingsOnly, true);
  const routes = new Map();
  let catalogFailure = false;
  let catalogStall = false;
  const cache = { value: null };
  const url = (pathname, state) => `https://example.com${pathname}${state ? `?state=${encodeToken(state, secret)}` : ''}`;
  const source = fs.readFileSync(require.resolve('./server'), 'utf8');
  vm.runInNewContext(source.slice(source.indexOf('function hotlineRecordingMap'), source.indexOf("app.get('/api/hotline/audio/:token'")), {
    ...hotline,
    console,
    process: { env: {} },
    app: { post: (path, handler) => routes.set(path, handler) },
    hotlineUrl: url,
    hotlineBaseUrl: () => 'https://example.com',
    hotlineSecret: () => secret,
    hotlineRequestIsValid: () => true,
    isHotlineEnabled: () => true,
    getHotlineCatalog: async () => {
      if (catalogFailure) throw new Error('Drive unavailable');
      if (catalogStall) return new Promise(() => {});
      return catalog;
    },
    hotlineCatalogCache: cache,
    setTimeout: (callback, delay) => {
      assert.equal(delay, 8000);
      return setTimeout(callback, catalogStall ? 0 : delay);
    },
    clearTimeout,
    safeErrorCode: (error) => error.message,
  });
  async function choose(action, digit, redirects = 0) {
    const parsed = new URL(action.replace(/&amp;/g, '&'));
    let xml;
    const response = { type() { return this; }, set() { return this; }, send(body) { xml = body; } };
    await routes.get(parsed.pathname)({ body: digit === undefined ? {} : { Digits: digit }, query: Object.fromEntries(parsed.searchParams) }, response);
    if (!xml.includes('<Gather')) {
      const redirect = xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/);
      assert.ok(redirect, 'Every call response must listen or redirect to a menu');
      assert.ok(redirects < 3, 'Menu recovery must not loop through redirects');
      return choose(redirect[1], undefined, redirects + 1);
    }
    assert.match(xml, /<Gather/);
    assert.match(xml, /timeout="15"/);
    assert.match(xml, /<\/Gather><Redirect method="POST">/);
    return xml;
  }
  const action = (xml) => xml.match(/<Gather[^>]* action="([^"]+)"/)[1];
  const root = await choose(url('/api/hotline/gather'), '3');
  assert.match(root, /1\. Kiddushin/);
  assert.doesNotMatch(root, /Bekiyus|Biyun/);
  const children = await choose(action(root), '1');
  assert.match(children, /1\. Bekiyus/);
  assert.match(children, /2\. Biyun/);
  assert.doesNotMatch(children, /1\. Kiddushin/);
  const repeated = await choose(action(children));
  assert.match(repeated, /2\. Biyun/);
  assert.match(await choose(action(repeated), '*'), /1\. Kiddushin/);
  const list = await choose(action(repeated), '2');
  const repeatedList = await choose(action(list));
  const playing = await choose(action(repeatedList), '1');
  assert.match(playing, /<Play>/);
  assert.match(await choose(action(playing), '*'), /Please choose|Biyun/);
  assert.doesNotMatch(await choose(action(playing)), /<Play>/);
  assert.match(await choose(action(list), '*'), /1\. Bekiyus/);
  const main = await choose(url('/api/hotline/gather'));
  const rabbis = await choose(action(main), '2');
  assert.match(await choose(action(rabbis)), /Browse by Rabbi/);
  assert.match(await choose(action(root), '8'), /1\. Kiddushin/);
  const expired = url('/api/hotline/gather', { mode: 'categories' }).replace(/state=.*/, `state=${encodeToken({ mode: 'categories' }, secret, 0)}`);
  assert.match(await choose(expired, '1'), /Welcome to Shivti Torah/);
  // Every invalid input and repeated timeout must retain a listening menu.
  for (const xml of [main, root, children, list, rabbis, playing]) {
    for (const digit of ['#', '5', '0', '9', undefined]) {
      await choose(action(xml), digit);
    }
  }
  let waiting = children;
  for (let count = 0; count < 25; count += 1) waiting = await choose(action(waiting));
  catalogFailure = true;
  assert.match(await choose(action(main), '3'), /try your selection again/);
  assert.match(await choose(action(main), '0'), /Welcome to Shivti Torah/);
  assert.match(await choose(action(main)), /Welcome to Shivti Torah/);
  cache.value = catalog;
  assert.match(await choose(action(main), '3'), /1\. Kiddushin/);
  cache.value = null;
  catalogFailure = false;
  catalogStall = true;
  assert.match(await choose(action(main), '3'), /try your selection again/);
  catalogStall = false;
  assert.match(await choose(action(main), '3'), /1\. Kiddushin/);
  console.log('hotline timeout recovery and nested category navigation tests passed');
}
runNavigation().catch((error) => { console.error(error); process.exitCode = 1; });
