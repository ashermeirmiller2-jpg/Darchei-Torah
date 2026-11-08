const crypto = require('node:crypto');
const { RestClient } = require('@signalwire/compatibility-api');

const maxMenuItems = 9;
const tokenLifetimeSeconds = 15 * 60;

function isHotlineEnabled(env = process.env) {
  let baseUrl;
  let voiceUrl;
  let gatherUrl;
  try {
    baseUrl = new URL(String(env.HOTLINE_PUBLIC_BASE_URL || '').trim());
    voiceUrl = new URL(String(env.SIGNALWIRE_VOICE_WEBHOOK_URL || '').trim());
    gatherUrl = new URL(String(env.SIGNALWIRE_GATHER_WEBHOOK_URL || '').trim());
  } catch {
    return false;
  }
  const secure = (url) => url.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(url.hostname);
  return env.HOTLINE_ENABLED === 'true'
    && Boolean(String(env.SIGNALWIRE_SIGNING_KEY || '').trim())
    && Boolean(String(env.SIGNALWIRE_VOICE_WEBHOOK_URL || '').trim())
    && Boolean(String(env.SIGNALWIRE_GATHER_WEBHOOK_URL || '').trim())
    && secure(baseUrl) && secure(voiceUrl) && secure(gatherUrl);
}

function xmlEscape(value) {
  return String(value || '').replace(/[<>&'"]/g, (character) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;',
  }[character]));
}

function twiml(parts) {
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${parts.join('')}</Response>`;
}

function say(text, options = {}) {
  const voice = xmlEscape(options.voice || 'man');
  const spokenText = String(text || '')
    .replace(/\bshiurim\b/gi, 'shee-oor-im')
    .replace(/\bshiur\b/gi, 'shee-oor');
  return `<Say voice="${voice}">${xmlEscape(spokenText)}</Say>`;
}

function gather(action, prompt, options = {}) {
  const digits = options.digits || 1;
  const timeout = options.timeout || 4;
  return `<Gather input="dtmf" numDigits="${digits}" timeout="${timeout}" action="${xmlEscape(action)}" method="POST">${prompt}</Gather>`;
}

function redirect(url) {
  return `<Redirect method="POST">${xmlEscape(url)}</Redirect>`;
}

function tokenSignature(value, secret) {
  return crypto.createHmac('sha256', secret).update(value).digest('base64url');
}

function encodeToken(payload, secret, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(now / 1000) + tokenLifetimeSeconds })).toString('base64url');
  return `${body}.${tokenSignature(body, secret)}`;
}

function decodeToken(token, secret, now = Date.now()) {
  const [body, signature] = String(token || '').split('.');
  if (!body || !signature || !/^[A-Za-z0-9_-]+$/.test(body) || !/^[A-Za-z0-9_-]+$/.test(signature)) return null;
  const expected = tokenSignature(body, secret);
  if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return Number(payload.exp) >= Math.floor(now / 1000) ? payload : null;
  } catch {
    return null;
  }
}

function verifySignalWireSignature({ signature, signingKey, url, params = {} }) {
  if (!signature || !signingKey || !url || !params || typeof params !== 'object') return false;
  return RestClient.validateRequest(signingKey, signature, url, params);
}

function exactWebhookUrl(configuredUrl, requestUrl) {
  try {
    const configured = new URL(String(configuredUrl || ''));
    const request = new URL(String(requestUrl || ''), configured.origin);
    if (request.pathname !== configured.pathname) return null;
    configured.search = request.search;
    return configured.toString();
  } catch {
    return null;
  }
}

function recordingLabel(recording) {
  const title = String(recording?.title || recording?.name || '').trim();
  return title || 'Untitled shiur';
}

function spokenRecordingLabel(recording) {
  const label = recordingLabel(recording);
  const datePrefix = label.match(/^(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}\s+\d{4}\b/i);
  return datePrefix ? datePrefix[0] : label;
}

function selectionPrompt(items, intro) {
  const lines = items.slice(0, maxMenuItems).map((item, index) => `${index + 1}. ${spokenRecordingLabel(item)}`);
  return `${say(intro)}${lines.map((line) => say(line)).join('')}${say('Enter a number to listen. Press 9 to repeat or 0 for the main menu.')}`;
}

function validIntroAudioUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function menuPrompt(actionUrl, introAudioUrl = process.env.HOTLINE_INTRO_AUDIO_URL) {
  const intro = validIntroAudioUrl(introAudioUrl);
  return twiml([
    ...(intro ? [`<Play>${xmlEscape(intro)}</Play>`] : []),
    say('Welcome to Shivti Torah.'),
    gather(actionUrl, [
      say('Press 1 for featured shiurim.'),
      say('Press 2 to browse by Rabbi.'),
      say("Press 3 for this week's Parsha."),
      say('Press 4 for latest shiurim.'),
      say('Press 9 to repeat this menu, or 0 for the main menu.'),
    ].join('')),
  ]);
}

function menuSectionForDigit(digit, catalog) {
  return ({
    '1': ['Featured shiurim', catalog.featured],
    '3': ["This week's Parsha", catalog.parsha],
    '4': ['Latest shiurim', catalog.latest],
  })[String(digit)] || null;
}

function playbackPrompt(actionUrl, recording, audioUrl) {
  return twiml([
    gather(actionUrl, [
      say(`Now playing: ${spokenRecordingLabel(recording)}.`),
      `<Play>${xmlEscape(audioUrl)}</Play>`,
      say('Press 1 to replay.'),
      say('Press 2 for the next shiur.'),
      say('Press 3 for the previous shiur.'),
      say('Press 4 to return to the menu.'),
      say('Press 5 to rewind where supported.'),
      say('Press 6 to fast-forward where supported.'),
    ].join('')),
  ]);
}

function normalizeCatalog(catalog) {
  const recordings = Array.isArray(catalog?.recordings) ? catalog.recordings.filter((recording) => recording?.id && recording?.streamUrl) : [];
  return {
    latest: recordings.slice(0, maxMenuItems),
    featured: (catalog?.featured || recordings.filter((recording) => recording.featured)).slice(0, maxMenuItems),
    parsha: (catalog?.parsha || []).slice(0, maxMenuItems),
    pfeifer: recordings.filter((recording) => recording.source === 'torahanytime' || /pfeifer/i.test(`${recording.rabbiName || ''} ${recording.category || ''}`)).slice(0, maxMenuItems),
    rabbis: [...new Map(recordings.map((recording) => [recording.rabbiId || recording.rabbiName || 'unknown', { id: recording.rabbiId || recording.rabbiName || 'unknown', name: recording.rabbiName || 'Other', recordings: [] }])).values()].map((rabbi) => ({ ...rabbi, recordings: recordings.filter((recording) => (recording.rabbiId || recording.rabbiName || 'unknown') === rabbi.id).slice(0, maxMenuItems) })).filter((rabbi) => rabbi.recordings.length),
  };
}

function selectionForDigit(items, digit) {
  const index = Number(digit) - 1;
  return Number.isInteger(index) && index >= 0 && index < items.length ? items[index] : null;
}

function controlForDigit(digit) {
  return ({
    '1': 'replay',
    '2': 'next',
    '3': 'previous',
    '4': 'menu',
    '5': 'rewind',
    '6': 'forward',
  })[String(digit)] || null;
}

function audioTokenFor(recording, secret) {
  if (recording.source === 'torahanytime' && /^https?:\/\//i.test(String(recording.streamUrl))) {
    return encodeToken({ kind: 'external', url: recording.streamUrl }, secret);
  }
  return encodeToken({ kind: 'drive', id: recording.id }, secret);
}

module.exports = {
  audioTokenFor,
  controlForDigit,
  decodeToken,
  encodeToken,
  exactWebhookUrl,
  gather,
  isHotlineEnabled,
  maxMenuItems,
  menuPrompt,
  menuSectionForDigit,
  normalizeCatalog,
  playbackPrompt,
  recordingLabel,
  spokenRecordingLabel,
  redirect,
  selectionForDigit,
  selectionPrompt,
  say,
  twiml,
  verifySignalWireSignature,
  xmlEscape,
};
