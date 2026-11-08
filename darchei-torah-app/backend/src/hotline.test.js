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
  playbackPrompt,
  selectionForDigit,
  selectionPrompt,
  say,
  spokenRecordingLabel,
  verifySignalWireSignature,
} = require('./hotline');
const { RestClient } = require('@signalwire/compatibility-api');

const secret = 'test-secret';
const recordings = [
  { id: 'drive-1', title: 'Latest One', streamUrl: '/api/recordings/drive-1', rabbiName: 'Rabbi Cohen', rabbiId: 'cohen' },
  { id: 'drive-2', title: 'Latest Two', streamUrl: '/api/recordings/drive-2', rabbiName: 'Rabbi Cohen', rabbiId: 'cohen', featured: true },
  { id: 'torahanytime-1', title: 'Pfeifer Shiur', streamUrl: 'https://audio.example/pfeifer.mp3', source: 'torahanytime', rabbiName: 'Rabbi Pfeifer', rabbiId: 'pfeifer' },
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

  const catalog = normalizeCatalog({ recordings, featured: [recordings[1]], parsha: [recordings[0]] });
  assert.equal(catalog.latest.length, 3);
  assert.equal(catalog.pfeifer[0].id, 'torahanytime-1');
  assert.equal(catalog.rabbis[0].recordings.length, 2);
  assert.equal(selectionForDigit(catalog.latest, '2').id, 'drive-2');
  assert.equal(selectionForDigit(catalog.latest, '9'), null);
  assert.equal(controlForDigit('1'), 'replay');
  assert.equal(controlForDigit('5'), 'rewind');
  assert.equal(controlForDigit('6'), 'forward');
  assert.equal(controlForDigit('9'), null);

  const menu = menuPrompt('https://example.com/gather', 'https://example.com/shivti-intro.mp3');
  assert.equal(menu.indexOf('<Play>https://example.com/shivti-intro.mp3</Play>') < menu.indexOf('Welcome to Shivti Torah.'), true);
  assert.match(menu, /Press 1 for featured shee-oor-im/);
  assert.match(menu, /Press 2 to browse by Rabbi/);
  assert.match(menu, /Press 3 for this week&apos;s Parsha/);
  assert.match(menu, /Press 4 for latest shee-oor-im/);
  assert.doesNotMatch(menu, /Press 5|Rabbi Pfeifer/);
  assert.match(menu, /<Say voice="man">Welcome to Shivti Torah\.<\/Say>/);
  const menuWithoutIntro = menuPrompt('https://example.com/gather');
  assert.doesNotMatch(menuWithoutIntro, /<Play>/);
  assert.doesNotMatch(menuPrompt('https://example.com/gather', 'http://example.com/intro.mp3'), /<Play>/);
  assert.deepEqual(menuSectionForDigit('1', catalog), ['Featured shiurim', catalog.featured]);
  assert.deepEqual(menuSectionForDigit('4', catalog), ['Latest shiurim', catalog.latest]);
  assert.equal(menuSectionForDigit('5', catalog), null);
  assert.match(say('Featured shiurim. Please choose a shiur.'), /Featured shee-oor-im\. Please choose a shee-oor\./);
  assert.doesNotMatch(say('Featured shiurim. Please choose a shiur.'), /\bshiurim?\b/);
  const selection = selectionPrompt(catalog.latest, 'Latest shiurim.');
  assert.match(selection, /Latest One/);
  const dateRecording = { ...recordings[0], title: 'Sunday Nov 8 2026 Weekly shiur - Rabbi Cohen' };
  assert.equal(spokenRecordingLabel(dateRecording), 'Sunday Nov 8 2026');
  assert.equal(spokenRecordingLabel(recordings[0]), 'Latest One');
  assert.equal(spokenRecordingLabel({ title: 'Sunday November 8 2026 Weekly shiur' }), 'Sunday November 8 2026 Weekly shiur');
  const playbackAction = 'https://example.com/api/hotline/gather?state=playback-token';
  const playback = playbackPrompt(playbackAction, dateRecording, 'https://example.com/audio');
  assert.match(playback, /<Gather input="dtmf" numDigits="1" timeout="4" action="https:\/\/example.com\/api\/hotline\/gather\?state=playback-token" method="POST"><Say voice="man">Now playing: Sunday Nov 8 2026\.<\/Say><Play>https:\/\/example.com\/audio<\/Play>/);
  assert.ok(playback.indexOf('<Play>') > playback.indexOf('<Gather'));
  assert.ok(playback.indexOf('</Play>') < playback.indexOf('</Gather>'));
  assert.match(playback, /Now playing/);
  assert.match(playback, /Press 5 to rewind where supported/);
  assert.match(playback, /Press 6 to fast-forward where supported/);
  assert.equal((playback.match(/<Say /g) || []).length, (playback.match(/<Say voice="man">/g) || []).length);
  assert.match(say('Test'), /^<Say voice="man">Test<\/Say>$/);
  assert.doesNotMatch(playback, /drive credentials|private key/i);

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
