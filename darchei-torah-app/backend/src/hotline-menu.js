const {
  audioTokenFor, categoryMenuItems, decodeToken, encodeToken, gather,
  say, spokenRecordingLabel, twiml, xmlEscape,
} = require('./hotline');

const { keypadDate, spokenDate, titleKeys } = require('./hotline-library');
const { withDeadline } = require('./hotline-reliability');

const pageSize = 6;
const stateLifetimeSeconds = 6 * 60 * 60;

const playbackHelp = 'During playback, press 1 to rewind 30 seconds, 3 to skip forward 30 seconds, 4 to rewind 1 minute, 6 to skip forward 1 minute, 7 to rewind 5 minutes, or 9 to skip forward 5 minutes. Press 2 to pause or resume, 5 for the next shiur, pound to restart, star to go back, or 0 for the main menu.';
const mainChoices = 'Press 1 for Featured Shiurim. Press 2 to Browse. Press 3 for this week’s Parsha. Press 4 for Categories. Press 5 for the Shmuz Hub. Press 6 for a random shiur. Press 7 for My Account. Press 0 for Dial Shortcuts.';
const fullHelp = [
  'Hotline help. From the main menu, ' + mainChoices,
  'In Browse, press 1 to search by Rabbi name or 2 to enter a recording date. In this week’s Parsha, choose a Rabbi to hear their shiurim.',
  'In the Shmuz Hub, enter how many minutes you have, then press pound. My Account has saved shiurim, saved Rabbis, and Continue Listening.',
  'In Dial Shortcuts, press 2 for title search. During playback, press 8 twice to save a shiur or Rabbi.',
  'Lists continue automatically. Press the announced key when you hear your choice, 9 to repeat the list, star to go back, or 0 for the main menu.',
  playbackHelp,
  'Press 8 during playback to pause and hear the controls. Press 0 before hanging up to save your place. On your next call from the same number, press 7, then 3 to continue.',
].join(' ');

function pageItems(items, requestedPage = 0) {
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const page = Math.max(0, Math.min(pages - 1, Math.floor(Number(requestedPage) || 0)));
  return { items: items.slice(page * pageSize, (page + 1) * pageSize), page, pages };
}

function createHotlineMenu({ getCatalog, secret, actionUrl, audioBaseUrl, library, now = Date.now, log = () => {} }) {
  function url(state, callId) {
    const action = new URL(actionUrl());
    action.searchParams.set('state', encodeToken({ ...state, v: 2, callId }, secret(), now(), stateLifetimeSeconds));
    return action.toString();
  }
  const listen = (state, callId, prompt, options) => twiml([gather(url(state, callId), prompt, options)]);
  const main = (state, callId, prefix = '', intro = '') => listen({ mode: 'main', resume: state.resume }, callId, [
    prefix && say(prefix),
    intro,
    say('Welcome to Shivti Torah.'),
    say(mainChoices + ' Press 9 to repeat.'),
  ].filter(Boolean).join(''));

  function recordsFor(catalog, list) {
    if (list?.kind === 'single') return [catalog.recordingsById.get(list.id)].filter(Boolean);
    if (list?.kind === 'date') return catalog.dates.get(list.id) || [];
    if (list?.kind === 'search') return catalog.search(list.digits);
    if (list?.kind === 'saved') return catalog.profile.recordings.map((id) => catalog.recordingsById.get(id)).filter(Boolean);
    if (list?.kind === 'featured') return catalog.featured;
    if (list?.kind === 'parsha') return catalog.parsha;
    if (list?.kind === 'parsha-rabbi') return catalog.parshaByRabbi.get(list.id) || [];
    if (list?.kind === 'shmuz') return catalog.shmuz.filter((item) => Math.abs(Number(item.durationSeconds) - list.minutes * 60) <= 60);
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

  function renderPlayback(callerId, catalog, state, callId, prefix = '', announce = false) {
    const recording = catalog.recordingsById.get(state.recordingId);
    if (!recording) return main(state, callId, 'This recording is no longer available. Please choose another shiur.');
    const offsetSeconds = position({ ...state, paused: true }, recording);
    const title = spokenRecordingLabel(recording);
    const intro = prefix + (announce ? ` Now playing: ${title}.` : '');
    // Approximate time spent speaking before Play so seeking follows the current playback position.
    const promptMs = intro.trim().split(/\s+/).filter(Boolean).length * 375;
    const next = { mode: 'playback', recordingId: recording.id, list: state.list || { kind: 'single', id: recording.id }, page: state.page || 0, offsetSeconds, paused: Boolean(state.paused), playedAt: now() + promptMs };
    library?.track(callerId, callId, next, recording);
    if (state.paused) {
      return listen(next, callId, say(prefix || 'Paused. Press 2 to resume, 5 for the next shiur, pound to restart, or star to return.') + '<Pause length="60"/>');
    }
    const audioToken = audioTokenFor(recording, secret(), offsetSeconds);
    return listen(next, callId, (intro ? say(intro) : '')
      + `<Play>${xmlEscape(`${audioBaseUrl()}/api/hotline/audio/${encodeURIComponent(audioToken)}`)}</Play>`
      + say('The audio has finished. Press 5 for the next shiur, pound to retry from the beginning, or star to return.'));
  }

  function searchPrompt(callId, state, prefix = '') {
    return listen({ mode: 'search', resume: state.resume }, callId,
      say(prefix + ' Enter the keypad digits for the start of a word in the title, then press pound. For example, for Torah, enter 8 6 7 2 4. To go back, press star, then pound.'),
      { digits: 24, timeout: 7, finishOnKey: '#' });
  }

  function browsePrompt(callId, state) {
    return listen({ mode: 'browse', resume: state.resume }, callId,
      say('Browse. Press 1 to search by Rabbi name, 2 to search by date, or star to go back.'));
  }

  function shortcutsPrompt(callId, state) {
    return listen({ mode: 'shortcuts', resume: state.resume }, callId,
      say('Dial Shortcuts. Press 1 to hear all features and playback keys, 2 to search by shiur title, or star for the main menu.'));
  }

  function rabbiSearchPrompt(callId, state, prefix = '') {
    return listen({ mode: 'rabbi-search', resume: state.resume }, callId,
      say(prefix + ' Enter the keypad letters for a Rabbi’s name, then press pound. For Feldstein, start with 3 3 5 3. Press pound by itself for the alphabetical directory. To go back, press star, then pound.'),
      { digits: 24, timeout: 7, finishOnKey: '#' });
  }

  function shmuzPrompt(callId, state, prefix = '') {
    return listen({ mode: 'shmuz-time', resume: state.resume }, callId,
      say(prefix + ' Shmuz Hub. How many minutes do you have? Enter a number of minutes, then press pound. To go back, press star, then pound.'),
      { digits: 4, timeout: 7, finishOnKey: '#' });
  }

  function datePrompt(callId, state, prefix = '') {
    return listen({ mode: 'dates', resume: state.resume }, callId,
      say(prefix + ' Enter the month, day, and last two digits of the year, then press pound. For November 5, 2026, enter 1 1 5 2 6, then pound. You can also enter two digits each for the month and day. To go back, press star, then pound.'),
      { digits: 7, timeout: 7, finishOnKey: '#' });
  }

  function favoritesPrompt(callId, state, prefix = '') {
    return listen({ mode: 'favorites', resume: state.resume }, callId,
      say(prefix + ' My Account. Press 1 for saved shiurim, 2 for saved Rabbis, 3 to continue listening, or star to go back.'));
  }

  function savePrompt(callId, state, prefix = '') {
    return listen({ ...state, mode: 'save' }, callId,
      say(prefix + ' Press 1 to save this shiur, 2 to save its Rabbi, or 3 to resume listening. Press star for playback controls.'));
  }

  function itemsFor(catalog, state) {
    if (state.mode === 'categories') return categoryMenuItems(catalog, state.parentId);
    if (state.mode === 'rabbis') {
      if (state.savedOnly) return catalog.rabbis.filter((rabbi) => catalog.profile.rabbis.includes(rabbi.id));
      if (state.parshaOnly) return catalog.rabbis.filter((rabbi) => catalog.parshaByRabbi.has(rabbi.id));
      if (state.query) return catalog.rabbis.filter((rabbi) => titleKeys(rabbi.name).some((word) => word.startsWith(state.query)));
      return catalog.rabbis;
    }
    return recordsFor(catalog, state.list);
  }

  function listMenu(catalog, state, callId, prefix = '') {
    const items = itemsFor(catalog, state);
    let title = 'Choose a shiur.';
    if (state.mode === 'rabbis') title = state.savedOnly ? 'Saved Rabbis.' : 'Rabbi directory, in alphabetical order.';
    if (state.mode === 'rabbis' && state.parshaOnly) title = 'This week’s Parsha. Choose a Rabbi.';
    if (state.list?.kind === 'parsha-rabbi') title = `This week’s Parsha with ${catalog.rabbis.find((item) => item.id === state.list.id)?.name || 'this Rabbi'}.`;
    if (state.list?.kind === 'shmuz') title = `Shmuessin within one minute of ${state.list.minutes} minutes.`;
    if (state.list?.kind === 'date') title = `Shiurim recorded on ${spokenDate(state.list.id)}.`;
    if (state.mode === 'categories') {
      const parent = catalog.categories.find((item) => item.id === state.parentId);
      title = parent ? `${parent.name}. Choose a subcategory.` : 'Choose a category.';
    }
    if (state.list?.kind === 'rabbi') title = catalog.rabbis.find((item) => item.id === state.list.id)?.name;
    if (state.list?.kind === 'category') title = catalog.categories.find((item) => item.id === state.list.id)?.name;
    if (state.list?.kind === 'parsha') title = "This week's Parsha.";
    if (state.list?.kind === 'featured') title = 'Featured shiurim.';
    if (state.list?.kind === 'search') title = 'Title search results.';
    if (state.list?.kind === 'saved') title = 'Saved shiurim.';
    const page = pageItems(items, state.page);
    const hasMore = page.page + 1 < page.pages;
    const next = { ...state, page: page.page, choices: page.items.map((item) => item.id) };
    const lines = page.items.map((item, index) => say(`Press ${index + 1} for ${state.mode === 'recordings' ? spokenRecordingLabel(item) : item.name}.`));
    return listen(next, callId, [
      prefix && say(prefix),
      page.page === 0 && say(title || 'Choose a shiur.'),
      page.page === 0 && say(items.length ? `${items.length} ${state.mode === 'recordings' ? 'shiurim' : 'choices'}. Press the key when you hear your choice.` : 'There are no matching results.'),
      ...lines,
      !hasMore && say('Press 9 to hear the list from the beginning, star to go back, or 0 for the main menu.'),
    ].filter(Boolean).join(''), hasMore ? { timeout: 2 } : undefined);
  }

  function loading(state, digit, callId) {
    // Store only a single pending action, never a growing history or recording-ID array.
    return listen({ mode: 'loading', next: state, digit }, callId,
      say('The library is loading. Please stay on the line. Press 0 for the main menu.') + '<Pause length="2"/>', { timeout: 1 });
  }

  async function respond({ digit = '', token = '', callId = '', callerId = null } = {}) {
    const playback = (...args) => renderPlayback(callerId, ...args);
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
    if (!state || !['main', 'rabbis', 'categories', 'recordings', 'playback', 'dates', 'search', 'favorites', 'save', 'browse', 'shortcuts', 'rabbi-search', 'shmuz-time'].includes(state.mode)) return main({}, callId);
    if (state.mode === 'main') {
      if (['', '*', '9'].includes(digit)) return main(state, callId);
      if (digit === '0') return shortcutsPrompt(callId, state);
      if (digit === '2') return browsePrompt(callId, state);
      if (digit === '5') return shmuzPrompt(callId, state);
      if (digit === '7') return favoritesPrompt(callId, state);
      if (!['1', '3', '4', '6'].includes(digit)) return main(state, callId, 'Please choose one of the listed options.');
    }
    if (state.mode === 'browse') {
      if (digit === '1') return rabbiSearchPrompt(callId, state);
      if (digit === '2') return datePrompt(callId, state);
      if (digit === '*' || digit === '0') return main(state, callId);
      return browsePrompt(callId, state);
    }
    if (state.mode === 'shortcuts') {
      if (digit === '1') return main(state, callId, fullHelp);
      if (digit === '2') return searchPrompt(callId, state);
      if (digit === '*' || digit === '0') return main(state, callId);
      return shortcutsPrompt(callId, state);
    }
    if (digit === '0' && !['playback', 'save', 'search', 'dates', 'rabbi-search', 'shmuz-time'].includes(state.mode)) return main(state, callId);
    if (digit === '0' && ['playback', 'save'].includes(state.mode)) {
      const resume = snapshot(state);
      library?.stop(callerId, callId, resume);
      return main({ resume }, callId);
    }
    if (state.mode === 'search') {
      if (digit === '*' || digit === '0') return shortcutsPrompt(callId, state);
      if (!/^[2-9]{2,24}$/.test(digit)) return searchPrompt(callId, state, digit ? 'Enter at least two digits from 2 through 9.' : '');
    }
    let requestedDate;
    if (state.mode === 'dates') {
      if (digit === '*' || digit === '0') return browsePrompt(callId, state);
      requestedDate = keypadDate(digit);
      if (!requestedDate) return datePrompt(callId, state, digit ? 'That date is invalid. Please try again.' : '');
    }
    if (state.mode === 'rabbi-search') {
      if (digit === '*' || digit === '0') return browsePrompt(callId, state);
      if (digit && !/^[2-9]{2,24}$/.test(digit)) return rabbiSearchPrompt(callId, state, 'Enter at least two digits from 2 through 9.');
    }
    let shmuzMinutes;
    if (state.mode === 'shmuz-time') {
      if (digit === '*') return main(state, callId);
      if (!/^\d{1,3}$/.test(digit) || Number(digit) < 1) return shmuzPrompt(callId, state, digit ? 'Enter a positive number of minutes.' : '');
      shmuzMinutes = Number(digit);
    }
    if (state.mode === 'favorites') {
      if (digit === '*') return main(state, callId);
      if (!['1', '2', '3'].includes(digit)) return favoritesPrompt(callId, state);
      if (!callerId && !(digit === '3' && state.resume)) return favoritesPrompt(callId, state, 'Saved items require a visible caller ID.');
    }
    const needsProfile = state.mode === 'favorites' || state.savedOnly || state.list?.kind === 'saved'
      || state.list?.savedOnly;
    const profileRequest = callerId && needsProfile && library
      ? withDeadline(library.get(callerId), 1600).catch(() => null)
      : Promise.resolve({ recordings: [], rabbis: [], resume: null });
    try {
      const [source, profile] = await Promise.all([getCatalog(), profileRequest]);
      if (!profile) return main(state, callId, 'Your saved library is temporarily unavailable. Please try again.');
      const catalog = needsProfile ? { ...source, profile } : source;
      if (requestedDate) {
        if (!catalog.dates.has(requestedDate)) return datePrompt(callId, state, `No shiurim were found for ${spokenDate(requestedDate)}. Try another date.`);
        return listMenu(catalog, { mode: 'recordings', list: { kind: 'date', id: requestedDate }, resume: state.resume }, callId);
      }
      if (state.mode === 'search') return listMenu(catalog, { mode: 'recordings', list: { kind: 'search', digits: digit }, resume: state.resume }, callId);
      if (state.mode === 'rabbi-search') return listMenu(catalog, { mode: 'rabbis', query: digit, resume: state.resume }, callId);
      if (shmuzMinutes) return listMenu(catalog, { mode: 'recordings', list: { kind: 'shmuz', minutes: shmuzMinutes }, resume: state.resume }, callId);
      if (state.mode === 'favorites') {
        if (digit === '3') {
          const resume = state.resume || profile.resume;
          return resume ? playback(catalog, { ...resume, paused: false }, callId, 'Continuing your shiur.', true)
            : favoritesPrompt(callId, state, 'You have no saved listening position yet.');
        }
        return listMenu(catalog, digit === '1'
          ? { mode: 'recordings', list: { kind: 'saved' }, resume: state.resume }
          : { mode: 'rabbis', savedOnly: true, resume: state.resume }, callId);
      }
      if (state.mode === 'save') {
        if (digit === '3') return playback(catalog, { ...state, paused: false }, callId);
        if (digit === '*') return playback(catalog, { ...state, paused: true }, callId, 'Paused. Press 2 to resume or 8 for favorites.');
        if (!['1', '2'].includes(digit)) return savePrompt(callId, state);
        if (!callerId || !library) return savePrompt(callId, state, 'Saving requires a visible caller ID.');
        const recording = catalog.recordingsById.get(state.recordingId);
        const id = digit === '1' ? recording?.id : recording?.rabbiId || recording?.rabbiName;
        if (!id) return savePrompt(callId, state, 'That item is unavailable.');
        try {
          const saved = await withDeadline(library.save(callerId, digit === '1' ? 'recordings' : 'rabbis', id), 1800);
          return savePrompt(callId, state, saved ? 'Saved to favorites.' : 'Already in favorites.');
        } catch {
          return savePrompt(callId, state, 'Saving could not be confirmed. Check your favorites or try again.');
        }
      }
      if (state.mode === 'playback') {
        const recording = catalog.recordingsById.get(state.recordingId);
        const resume = snapshot(state, recording);
        const offsetSeconds = resume.offsetSeconds;
        if (digit === '*' || (!digit && !state.paused)) {
          const finished = !digit && Number(recording?.durationSeconds) > 0
            && state.offsetSeconds + (now() - state.playedAt) / 1000 >= recording.durationSeconds;
          library?.stop(callerId, callId, finished ? null : resume);
          return listMenu(catalog, { mode: 'recordings', list: state.list, page: state.page, resume: finished ? null : resume }, callId);
        }
        if (!recording) return main({}, callId, 'This recording is no longer available.');
        if (!digit) return playback(catalog, state, callId);
        if (digit === '8' && state.paused) return savePrompt(callId, state);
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
          playbackHelp + ' Press 2 to resume, or 8 again to save favorites.');
      }
      if (state.mode === 'main') {
        if (digit === '3') return listMenu(catalog, { mode: 'rabbis', parshaOnly: true, resume: state.resume }, callId);
        if (digit === '4') return listMenu(catalog, { mode: 'categories', resume: state.resume }, callId);
        if (digit === '6') {
          const recording = catalog.recordings[Math.floor(Math.random() * catalog.recordings.length)];
          return recording ? playback(catalog, { recordingId: recording.id, offsetSeconds: 0 }, callId, '', true)
            : main(state, callId, 'There are no available shiurim right now.');
        }
        return listMenu(catalog, { mode: 'recordings', list: { kind: 'featured' }, resume: state.resume }, callId);
      }
      if (digit === '*') {
        if (state.list?.kind === 'date') return datePrompt(callId, state);
        if (state.list?.kind === 'shmuz') return shmuzPrompt(callId, state);
        if (state.list?.kind === 'parsha-rabbi') return listMenu(catalog, { mode: 'rabbis', parshaOnly: true, page: state.list.parentPage, resume: state.resume }, callId);
        if (state.mode === 'rabbis' && !state.savedOnly && !state.parshaOnly) return rabbiSearchPrompt(callId, state);
        if (state.list?.kind === 'search') return searchPrompt(callId, state);
        if (state.list?.kind === 'saved' || state.savedOnly) return favoritesPrompt(callId, state);
        if (state.mode === 'recordings' && state.list?.kind === 'rabbi') return listMenu(catalog, { mode: 'rabbis', savedOnly: state.list.savedOnly, query: state.list.query, page: state.list.parentPage, resume: state.resume }, callId);
        if (state.mode === 'recordings' && state.list?.kind === 'category') return listMenu(catalog, { mode: 'categories', parentId: state.list.parentId, page: state.list.parentPage, resume: state.resume }, callId);
        if (state.mode === 'categories' && state.parentId) {
          const parent = catalog.categories.find((item) => item.id === state.parentId);
          return listMenu(catalog, { mode: 'categories', parentId: parent?.parentId || null, resume: state.resume }, callId);
        }
        return main(state, callId);
      }
      const items = itemsFor(catalog, state);
      const page = pageItems(items, state.page);
      if (!digit) return listMenu(catalog, { ...state, page: Math.min(page.page + 1, page.pages - 1) }, callId);
      if (digit === '9') return listMenu(catalog, { ...state, page: 0 }, callId);
      const selectedId = state.choices?.[Number(digit) - 1];
      const selected = /^[1-6]$/.test(digit)
        ? selectedId ? items.find((item) => item.id === selectedId) : page.items[Number(digit) - 1]
        : null;
      if (!selected) return listMenu(catalog, state, callId, 'Please press a key for one of the choices you hear.');
      if (state.mode === 'rabbis') return listMenu(catalog, { mode: 'recordings', list: { kind: state.parshaOnly ? 'parsha-rabbi' : 'rabbi', id: selected.id, savedOnly: state.savedOnly, query: state.query, parentPage: page.page }, resume: state.resume }, callId);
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
    return main({}, callId, '', intro);
  }
  return { voice, respond };
}

module.exports = { createHotlineMenu, pageItems, pageSize };
