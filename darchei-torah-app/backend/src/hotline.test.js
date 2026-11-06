const assert = require('node:assert/strict');
const {
  audioTokenFor,
  controlForDigit,
  decodeToken,
  encodeToken,
  isHotlineEnabled,
  menuPrompt,
  normalizeCatalog,
  playbackPrompt,
  selectionForDigit,
  selectionPrompt,
  verifyTwilioSignature,
} = require('./hotline');

const secret = 'test-secret';
const recordings = [
  { id: 'drive-1', title: 'Latest One', streamUrl: '/api/recordings/drive-1', rabbiName: 'Rabbi Cohen', rabbiId: 'cohen' },
  { id: 'drive-2', title: 'Latest Two', streamUrl: '/api/recordings/drive-2', rabbiName: 'Rabbi Cohen', rabbiId: 'cohen', featured: true },
  { id: 'torahanytime-1', title: 'Pfeifer Shiur', streamUrl: 'https://audio.example/pfeifer.mp3', source: 'torahanytime', rabbiName: 'Rabbi Pfeifer', rabbiId: 'pfeifer' },
];

function run() {
  assert.equal(isHotlineEnabled({ HOTLINE_ENABLED: 'false', TWILIO_AUTH_TOKEN: 'token', HOTLINE_PUBLIC_BASE_URL: 'https://example.com' }), false);
  assert.equal(isHotlineEnabled({ HOTLINE_ENABLED: 'true', TWILIO_AUTH_TOKEN: 'token', HOTLINE_PUBLIC_BASE_URL: 'https://example.com' }), true);
  assert.equal(isHotlineEnabled({ HOTLINE_ENABLED: 'true', TWILIO_AUTH_TOKEN: 'token', HOTLINE_PUBLIC_BASE_URL: 'http://example.com' }), false);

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
  assert.equal(controlForDigit('6'), 'rewind');
  assert.equal(controlForDigit('9'), null);

  const menu = menuPrompt('https://example.com/gather');
  assert.match(menu, /Press 1 for the latest shiurim/);
  assert.match(menu, /Press 5 for Rabbi Pfeifer/);
  const selection = selectionPrompt(catalog.latest, 'Latest shiurim.');
  assert.match(selection, /Latest One/);
  const playback = playbackPrompt('https://example.com/control', recordings[0], 'https://example.com/audio');
  assert.match(playback, /<Play>https:\/\/example.com\/audio<\/Play>/);
  assert.match(playback, /rewind 30 seconds/);
  assert.doesNotMatch(playback, /drive credentials|private key/i);

  const url = 'https://example.com/api/hotline/voice';
  const params = { CallSid: 'CA123', Digits: '1' };
  const crypto = require('node:crypto');
  const signature = crypto.createHmac('sha1', secret).update(`${url}CallSidCA123Digits1`).digest('base64');
  assert.equal(verifyTwilioSignature({ signature, authToken: secret, url, params }), true);
  assert.equal(verifyTwilioSignature({ signature: 'bad', authToken: secret, url, params }), false);

  assert.match(audioTokenFor(recordings[0], secret), /^ey/);
  assert.deepEqual(decodeToken(audioTokenFor(recordings[2], secret), secret).kind, 'external');
  console.log('hotline menu, playback, security, and error handling tests passed');
}

run();
