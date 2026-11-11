const crypto = require('node:crypto');

const alphabet = '22233344455566677778889999';
const dateFormatter = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });

function titleKeys(title) {
  return String(title || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .split(/[^a-z]+/).filter(Boolean)
    .map((word) => [...word].map((letter) => alphabet[letter.charCodeAt(0) - 97]).join(''));
}

function indexLibrary(recordings) {
  const dates = new Map();
  const titles = [];
  for (const recording of recordings) {
    const words = titleKeys(recording.title || recording.name);
    if (words.length) titles.push({ recording, words });
    const day = String(recording.recordingDate || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day))) continue;
    if (!dates.has(day)) dates.set(day, []);
    dates.get(day).push(recording);
  }
  return {
    recordingsById: new Map(recordings.map((recording) => [recording.id, recording])),
    dates,
    dateChoices: [...dates.keys()].sort().reverse().map((id) => ({ id, name: dateFormatter.format(new Date(id)) })),
    search: (digits) => titles.filter(({ words }) => words.some((word) => word.startsWith(digits))).map(({ recording }) => recording),
  };
}

function createCallerLibrary({ read, write, secret, log = () => {}, now = Date.now }) {
  const pending = new Map();
  const activeCalls = new Map();
  const empty = () => ({ recordings: [], rabbis: [], resume: null });
  const key = (purpose) => crypto.createHmac('sha256', secret()).update(purpose).digest();
  function callerId(number) {
    const normalized = String(number || '').replace(/[\s().-]/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(normalized)) return null;
    return crypto.createHmac('sha256', key('hotline caller lookup')).update(normalized).digest('hex');
  }
  const file = (id) => `hotline-library/${id}.bin`;
  function encrypt(id, value) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key('hotline caller profile encryption'), iv);
    cipher.setAAD(Buffer.from(id));
    const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), body]);
  }
  async function load(id) {
    if (!id) return empty();
    const bytes = await read(file(id));
    if (!bytes) return empty();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key('hotline caller profile encryption'), bytes.subarray(0, 12));
    decipher.setAAD(Buffer.from(id));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8'));
  }
  async function get(id) {
    if (pending.has(id)) await pending.get(id).catch(() => {});
    return load(id);
  }
  function update(id, change) {
    if (!id) return Promise.resolve(false);
    const operation = (pending.get(id) || Promise.resolve()).catch(() => {}).then(async () => {
      const profile = await load(id);
      if (change(profile) === false) return false;
      await write(file(id), encrypt(id, profile), 'Update encrypted Shivti hotline library');
      return true;
    });
    pending.set(id, operation);
    const clear = () => { if (pending.get(id) === operation) pending.delete(id); };
    operation.then(clear, clear);
    return operation;
  }
  function bookmark(id, resume, updatedAt = now()) {
    return update(id, (profile) => {
      if ((profile.updatedAt || 0) > updatedAt) return false;
      profile.resume = resume;
      profile.updatedAt = updatedAt;
    });
  }
  function track(id, callId, state, recording) {
    if (!id || !callId) return;
    const previous = activeCalls.get(callId);
    const current = { id, state, duration: Number(recording?.durationSeconds) || 0 };
    activeCalls.delete(callId);
    activeCalls.set(callId, current);
    if (activeCalls.size > 500) activeCalls.delete(activeCalls.keys().next().value);
    if (previous?.state.recordingId !== state.recordingId || state.paused) {
      const { recordingId, offsetSeconds } = state;
      bookmark(id, { recordingId, offsetSeconds }).catch(log);
    }
  }
  function finish(id, callId, completedAt = now()) {
    const active = activeCalls.get(callId);
    if (!active || active.id !== id) return Promise.resolve(false);
    const { state, duration } = active;
    const elapsed = state.paused ? 0 : Math.max(0, completedAt - state.playedAt) / 1000;
    const offsetSeconds = Math.floor(state.offsetSeconds + elapsed);
    return bookmark(id, duration && offsetSeconds >= duration ? null : { recordingId: state.recordingId, offsetSeconds }, completedAt).then((saved) => {
      if (activeCalls.get(callId) === active) activeCalls.delete(callId);
      return saved;
    });
  }
  function stop(id, callId, resume) {
    activeCalls.delete(callId);
    if (id) bookmark(id, resume).catch(log);
  }
  function save(id, kind, itemId) {
    if (!itemId || !['recordings', 'rabbis'].includes(kind)) return Promise.resolve(false);
    return update(id, (profile) => {
      if (profile[kind].includes(itemId)) return false;
      profile[kind] = [...profile[kind].slice(-99), itemId];
    });
  }
  return { callerId, get, track, finish, stop, save };
}

module.exports = { createCallerLibrary, indexLibrary, titleKeys };
