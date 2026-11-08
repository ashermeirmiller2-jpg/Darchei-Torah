const {
  audioTokenFor, categoryMenuItems, decodeToken, encodeToken, gather,
  say, spokenRecordingSummary, twiml, xmlEscape,
} = require('./hotline');

const pageSize = 6;
const stateLifetimeSeconds = 6 * 60 * 60;

function pageItems(items, requestedPage = 0) {
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const page = Math.max(0, Math.min(pages - 1, Math.floor(Number(requestedPage) || 0)));
  return { items: items.slice(page * pageSize, (page + 1) * pageSize), page, pages };
}

function createHotlineMenu({ getCatalog, secret, actionUrl, audioBaseUrl, now = Date.now, log = () => {} }) {
  function url(state, callId) {
    const action = new URL(actionUrl());
    action.searchParams.set('state', encodeToken({ ...state, v: 2, callId }, secret(), now(), stateLifetimeSeconds));
    return action.toString();
  }
  const listen = (state, callId, prompt, options) => twiml([gather(url(state, callId), prompt, options)]);
  const main = (state, callId, prefix = '') => listen({ mode: 'main', resume: state.resume }, callId, [
    prefix && say(prefix),
    say('Welcome to Shivti Torah. Press 1 for featured shiurim. Press 2 for Rabbis. Press 3 for categories. Press 4 for this week\'s Parsha.'),
    state.resume && say('Press 5 to continue your last shiur from this call.'),
    say('Press 6 for help, or 9 to repeat. You may press a key at any time.'),
  ].filter(Boolean).join(''));

  function recordsFor(catalog, list) {
    if (list?.kind === 'featured') return catalog.featured;
    if (list?.kind === 'parsha') return catalog.parsha;
    if (list?.kind === 'rabbi') return catalog.rabbis.find((rabbi) => rabbi.id === list.id)?.recordings || [];
    if (list?.kind === 'category') {
      const ids = new Set(catalog.categories.find((category) => category.id === list.id)?.recordingIds || []);
      return catalog.recordings.filter((recording) => ids.has(recording.id));
    }
    return [];
  }

  function position(state, recording) {
    const elapsed = state.paused || !state.playedAt ? 0 : Math.max(0, (now() - state.playedAt) / 1000);
    const duration = Number(recording?.durationSeconds);
    const limit = duration > 0 ? Math.max(0, duration - 1) : 24 * 60 * 60;
    return Math.max(0, Math.min(limit, Math.floor((Number(state.offsetSeconds) || 0) + elapsed)));
  }

  function snapshot(state, recording) {
    return { recordingId: state.recordingId, list: state.list, offsetSeconds: position(state, recording), page: state.page || 0 };
  }

  function playback(catalog, state, callId, prefix = '', announce = false) {
    const recording = catalog.recordings.find((item) => item.id === state.recordingId);
    if (!recording) return main(state, callId, 'This recording is no longer available. Please choose another shiur.');
    const offsetSeconds = position({ ...state, paused: true }, recording);
    const summary = spokenRecordingSummary(recording) || 'Selected shiur';
    const intro = prefix + (announce ? ` Now playing: ${summary}. Press 8 for playback help.` : '');
    // Approximate time spent speaking before Play so seeking follows the current playback position.
    const promptMs = intro.trim().split(/\s+/).filter(Boolean).length * 375;
    const next = { mode: 'playback', recordingId: recording.id, list: state.list, page: state.page || 0, offsetSeconds, paused: Boolean(state.paused), playedAt: now() + promptMs };
    if (state.paused) {
      return listen(next, callId, say(prefix || 'Paused. Press 2 to resume, 5 for the next shiur, pound to restart, or star to return.') + '<Pause length="60"/>');
    }
    const audioToken = audioTokenFor(recording, secret(), offsetSeconds);
    return listen(next, callId, (intro ? say(intro) : '')
      + `<Play>${xmlEscape(`${audioBaseUrl()}/api/hotline/audio/${encodeURIComponent(audioToken)}`)}</Play>`
      + say('The audio has finished. Press 5 for the next shiur, pound to retry from the beginning, or star to return.'));
  }

  function listMenu(catalog, state, callId, prefix = '') {
    let items;
    let title;
    if (state.mode === 'rabbis') {
      items = catalog.rabbis;
      title = 'Choose a Rabbi.';
    } else if (state.mode === 'categories') {
      items = categoryMenuItems(catalog, state.parentId);
      title = state.parentId ? `${catalog.categories.find((item) => item.id === state.parentId)?.name || 'Subcategories'}. Choose a subcategory.` : 'Choose a category.';
    } else {
      items = recordsFor(catalog, state.list);
      title = state.list?.kind === 'rabbi' ? catalog.rabbis.find((item) => item.id === state.list.id)?.name
        : state.list?.kind === 'category' ? catalog.categories.find((item) => item.id === state.list.id)?.name
          : state.list?.kind === 'parsha' ? 'This week\'s Parsha' : 'Featured shiurim';
    }
    const page = pageItems(items, state.page);
    const next = { ...state, page: page.page, choices: page.items.map((item) => item.id) };
    const lines = page.items.map((item, index) => say(`${index + 1}. ${state.mode === 'recordings' ? spokenRecordingSummary(item) || 'Shiur' : item.name}`));
    return listen(next, callId, [
      prefix && say(prefix), say(title || 'Choose a shiur.'),
      !items.length ? say('There are no shiurim here right now.') : say(`${items.length} ${state.mode === 'recordings' ? 'shiurim' : 'choices'}. Page ${page.page + 1} of ${page.pages}.`),
      ...lines,
      page.page > 0 && say('Press 7 for the previous page.'),
      page.page + 1 < page.pages && say('Press 8 for the next page.'),
      say('Press 9 to repeat, star to go back, or 0 for the main menu.'),
    ].filter(Boolean).join(''));
  }

  function loading(state, digit, callId) {
    // Store only a single pending action, never a growing history or recording-ID array.
    return listen({ mode: 'loading', next: state, digit }, callId,
      say('The library is loading. Please stay on the line. Press 0 for the main menu.') + '<Pause length="2"/>', { timeout: 1 });
  }

  async function respond({ digit = '', token = '', callId = '' } = {}) {
    digit = String(digit).trim();
    let state = token.length < 4096 ? decodeToken(token, secret(), now()) : null;
    if (!state || state.v !== 2 || state.callId !== callId) return main({}, callId, token ? 'The menu has refreshed.' : '');
    const { exp, v, callId: ignoredCallId, ...current } = state;
    state = current;
    if (state.mode === 'loading') {
      if (digit === '0' || digit === '*') return main({ resume: state.next?.resume }, callId);
      digit = state.digit || '';
      state = state.next;
    }
    if (!state || !['main', 'rabbis', 'categories', 'recordings', 'playback'].includes(state.mode)) return main({}, callId);
    if (state.mode === 'main' && ['', '*', '0', '9'].includes(digit)) return main(state, callId);
    if (state.mode === 'main' && digit === '6') return main(state, callId,
      'Choose any menu item while it is being read. Menus use 1 through 6 for choices, 7 and 8 for pages, 9 to repeat, star to go back, and 0 for the main menu. During audio, press 8 for controls.');
    if (digit === '0' && state.mode !== 'playback') return main(state, callId);
    if (state.mode === 'main' && !['1', '2', '3', '4', '5'].includes(digit)) return main(state, callId, 'Please choose one of the listed options.');
    if (digit === '0' && state.mode === 'playback') return main({ resume: snapshot(state) }, callId);
    try {
      const catalog = await getCatalog();
      if (state.mode === 'playback') {
        const recording = catalog.recordings.find((item) => item.id === state.recordingId);
        const resume = snapshot(state, recording);
        const offsetSeconds = resume.offsetSeconds;
        if (digit === '0') return main({ resume }, callId);
        if (digit === '*') return listMenu(catalog, { mode: 'recordings', list: state.list, page: state.page, resume }, callId);
        if (!recording) return main({}, callId, 'This recording is no longer available.');
        if (!digit) return state.paused ? playback(catalog, state, callId) : listMenu(catalog, { mode: 'recordings', list: state.list, page: state.page, resume }, callId);
        if (digit === '2') return playback(catalog, { ...state, offsetSeconds, paused: !state.paused }, callId);
        if (digit === '#') return playback(catalog, { ...state, offsetSeconds: 0, paused: false }, callId, '', true);
        if (digit === '5') {
          const recordings = recordsFor(catalog, state.list);
          const index = recordings.findIndex((item) => item.id === recording.id);
          const next = recordings[index + 1];
          return index >= 0 && next ? playback(catalog, { ...state, recordingId: next.id, offsetSeconds: 0, paused: false, page: Math.floor((index + 1) / pageSize) }, callId, '', true)
            : listMenu(catalog, { mode: 'recordings', list: state.list, page: state.page, resume }, callId, 'You have reached the last shiur in this list.');
        }
        const seek = { '1': -30, '3': 30, '4': -60, '6': 60, '7': -300, '9': 300 }[digit];
        if (seek !== undefined) return playback(catalog, { ...state, offsetSeconds: offsetSeconds + seek }, callId);
        return playback(catalog, { ...state, offsetSeconds, paused: true }, callId,
          'Playback controls. 1 back 30 seconds. 3 forward 30 seconds. 4 back 1 minute. 6 forward 1 minute. 7 back 5 minutes. 9 forward 5 minutes. 2 pause or resume. 5 next shiur. Pound restart. Star previous menu. 0 main menu. Press 2 to resume.');
      }
      if (state.mode === 'main') {
        if (digit === '5') return state.resume ? playback(catalog, { ...state.resume, paused: false }, callId, 'Continuing your shiur.', true) : main(state, callId, 'Choose a shiur first.');
        if (digit === '2' || digit === '3') return listMenu(catalog, { mode: digit === '2' ? 'rabbis' : 'categories', resume: state.resume }, callId);
        return listMenu(catalog, { mode: 'recordings', list: { kind: digit === '1' ? 'featured' : 'parsha' }, resume: state.resume }, callId);
      }
      if (digit === '*') {
        if (state.mode === 'recordings' && state.list?.kind === 'rabbi') return listMenu(catalog, { mode: 'rabbis', page: state.list.parentPage, resume: state.resume }, callId);
        if (state.mode === 'recordings' && state.list?.kind === 'category') return listMenu(catalog, { mode: 'categories', parentId: state.list.parentId, page: state.list.parentPage, resume: state.resume }, callId);
        if (state.mode === 'categories' && state.parentId) {
          const parent = catalog.categories.find((item) => item.id === state.parentId);
          return listMenu(catalog, { mode: 'categories', parentId: parent?.parentId || null, resume: state.resume }, callId);
        }
        return main(state, callId);
      }
      const items = state.mode === 'rabbis' ? catalog.rabbis : state.mode === 'categories' ? categoryMenuItems(catalog, state.parentId) : recordsFor(catalog, state.list);
      const page = pageItems(items, state.page);
      if (digit === '7' || digit === '8') return listMenu(catalog, { ...state, page: page.page + (digit === '8' ? 1 : -1) }, callId);
      if (!digit || digit === '9') return listMenu(catalog, state, callId);
      const selectedId = state.choices?.[Number(digit) - 1];
      const selected = /^[1-6]$/.test(digit)
        ? selectedId ? items.find((item) => item.id === selectedId) : page.items[Number(digit) - 1]
        : null;
      if (!selected) return listMenu(catalog, state, callId, 'That choice is not on this page.');
      if (state.mode === 'rabbis') return listMenu(catalog, { mode: 'recordings', list: { kind: 'rabbi', id: selected.id, parentPage: page.page }, resume: state.resume }, callId);
      if (state.mode === 'categories') {
        if (!selected.recordingsOnly && categoryMenuItems(catalog, selected.id).length) return listMenu(catalog, { mode: 'categories', parentId: selected.id, resume: state.resume }, callId);
        return listMenu(catalog, { mode: 'recordings', list: { kind: 'category', id: selected.id, parentId: state.parentId, parentPage: page.page }, resume: state.resume }, callId);
      }
      return playback(catalog, { recordingId: selected.id, list: state.list, page: page.page, offsetSeconds: 0 }, callId, '', true);
    } catch (error) {
      log('catalog_wait', error);
      return loading(state, digit, callId);
    }
  }

  function voice(callId = '', introAudioUrl = '') {
    let intro = '';
    try { const value = new URL(introAudioUrl); if (value.protocol === 'https:') intro = `<Play>${xmlEscape(value.toString())}</Play>`; } catch {}
    const menu = main({}, callId);
    return intro ? menu.replace('<Response>', `<Response>${intro}`) : menu;
  }
  return { voice, respond };
}

module.exports = { createHotlineMenu, pageItems, pageSize };
