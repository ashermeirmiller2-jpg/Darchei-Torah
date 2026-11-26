const { randomUUID } = require('node:crypto');
const {
  audioTokenFor, categoryMenuItems, decodeToken, encodeToken, gather,
  say: speak, spokenRecordingLabel, twiml, xmlEscape,
} = require('./hotline');

const { keypadDate, spokenDate, titleKeys } = require('./hotline-library');
const { withDeadline } = require('./hotline-reliability');
const { smartSearch, seriesRecordings, seriesFor, buildSession } = require('./hotline-discovery');
const { matchesHolidayRecording } = require('./holiday-matching');

const { AsyncLocalStorage } = require('node:async_hooks');
const identity = new AsyncLocalStorage();
const pageSize = 6;
const stateLifetimeSeconds = 6 * 60 * 60;

function pageItems(items, requestedPage = 0) {
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const page = Math.max(0, Math.min(pages - 1, Math.floor(Number(requestedPage) || 0)));
  return { items: items.slice(page * pageSize, (page + 1) * pageSize), page, pages };
}

function createHotlineMenu(options) {
  const offerLanguages = options.offerLanguages ?? (process.env.HOTLINE_LANGUAGE_OPTIONS_ENABLED === 'true');
  const menuOptions = { ...options, offerLanguages, callSettings: new Map() };
  const english = createLanguageMenu(menuOptions, 'en');
  const spanish = offerLanguages ? createLanguageMenu(menuOptions, 'es') : null;
  const hebrew = offerLanguages ? createLanguageMenu(menuOptions, 'he') : null;
  function respond(input = {}) {
    const { token = '', callId = '', digit = '' } = input;
    const decoded = token.length < 4096
      ? decodeToken(token, options.secret(), (options.now || Date.now)()) : null;
    const state = decoded?.v === 2 && decoded.callId === callId ? decoded : null;
    const menu = (state?.language === 'he' ? hebrew : state?.language === 'es' ? spanish : null) || english;
    if (offerLanguages && state?.mode === 'main') {
      const key = String(digit).trim();
      if (key === '#') return identity.run({personal:state.personal}, () => (menu === hebrew ? english : hebrew).main(state, callId));
      if (key === '9') return identity.run({personal:state.personal}, () => (menu === spanish ? english : spanish).main(state, callId));
    }
    const personal = state?.personal || null;
    return identity.run({ personal }, () => menu.respond({ ...input, callerId: personal || input.callerId }, state));
  }
  return { voice: english.voice, respond };
}

function createLanguageMenu({ getCatalog, secret, actionUrl, audioBaseUrl, library, offerLanguages, getHolidayNames = () => [], callSettings = new Map(), speechHints = () => '', audioStatus = () => null, now = Date.now, log = () => {} }, language) {
  const isSpanish = language === 'es';
  const isHebrew = language === 'he';
  const t = (english, spanish, hebrew) => isHebrew ? hebrew : isSpanish ? spanish : english;
  const spanishVoice = { voice: 'Polly.Enrique', language: 'es-ES' };
  const hebrewVoice = { voice: 'gcloud.he-IL-Standard-B', language: 'he-IL' };
  const say = (text, energetic = false) => speak(text, isHebrew ? hebrewVoice : isSpanish ? spanishVoice : { energetic });
  const locale = t('en-US', 'es-ES', 'he-IL');
  const sayDate = (date) => spokenDate(date, locale);
  const recordingDetails = (recording) => spokenRecordingLabel(recording, locale)
    || t('Recording details unavailable', 'Datos de la grabación no disponibles', 'פרטי ההקלטה אינם זמינים');

  const playbackHelp = t("During playback, press 1 to rewind 30 seconds, 3 to skip forward 30 seconds, 4 to rewind 1 minute, 6 to skip forward 1 minute, 7 to rewind 5 minutes, or 9 to skip forward 5 minutes. Press 2 to pause or resume, 5 for the next shiur, pound to restart, star to go back, or 0 for the main menu.", "Durante la reproducción, oprima 1 para retroceder 30 segundos, 3 para adelantar 30 segundos, 4 para retroceder un minuto, 6 para adelantar un minuto, 7 para retroceder 5 minutos o 9 para adelantar 5 minutos. Oprima 2 para pausar o continuar, 5 para la siguiente clase, numeral para reiniciar, asterisco para volver o 0 para el menú principal.", "בזמן ההשמעה, הקישו 1 לחזרה של שלושים שניות, 3 לדילוג קדימה של שלושים שניות, 4 לחזרה של דקה, 6 לדילוג קדימה של דקה, 7 לחזרה של חמש דקות, או 9 לדילוג קדימה של חמש דקות. הקישו 2 להשהיה או להמשך, 5 לשיעור הבא, סולמית להתחלה מחדש, כוכבית לחזרה, או 0 לתפריט הראשי.");
  const activeHolidayNames = () => [...new Set(getHolidayNames(now()))];
  const mainEntries = (holidayNames) => [
    ['featured', t('Featured Shiurim', 'clases destacadas', 'שיעורים נבחרים')],
    ['browse', t('Browse', 'explorar', 'חיפוש')],
    ['parsha', t('Weekly Parsha', 'la parashá de esta semana', 'פרשת השבוע')],
    ...(holidayNames.length ? [['holiday', t('holiday shiurim', 'clases de las festividades', 'שיעורי החגים')]] : []),
    ['categories', t('Categories', 'categorías', 'קטגוריות')],
    ['shmuz', t('Shmuz Hub', 'el centro de Shmuz', 'שיחות חיזוק לפי אורך')],
    ['random', t('a random shiur', 'una clase al azar', 'שיעור אקראי')],
    ['account', t('My Account', 'Mi cuenta', 'החשבון שלי')],
  ];
  const mainChoices = (names) => mainEntries(names).map(([, label], index) =>
    t(`Press ${index + 1} for ${label}.`, `Oprima ${index + 1} para ${label}.`, `הקישו ${index + 1} עבור ${label}.`)).join(' ')
    + t(' Press 0 for Dial Shortcuts.', ' Oprima 0 para los atajos.', ' הקישו 0 לקיצורי דרך.');
  const accountKey = () => mainEntries(activeHolidayNames()).findIndex(([action]) => action === 'account') + 1;
  const quickControls = t('Paused. Press 2 to resume or 8 for listening tools.', 'En pausa. 2 para continuar, 8 para herramientas.', 'מושהה. 2 להמשך, 8 לכלים.');
  const fullHelp = () => [
    t('Hotline help. ','Ayuda de Shivti Torah. ','עזרה לקו שבתי תורה. '), mainChoices(activeHolidayNames()),
    t('Browse has Rabbi, date, daf, keypad and voice searches. Lists wait for you. Press 7 for the previous page, 8 for next, or 9 to repeat. During playback, press 8 for speed, or 2 then 8 for tools and favorites.',
      'Explorar permite buscar por rabino, fecha, daf, teclado o voz. En las listas, 7 página anterior, 8 siguiente, 9 repetir. Al escuchar, 8 cambia la velocidad; 2 y luego 8 abre herramientas y favoritos.',
      'בחיפוש אפשר לבחור רב, תאריך, דף, מקשים או קול. ברשימות 7 לעמוד הקודם, 8 לבא, 9 לחזרה. בזמן השמעה 8 למהירות, או 2 ואז 8 לכלים ולמועדפים.'),
    playbackHelp,
  ].join(' ');
  function url(state, callId) {
    const action = new URL(actionUrl());
    action.searchParams.set('state', encodeToken({ ...state, personal: identity.getStore()?.personal || undefined, v: 2, callId, language }, secret(), now(), stateLifetimeSeconds));
    return action.toString();
  }
  const listen = (state, callId, prompt, options) => twiml([gather(url(state, callId), prompt, options)]);
  const main = (state, callId, prefix = '', intro = '', firstName = null) => {
    const holidayNames = activeHolidayNames();
    return listen({ mode: 'main', holidayNames, resume: state.resume }, callId, [
      prefix && say(prefix),
      intro,
      say(t(firstName ? `Hey ${firstName}, welcome to Shivti Torah!` : "Welcome to Shivti Torah!", "Bienvenido a Shivti Torah.", "ברוכים הבאים לקו שבתי תורה."), true),
      offerLanguages && speak(isHebrew ? 'לאנגלית, הקישו סולמית.' : 'לִלְשׁוֹן הַקּוֹדֶשׁ, הַקִּישׁוּ סוּלָמִית.', hebrewVoice),
      offerLanguages && (isSpanish ? say('Para inglés, oprima nueve.') : speak('Para español, oprima nueve.', spanishVoice)),
      state.compact && !offerLanguages ? say(t('1 featured, 2 browse, 3 weekly Parsha. ' + (holidayNames.length ? '4 holiday shiurim. ' : '') + 'Press pound for all choices, or 0 for shortcuts.', '1 destacadas, 2 explorar, 3 parashá. Cero para atajos.', '1 נבחרים, 2 חיפוש, 3 פרשת השבוע. אפס לקיצורים.')) : say(mainChoices(holidayNames)),
    ].filter(Boolean).join(''));
  };

  function dafGroup(catalog,recording) {
    const beki = /^(?:b[ei]ki[uy]+[st]|בקיאות)$/i;
    const path = [...(recording.folderPath||[])];
    const index = path.findIndex(x=>beki.test(x.name));
    const cat = catalog.categories.find(x=>x.id===recording.categoryId);
    if (!(beki.test(recording.category)||beki.test(cat?.name)||index>=0)) return null;
    const parent = cat?.parentId && catalog.categories.find(x=>x.id===cat.parentId);
    const group = (index>1 ? path[index-1] : parent);
    return group && {id:group.name.trim().toLowerCase(),name:group.name};
  }
  function dafMatches(catalog, number, tractate) {
    const bikiyus = (name) => /^(?:b[ei]ki[uy]+s|b[ei]ki[uy]+t|בקיאות)$/i.test(String(name || '').trim());
    const categoryIds = new Set(catalog.categories.filter((item) => bikiyus(item.name)).flatMap((item) => item.recordingIds));
    const exact = new RegExp(`(?<![\\p{L}\\d])0*${number}(?:[ab])?(?![\\p{L}\\d])`, 'iu');
    return catalog.recordings.filter((item) => {
      if (tractate && tractate !== 'any' && dafGroup(catalog,item)?.id !== tractate) return false;
      if (!categoryIds.has(item.id) && !bikiyus(item.category) && !item.folderPath?.some(parent=>bikiyus(parent.name)) && !item.categoryPath?.some((parent) => bikiyus(parent.name))) return false;
      return [item.title, item.name].some((value) => {
        const title = String(value || '');
        const brief = item.recordedDateLabel ? title.replace(item.recordedDateLabel, '') : title;
        const withoutDates = brief
          .replace(/\b\d{4}[-/]\d{1,2}[-/]\d{1,2}\b|\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/g, ' ')
          .replace(/\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+\d{1,2}(?:,?\s+\d{4})?/gi, ' ');
        return exact.test(withoutDates);
      });
    });
  }

  function rabbiFolderPath(recording) {
    // Discovery starts each path with the rabbi's top-level Drive folder.
    return (recording.folderPath || []).slice(1);
  }

  function rabbiFolderChoices(catalog, list) {
    const recordings = recordsFor(catalog, list);
    const folders = new Map();
    for (const recording of recordings) {
      const path = rabbiFolderPath(recording);
      const depth = list.folderId ? path.findIndex((item) => item.id === list.folderId) + 1 : 0;
      const folder = path[depth];
      if (folder?.id && folder.name) folders.set(folder.id, folder);
    }
    return [...folders.values()].sort((left, right) => left.name.localeCompare(right.name, 'en', { numeric: true }));
  }

  function recordsFor(catalog, list) {
    if (list?.kind === 'smart') return smartSearch(catalog.recordings, list.query, list.keypad).recordings;
    if (list?.kind === 'series') return seriesRecordings(catalog.recordings, list);
    if (list?.kind === 'session') return buildSession(catalog.recordings, list.minutes, list.scope, list.rate);
    if (list?.kind === 'single') return [catalog.recordingsById.get(list.id)].filter(Boolean);
    if (list?.kind === 'date') return catalog.dates.get(list.id) || [];
    if (list?.kind === 'search') return catalog.search(list.digits);
    if (list?.kind === 'daf') return dafMatches(catalog, list.number, list.tractate);
    if (list?.kind === 'recent') return (list.ids || []).map((id) => catalog.recordingsById.get(id)).filter(Boolean);
    if (list?.kind === 'saved') return catalog.profile.recordings.map((id) => catalog.recordingsById.get(id)).filter(Boolean);
    if (list?.kind === 'featured') return catalog.featured;
    if (list?.kind === 'parsha') return catalog.parsha;
    if (list?.kind === 'holiday') {
      const names = list.ids || [list.id];
      const ids = new Set(catalog.holidays.filter((holiday) => names.includes(holiday.id)).flatMap((holiday) => holiday.recordingIds));
      // The catalog may have been cached before the holiday window opened.
      // Match its complete library too, without waiting for another Drive scan.
      return catalog.recordings.filter((recording) => ids.has(recording.id) || names.some((name) => matchesHolidayRecording(recording, name)));
    }
    if (list?.kind === 'parsha-rabbi') return catalog.parshaByRabbi.get(list.id) || [];
    if (list?.kind === 'shmuz') return catalog.shmuz.filter((item) => Math.abs(Number(item.durationSeconds) - list.minutes * 60) <= 60);
    if (list?.kind === 'rabbi') {
      const recordings = catalog.rabbis.find((rabbi) => rabbi.id === list.id)?.recordings || [];
      return list.folderId ? recordings.filter((recording) => rabbiFolderPath(recording).some((folder) => folder.id === list.folderId)) : recordings;
    }
    if (list?.kind === 'category') {
      const ids = new Set(catalog.categories.find((category) => category.id === list.id)?.recordingIds || []);
      return catalog.recordings.filter((recording) => ids.has(recording.id));
    }
    return [];
  }

  function position(state, recording, at = now()) {
    const status = audioStatus(state.playbackId);
    const startedAt = state.playbackId ? status?.startedAt : state.playedAt;
    const elapsed = state.paused || !startedAt || status?.preparing || (status?.failed && !status.startedAt) ? 0 : Math.max(0, (Math.min(at, status?.failedAt || at) - startedAt) / 1000) * (state.rate || 1);
    const duration = Number(status?.duration || recording?.durationSeconds);
    const limit = duration > 0 ? Math.max(0, duration - 1) : 24 * 60 * 60;
    return Math.max(0, Math.min(limit, Math.floor((Number(status?.offsetSeconds ?? state.offsetSeconds) || 0) + elapsed)));
  }

  function snapshot(state, recording, at) {
    return { recordingId: state.recordingId, list: state.list, offsetSeconds: position(state, recording, at), page: state.page || 0, rate: state.rate || 1, autoNext: Boolean(state.autoNext) };
  }

  function renderPlayback(callerId, catalog, state, callId, prefix = '', announce = false) {
    const recording = catalog.recordingsById.get(state.recordingId);
    if (!recording) return main(state, callId, t("This recording is no longer available. Please choose another shiur.", "Esta grabación ya no está disponible. Elija otra clase.", "ההקלטה אינה זמינה עוד. אנא בחרו שיעור אחר."));
    const offsetSeconds = position({ offsetSeconds: state.offsetSeconds, paused: true }, state.continuingSegment ? null : recording);
    const title = recordingDetails(recording);
    let intro = prefix + (announce ? t(` Now playing: ${title}.`, ` Escuchando: ${title}.`, ` השיעור המושמע כעת: ${title}.`) : '');
    if (announce && !callSettings.get(callId)?.controlsAnnounced) {
      intro += t(' Press 8 for speed, or 2 to pause and 8 for tools.',' 8 para velocidad, 2 para pausa y después 8 para herramientas.',' 8 למהירות, 2 להשהיה ואז 8 לכלים.');
      callSettings.set(callId, { ...callSettings.get(callId), controlsAnnounced: true });
    }
    // Approximate time spent speaking before Play so seeking follows the current playback position.
    const promptMs = intro.trim().split(/\s+/).filter(Boolean).length * 375;
    const preferences = callSettings.get(callId) || {};
    const requestedRate = Number(state.rate || preferences.rate || 1);
    const rate = [0.75, 1, 1.25, 1.5, 1.75, 2].includes(requestedRate) ? requestedRate : 1;
    const autoNext = state.autoNext ?? (state.list?.kind === 'session' || Boolean(preferences.autoNext));
    const next = { rate, autoNext, retryCount: state.retryCount || undefined, mode: 'playback', recordingId: recording.id, list: state.list || { kind: 'single', id: recording.id }, page: state.page || 0, offsetSeconds, paused: Boolean(state.paused), controls: state.paused ? state.controls : undefined, playbackId: state.paused ? undefined : randomUUID(), playedAt: now() + promptMs };
    library?.track(callerId, callId, next, recording);
    if (state.paused) {
      return listen(next, callId, say(prefix || t("Paused. Press 2 to resume, 5 for the next shiur, pound to restart, 8 for listening tools and favorites, or star to return.", "Reproducción en pausa. Oprima 2 para continuar, 8 para herramientas, 5 para la siguiente clase, numeral para reiniciar o asterisco para volver.", "ההשמעה מושהית. הקישו 2 להמשך, 8 לכלים, 5 לשיעור הבא, סולמית להתחלה מחדש, או כוכבית לחזרה.")) + '<Pause length="60"/>');
    }
    const audioToken = audioTokenFor(recording, secret(), offsetSeconds, next.playbackId, rate);
    return listen(next, callId, (intro ? say(intro) : '')
      + `<Play>${xmlEscape(`${audioBaseUrl()}/api/hotline/audio/${encodeURIComponent(audioToken)}`)}</Play>`, { timeout: 1 });
  }

  function playbackEnd(callId, state, failed) {
    return listen({ ...state, mode: 'playback-end', paused: true }, callId, say(failed
      ? t("This shiur could not load. Press 2 to retry, pound to start over, 5 for the next shiur, or star to go back.", "No se pudo cargar esta clase. Oprima 2 para reintentar, 5 para saltar a la siguiente clase o asterisco para volver.", "השיעור לא נטען. הקישו 2 לניסיון נוסף, 5 לשיעור הבא, או כוכבית לחזרה.")
      : t("Playback finished. Press pound to replay, 5 for the next shiur, or star to go back.", "La reproducción terminó. Oprima numeral para repetir, 5 para la siguiente clase o asterisco para volver.", "השיעור הסתיים. הקישו סולמית להשמעה מחדש, 5 לשיעור הבא, או כוכבית לחזרה.")));
  }

  function searchPrompt(callId, state, prefix = '') {
    return listen({ mode: 'search', resume: state.resume }, callId,
      say(prefix + t(" Enter the keypad digits for the start of a word in the title, then press pound. For example, for Torah, enter 8 6 7 2 4. To go back, press star, then pound.", " Ingrese los números que corresponden al comienzo de una palabra del título y oprima numeral. Para Torá, marque 8 6 7 2 4. Para volver, oprima asterisco y luego numeral.", " הזינו את הספרות שמתאימות לאותיות באנגלית בתחילת מילה בכותרת, והקישו סולמית. למשל, לחיפוש תורה באנגלית, הקישו 8, 6, 7, 2, 4. לחזרה הקישו כוכבית ואז סולמית.")),
      { digits: 24, timeout: 7, finishOnKey: '#' });
  }

  function browsePrompt(callId, state, prefix = '') {
    return listen({ mode: 'browse', resume: state.resume }, callId,
      say(prefix + t("Browse. Press 1 to search by Rabbi last name, 2 to search by date, 3 to search by daf, 4 for smart search, 5 to enter a shiur number, 6 for voice search, 7 to build a listening session, or star to go back.", "Explorar. Oprima 1 para buscar por nombre de rabino, 2 para buscar por fecha, 3 para buscar por daf, 4 búsqueda general, 5 número de clase, 6 por voz, 7 preparar sesión o asterisco para volver.", "חיפוש. הקישו 1 לחיפוש לפי שם הרב, 2 לחיפוש לפי תאריך, 3 לחיפוש לפי דף, 4 חיפוש כללי, 5 מספר שיעור, 6 חיפוש קולי, 7 תכנון האזנה, או כוכבית לחזרה.")));
  }

  function shortcutsPrompt(callId, state) {
    return listen({ mode: 'shortcuts', resume: state.resume }, callId,
      say(t("Dial Shortcuts. Press 1 to hear all features and playback keys, 2 for smart search, 3 categories, 4 Shmuz, 5 random, 6 My Account, 7 weekly Parsha, or star for the main menu.", "Atajos. Oprima 1 para escuchar todas las funciones y los controles, 2 para buscar por título o asterisco para el menú principal.", "קיצורי דרך. הקישו 1 לכל ההוראות ומקשי ההשמעה, 2 לחיפוש, 3 לקטגוריות, 4 לשיחות, 5 לשיעור אקראי, 6 לחשבון, 7 לפרשה, או כוכבית לתפריט הראשי.")));
  }

  function dafPrompt(callId, state, prefix = '') {
    return listen({ mode: 'daf-search', tractate:state.tractate || state.list?.tractate, resume: state.resume }, callId,
      say(prefix + t(" Enter the daf number, then press pound. For daf 42, enter 4, 2, then pound. Star then pound to go back.", " Marque el número del daf y oprima numeral. Asterisco y numeral para volver.", " הקישו את מספר הדף ואז סולמית. לחזרה הקישו כוכבית ואז סולמית.")),
      { digits: 5, timeout: 7, finishOnKey: '#' });
  }

  function rabbiSearchPrompt(callId, state, prefix = '') {
    return listen({ mode: 'rabbi-search', resume: state.resume }, callId,
      say(prefix + t(" Enter keypad letters for any part of the Rabbi’s name, then pound. For Feldstein, press 3, 3, 5. Pound for all Rabbis. Star then pound to go back.", " Marque las letras del nombre del rabino y luego numeral. Para Feldstein, marque 3, 3, 5. Oprima numeral para el directorio alfabético, o asterisco y numeral para volver.", " הקישו אותיות משם הרב וסולמית. לפלדשטיין, הקישו 3, 3, 5. לרשימת הרבנים הקישו סולמית. לחזרה הקישו כוכבית ואז סולמית.")),
      { digits: 24, timeout: 12, finishOnKey: '#' });
  }

  function shmuzPrompt(callId, state, prefix = '') {
    return listen({ mode: 'shmuz-time', resume: state.resume }, callId,
      say(prefix + t(" Shmuz Hub. How many minutes do you have? Enter a number of minutes, then press pound. To go back, press star, then pound.", " Centro de Shmuz. ¿Cuántos minutos tiene? Ingrese la cantidad y oprima numeral. Para volver, oprima asterisco y luego numeral.", " שיחות חיזוק. כמה דקות יש לכם? הזינו את מספר הדקות והקישו סולמית. לחזרה הקישו כוכבית ואז סולמית.")),
      { digits: 4, timeout: 7, finishOnKey: '#' });
  }

  function datePrompt(callId, state, prefix = '') {
    return listen({ mode: 'dates', resume: state.resume }, callId,
      say(prefix + t(" Enter two digits each for month, day, and year, then pound. For November 5, 2026, enter 1 1 0 5 2 6. Star then pound to go back.", " Ingrese el mes, el día y los últimos dos dígitos del año, y oprima numeral. Para el 5 de noviembre de 2026, marque 1 1 0 5 2 6 y luego numeral. También puede usar dos dígitos para el mes y dos para el día. Para volver, oprima asterisco y luego numeral.", " הזינו את החודש, היום, ושתי הספרות האחרונות של השנה, ואז הקישו סולמית. לדוגמה, לחמישה בנובמבר 2026, הקישו 1, 1, 0, 5, 2, 6, ואז סולמית. אפשר גם להזין שתי ספרות לחודש ושתי ספרות ליום. לחזרה הקישו כוכבית ואז סולמית.")),
      { digits: 7, timeout: 7, finishOnKey: '#' });
  }

  function favoritesPrompt(callId, state, prefix = '') {
    return listen({ mode: 'favorites', resume: state.resume }, callId,
      say(prefix + t(" My Account. Press 1 for saved shiurim. 2 for saved Rabbis. 3 to continue listening. 4 for recently played. 5 to remove favorites, 6 for followed series, 7 for personal shortcuts. 8 for a private listener profile. Star to go back.", " Mi cuenta. Oprima 1 para clases guardadas, 2 para rabinos guardados, 3 para continuar escuchando, 4 para escuchar el historial, 5 para quitar favoritos, 6 para series, 7 para atajos, 8 para perfiles privados, o asterisco para volver.", " החשבון שלי. הקישו 1 לשיעורים ששמרתם, 2 לרבנים ששמרתם, 3 להמשך האזנה, 4 להאזנות האחרונות, 5 להסרת מועדפים, 6 לסדרות, 7 לקיצורים, 8 לפרופיל אישי, או כוכבית לחזרה.")));
  }

  function profileMenu(callId,prefix='') {
    return listen({mode:'profile-menu'},callId,say(prefix+t('Private listener profiles. Press 1 to sign in with your code, 2 to create a separate profile, or star to go back.', 'Perfiles privados. Uno para entrar, dos para crear un perfil, asterisco para volver.', 'פרופיל אישי. הקישו אחת לכניסה עם קוד, שתיים ליצירת פרופיל, או כוכבית לחזרה.')));
  }
  function removeMenu(callId, state) {
    return listen({ mode: 'remove-menu', resume: state.resume }, callId,
      say(t("Remove favorites. Press 1 for shiurim, 2 for Rabbis, or star to go back.", "Quitar favoritos. Oprima 1 para clases, 2 para rabinos o asterisco para volver.", "הסרת מועדפים. הקישו 1 לשיעורים, 2 לרבנים, או כוכבית לחזרה.")));
  }

  function confirmRemoval(callId, state, label) {
    return listen({ ...state, mode: 'remove-confirm' }, callId,
      say(t(`Remove ${label}? Press 1 to confirm, or star to cancel.`, `¿Quitar ${label}? Oprima 1 para confirmar o asterisco para cancelar.`, `להסיר את ${label}? הקישו 1 לאישור או כוכבית לביטול.`)));
  }

  function savePrompt(callId, state, prefix = '') {
    return listen({ ...state, mode: 'save' }, callId,
      say(prefix + t(" Press 1 to save this shiur, 2 to save its Rabbi, or 3 to resume listening. Press star for listening tools.", " Oprima 1 para guardar esta clase, 2 para guardar su rabino o 3 para continuar escuchando. Oprima asterisco para los controles.", " הקישו 1 לשמירת השיעור, 2 לשמירת הרב, או 3 להמשך האזנה. הקישו כוכבית להוראות ההשמעה.")));
  }

  function itemsFor(catalog, state) {
    if (state.mode === 'daf-scope') {
      const groups = new Map();
      for (const rec of catalog.recordings) {
        const group = dafGroup(catalog,rec);
        if (group) groups.set(group.id, group);
      }
      return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name)).concat({id:'any',name:t('All masechtos','Todos los tratados','כל המסכתות')});
    }
    if (state.mode === 'rabbi-folders') {
      return [...rabbiFolderChoices(catalog, state.list), {
        id: '', name: t('All shiurim here', 'Todas las clases de esta carpeta', 'כל השיעורים כאן'),
      }];
    }
    if (state.mode === 'categories') return categoryMenuItems(catalog, state.parentId);
    if (state.mode === 'rabbis') {
      if (state.savedOnly) return catalog.rabbis.filter((rabbi) => catalog.profile.rabbis.includes(rabbi.id));
      if (state.parshaOnly) return catalog.rabbis.filter((rabbi) => catalog.parshaByRabbi.has(rabbi.id));
      if (state.query) return catalog.rabbis.filter((rabbi) => titleKeys(rabbi.name.replace(/^(?:Rabbi|Rav|הרב)\s+/i,'')).some((word,i,words) => word.startsWith(state.query) || words.slice(i).join('').startsWith(state.query)));
      return catalog.rabbis;
    }
    return recordsFor(catalog, state.list);
  }

  function listMenu(catalog, state, callId, prefix = '') {
    if (state.list?.kind === 'smart') {
      const matches = smartSearch(catalog.recordings, state.list.query, state.list.keypad);
      if (!matches.recordings.length) return state.list.keypad ? advancedPrompt('smart-search', callId, state, t('No matching shiurim. Try fewer digits, a Rabbi name, or a broader topic. ','Sin resultados. Pruebe menos dígitos u otro tema. ','לא נמצאו שיעורים. נסו פחות ספרות או נושא רחב יותר. ')) : voicePrompt(callId, state, t('No matching shiurim. Try a shorter Rabbi name or broader topic. ','Sin resultados. Pruebe otro nombre o tema. ','לא נמצאו שיעורים. נסו שם קצר יותר או נושא אחר. '));
      if (matches.approximate) prefix += t('Closest matches. ','Coincidencias aproximadas. ','תוצאות קרובות. ');
    }
    const items = itemsFor(catalog, state);
    let title = t("Choose a shiur.", "Elija una clase.", "בחרו שיעור.");
    if (state.mode === 'rabbis') title = state.savedOnly ? t("Saved Rabbis.", "Rabinos guardados.", "רבנים ששמרתם.") : t("Rabbi directory, in alphabetical order.", "Directorio alfabético de rabinos.", "רשימת הרבנים לפי האלף בית.");
    if (state.mode === 'rabbis' && state.query) title = t("Matching Rabbis.", "Rabinos encontrados.", "רבנים שנמצאו.");
    if (state.mode === 'rabbis' && state.parshaOnly) title = t("This week’s Parsha. Choose a Rabbi.", "Parashá de esta semana. Elija un rabino.", "פרשת השבוע. בחרו רב.");
    if (state.list?.kind === 'parsha-rabbi') title = t(`This week’s Parsha with ${catalog.rabbis.find((item) => item.id === state.list.id)?.name || 'this Rabbi'}.`, `Parashá de esta semana con ${catalog.rabbis.find((item) => item.id === state.list.id)?.name || 'este rabino'}.`, `פרשת השבוע עם ${catalog.rabbis.find((item) => item.id === state.list.id)?.name || "הרב שבחרתם"}.`);
    if (state.list?.kind === 'shmuz') title = t(`Shmuessin within one minute of ${state.list.minutes} minutes.`, `Clases de Shmuz de aproximadamente ${state.list.minutes} minutos.`, `שיחות חיזוק באורך של בערך ${state.list.minutes} דקות.`);
    if (state.list?.kind === 'holiday') title = t(`${(state.list.ids || [state.list.id]).filter(Boolean).join(' / ') || 'Holiday'} shiurim.`, `Clases de ${(state.list.ids || [state.list.id]).filter(Boolean).join(' / ') || 'la festividad'}.`, `שיעורי ${(state.list.ids || [state.list.id]).filter(Boolean).join(' / ') || 'החג'}.`);
    if (state.list?.kind === 'date') title = t(`Shiurim recorded on ${sayDate(state.list.id)}.`, `Clases grabadas el ${sayDate(state.list.id)}.`, `שיעורים שהוקלטו בתאריך ${sayDate(state.list.id)}.`);
    if (state.mode === 'daf-scope') title = t('Choose a masechta for daf search.', 'Elija un tratado.', 'בחרו מסכת.');
    if (state.mode === 'categories') {
      const parent = catalog.categories.find((item) => item.id === state.parentId);
      title = parent ? t(`${parent.name}. Choose a subcategory.`, `${parent.name}. Elija una subcategoría.`, `${parent.name}. בחרו קטגוריית משנה.`) : t("Choose a category.", "Elija una categoría.", "בחרו קטגוריה.");
    }
    if (state.list?.kind === 'rabbi') {
      const rabbi = catalog.rabbis.find((item) => item.id === state.list.id);
      const folder = state.list.folderId && rabbi?.recordings.flatMap(rabbiFolderPath).find((item) => item.id === state.list.folderId);
      title = folder?.name || rabbi?.name;
    }
    if (state.mode === 'rabbi-folders') title = t(`${title || 'Rabbi'}. Choose a folder.`, `${title || 'Rabino'}. Elija una carpeta.`, `${title || 'רב'}. בחרו תיקייה.`);
    if (state.list?.kind === 'daf') title = t(`Bekiyus shiurim for daf ${state.list.number}.`, `Clases de Bekiyus para el daf ${state.list.number}.`, `שיעורי בקיאות לדף ${state.list.number}.`);
    if (state.list?.kind === 'category') title = catalog.categories.find((item) => item.id === state.list.id)?.name;
    if (state.list?.kind === 'parsha') title = t("This week's Parsha.", "Parashá de esta semana.", "פרשת השבוע.");
    if (state.list?.kind === 'featured') title = t("Featured shiurim.", "Clases destacadas.", "שיעורים נבחרים.");
    if (state.list?.kind === 'search') title = t("Title search results.", "Resultados de búsqueda por título.", "תוצאות חיפוש לפי כותרת.");
    if (state.list?.kind === 'recent') title = t('Recently played.', 'Historial de reproducción.', 'האזנות אחרונות.');
    if (state.list?.kind === 'saved') title = t("Saved shiurim.", "Clases guardadas.", "שיעורים ששמרתם.");
    if (state.removing) title = t("Choose a favorite to remove.", "Elija un favorito para quitar.", "בחרו מועדף להסרה.");
    if (state.list?.kind === 'session') title = isSpanish ? `Sesión de ${state.list.minutes} minutos. Oprima 1 para comenzar.` : isHebrew ? `תכנית של ${state.list.minutes} דקות. הקישו 1 להתחלה.` : `Your ${state.list.minutes} minute listening session. ${Math.ceil(items.reduce((sum, item) => sum + Number(item.durationSeconds) / (state.list.rate || 1), 0) / 60)} minutes total. Choose 1 to begin; the next shiur plays automatically.`;
    const page = pageItems(items, state.page);
    const next = { ...state, page: page.page, choices: page.items.map((item) => item.id) };
    const lines = page.items.map((item, index) => {
      let label = state.mode === 'recordings' ? recordingDetails(item) : item.name;
      if ((isSpanish || isHebrew) && state.mode === 'categories' && item.recordingsOnly) {
        label = label.replace(/^All shiurim in /, t('All shiurim in ', 'Todas las clases de ', 'כל השיעורים בקטגוריה '));
      }
      return say(t(`Press ${index + 1} for ${label}.`, `Oprima ${index + 1} para ${label}.`, `הקישו ${index + 1} עבור ${label}.`));
    });
    return listen(next, callId, [
      prefix && say(prefix),
      page.pages > 1 && say(t(`Page ${page.page+1} of ${page.pages}.`,`Página ${page.page+1} de ${page.pages}.`,`עמוד ${page.page+1} מתוך ${page.pages}.`)),
      page.page === 0 && say(title || t("Choose a shiur.", "Elija una clase.", "בחרו שיעור.")),
      page.page === 0 && say(items.length ? t(`${items.length} ${state.mode === 'recordings' ? 'shiurim' : 'choices'}. Press the key when you hear your choice.`, `${items.length} ${state.mode === 'recordings' ? 'clases' : 'opciones'}. Oprima la tecla al escuchar su opción.`, `${items.length} ${state.mode === "recordings" ? "שיעורים" : "אפשרויות"}. הקישו על המקש כשתשמעו את הבחירה שלכם.`) : t("There are no matching results.", "No hay resultados.", "לא נמצאו תוצאות.")),
      ...lines,
      say(t("7 previous page, 8 next page, 9 repeat this page. Star goes back, 0 main menu.", "7 página anterior, 8 siguiente, 9 repetir. Asterisco para volver, 0 menú principal.", "7 לעמוד הקודם, 8 לבא, 9 לחזרה על העמוד. כוכבית לחזרה, 0 לתפריט הראשי.")),
    ].filter(Boolean).join(''), {timeout:20});
  }

  function loading(state, digit, callId, receivedAt) {
    if ((state.waits || 0) >= 3) return main(state, callId, t('That selection is temporarily unavailable. Please choose another option.', 'Selección no disponible. Elija otra opción.', 'הבחירה אינה זמינה כרגע. בחרו אפשרות אחרת.'));
    state = {...state, waits:(state.waits || 0)+1};
    // Store only a single pending action, never a growing history or recording-ID array.
    return listen({ mode: 'loading', next: state, digit, receivedAt }, callId,
      say(t("The library is loading. Please stay on the line. Press 0 for the main menu.", "La biblioteca se está cargando. Permanezca en la línea. Oprima 0 para el menú principal.", "ספריית השיעורים נטענת. אנא הישארו על הקו. הקישו 0 לתפריט הראשי.")) + '<Pause length="2"/>', { timeout: 1 });
  }

  async function respond({ digit = '', token = '', callId = '', callerId = null, speech = '', confidence }, state) {
    const playback = (...args) => renderPlayback(callerId, ...args);
    let receivedAt = now();
    digit = String(digit).trim();
    speech = String(speech || '').trim().slice(0, 160);
    if (!state) return main({}, callId, token ? t("The menu has refreshed.", "El menú se ha actualizado.", "התפריט עודכן.") : '');
    const { exp, v, callId: ignoredCallId, ...current } = state;
    state = current;
    if (state.mode === 'favorites' && digit === '8') return profileMenu(callId);
    if (state.mode === 'profile-menu' || state.mode === 'profile-login') {
      if (digit === '*' || digit === '0') return main({}, callId);
      if (state.mode === 'profile-menu' && digit === '1') return listen({ mode:'profile-login', attempts:0 }, callId, say(t('Enter your twelve digit access code.', 'Ingrese su código de doce dígitos.', 'הקישו את הקוד בן שתים עשרה הספרות.')), {digits:12, finishOnKey:'#'});
      if (state.mode === 'profile-menu' && digit !== '2') return profileMenu(callId);
      try {
        const fresh = state.mode === 'profile-menu' ? await withDeadline(library.createPersonal(),3000) : null;
        const id = fresh?.id || await withDeadline(library.signIn(digit),2000);
        if (!id) {
          if ((state.attempts || 0) >= 2) return main({},callId,t('Sign-in ended.', 'Acceso finalizado.', 'הכניסה הסתיימה.'));
          return listen({mode:'profile-login', attempts:(state.attempts||0)+1},callId,say(t('Code not recognized. Try again or press star then pound.', 'Código incorrecto. Intente de nuevo.', 'הקוד שגוי. נסו שוב.')),{digits:12,finishOnKey:'#'});
        }
        const profile = await withDeadline(library.get(id),2000);
        identity.getStore().personal = id;
        callSettings.set(callId, profile.settings || {});
        return main({resume:profile.resume},callId,fresh ? t('Keep this private access code: ', 'Guarde este código privado: ', 'שמרו את הקוד האישי: ') + fresh.code.split('').join(' ') + '. ' + fresh.code.split('').join(' ') : t('Personal profile opened.', 'Perfil personal abierto.', 'הפרופיל האישי נפתח.'));
      } catch { return profileMenu(callId,t('Profiles are temporarily unavailable. ', 'Perfiles no disponibles. ', 'הפרופילים אינם זמינים כעת. ')); }
    }
    if (state.mode === 'loading') {
      if (digit === '0' || digit === '*') return main({ resume: state.next?.resume }, callId);
      receivedAt = state.receivedAt || receivedAt;
      digit = state.digit || '';
      state = state.next;
    }
    speech ||= state?.mode === 'voice-search' ? state.query || '' : '';
    if (!state || !['daf-scope','main', 'rabbis', 'rabbi-folders', 'categories', 'holiday-shelves', 'recordings', 'playback', 'playback-end', 'dates', 'daf-search', 'search', 'favorites', 'remove-menu', 'remove-confirm', 'save', 'browse', 'shortcuts', 'rabbi-search', 'shmuz-time', 'resume-offer', 'smart-search', 'voice-search', 'voice-confirm', 'shiur-number', 'speed', 'listen-tools', 'shortcut-set', 'shortcut-target', 'personal-shortcuts', 'followed-series', 'session-scope', 'session-time'].includes(state.mode)) return main({}, callId);
    if (state.mode === 'holiday-shelves' && digit === '*') return main(state, callId);
    // Signed menu state keeps each key tied to the choice the caller actually heard.
    const mainAction = state.mode === 'main' && /^[1-8]$/.test(digit)
      ? mainEntries(state.holidayNames ?? ['legacy'])[Number(digit) - 1]?.[0] : null;
    if (state.mode === 'main') {
      if (['', '*', '9', '#'].includes(digit)) return main(state, callId);
      if (digit === '0') return shortcutsPrompt(callId, state);
      if (mainAction === 'browse') return browsePrompt(callId, state);
      if (mainAction === 'shmuz') return shmuzPrompt(callId, state);
      if (!mainAction) return main(state, callId, t("Please choose one of the listed options.", "Elija una de las opciones anunciadas.", "אנא בחרו אחת מהאפשרויות ששמעתם."));
    }
    if (state.mode === 'browse') {
      if (digit === '1') return rabbiSearchPrompt(callId, state);
      if (digit === '2') return datePrompt(callId, state);
      if (digit === '3') state = {...state,mode:'daf-scope'};
      if (digit === '4') return advancedPrompt('smart-search', callId, state);
      if (digit === '5') return advancedPrompt('shiur-number', callId, state);
      if (digit === '6') return voicePrompt(callId, state);
      if (digit === '7') return sessionScope(callId, state);
      if (digit === '*' || digit === '0') return main(state, callId);
      if (state.mode === 'browse') return browsePrompt(callId, state);
    }
    if (state.mode === 'shortcuts') {
      if (digit === '1') return main(state, callId, fullHelp());
      if ('34567'.includes(digit) && digit) {
        const stable = {'3':'categories','4':'shmuz','5':'random','6':'account','7':'parsha'}[digit];
        const names = activeHolidayNames();
        return respond({digit:String(mainEntries(names).findIndex(([k]) => k===stable)+1),callId,callerId}, {...state,mode:'main',holidayNames:names});
      }
      if (digit === '2') return advancedPrompt('smart-search', callId, state);
      if (digit === '*' || digit === '0') return main(state, callId);
      return shortcutsPrompt(callId, state);
    }
    if (state.mode === 'resume-offer' && digit !== '1') return main(state, callId);
    if (['smart-search', 'shiur-number', 'voice-search', 'voice-confirm', 'session-scope', 'session-time'].includes(state.mode) && (digit === '*' || digit === '0')) return browsePrompt(callId, state);
    if (state.mode === 'session-scope') {
      if (digit === '1') return advancedPrompt('session-time', callId, { ...state, sessionScope: {} });
      if (!['2', '3'].includes(digit)) return sessionScope(callId, state);
    }
    if (state.mode === 'voice-search') {
      if (!speech) return digit === '1' ? advancedPrompt('smart-search', callId, state) : voicePrompt(callId, state, t('Please say a Rabbi name, topic, or holiday. ','Diga un rabino, tema o festividad. ','אמרו שם רב, נושא או חג. '));
      if (confidence !== undefined && Number(confidence) < 0.45) return listen({ mode: 'voice-confirm', query: speech, resume: state.resume }, callId, say(t(`I heard ${speech}. Press 1 to search, 2 to try speaking again, or 3 for keypad search.`,`Escuché ${speech}. 1 buscar, 2 repetir, 3 teclado.`,`שמעתי ${speech}. 1 לחיפוש, 2 לניסיון נוסף, 3 למקשים.`)));
    }
    if (state.mode === 'voice-confirm' && digit !== '1') return digit === '3' ? advancedPrompt('smart-search', callId, state) : voicePrompt(callId, state);
    if (state.mode === 'smart-search' && !/^[2-9][0-9]{1,47}$/.test(digit)) return advancedPrompt('smart-search', callId, state, t('Enter at least two keypad digits. ','Ingrese al menos dos dígitos. ','הקישו לפחות שתי ספרות. '));
    if (state.mode === 'shiur-number' && !/^\d{4,9}$/.test(digit)) return advancedPrompt('shiur-number', callId, state, t('Enter a shiur number, then pound. ','Ingrese el número de clase y numeral. ','הקישו מספר שיעור וסולמית. '));
    if (state.mode === 'session-time' && (!/^\d{1,3}$/.test(digit) || Number(digit) < 1 || Number(digit) > 180)) return advancedPrompt('session-time', callId, state, t('Choose 1 through 180 minutes. ','Elija entre 1 y 180 minutos. ','בחרו בין דקה אחת למאה ושמונים דקות. '));
    if (digit === '0' && !['playback', 'playback-end', 'save', 'search', 'dates', 'daf-search', 'rabbi-search', 'shmuz-time'].includes(state.mode)) return main(state, callId);
    if (digit === '0' && ['playback', 'playback-end', 'save'].includes(state.mode)) {
      const resume = state.mode === 'playback-end' && !state.failed ? null : snapshot(state, undefined, receivedAt);
      library?.stop(callerId, callId, resume);
      return main({ resume, compact:true }, callId);
    }
    if (state.mode === 'search') {
      if (digit === '*' || digit === '0') return shortcutsPrompt(callId, state);
      if (!/^[2-9]{2,24}$/.test(digit)) return searchPrompt(callId, state, digit ? t("Enter at least two digits from 2 through 9.", "Ingrese al menos dos dígitos del 2 al 9.", "הזינו לפחות שתי ספרות בין 2 ל-9.") : '');
    }
    if (state.mode === 'daf-search') {
      if (digit === '*' || digit === '0') return browsePrompt(callId, state);
      if (!/^\d{1,4}$/.test(digit) || !Number(digit)) return dafPrompt(callId, state, digit ? t('Enter a valid daf number.', 'Ingrese un número válido.', 'הקישו מספר דף תקין.') : '');
    }
    let requestedDate;
    if (state.mode === 'dates') {
      if (digit === '*' || digit === '0') return browsePrompt(callId, state);
      requestedDate = keypadDate(digit);
      if (!requestedDate) return datePrompt(callId, state, digit ? t("That date is invalid. Please try again.", "Esa fecha no es válida. Intente de nuevo.", "התאריך אינו תקין. אנא נסו שוב.") : '');
    }
    if (state.mode === 'rabbi-search') {
      if (digit === '*' || digit === '0') return browsePrompt(callId, state);
      if (digit && !/^[2-9]{1,24}$/.test(digit)) return rabbiSearchPrompt(callId, state, t("Enter up to 24 digits from 2 through 9.", "Ingrese tres dígitos del 2 al 9.", "הזינו שלוש ספרות בין 2 ל-9."));
    }
    let shmuzMinutes;
    if (state.mode === 'shmuz-time') {
      if (digit === '*') return main(state, callId);
      if (!/^\d{1,3}$/.test(digit) || Number(digit) < 1) return shmuzPrompt(callId, state, digit ? t("Enter a positive number of minutes.", "Ingrese una cantidad de minutos mayor que cero.", "הזינו מספר דקות גדול מאפס.") : '');
      shmuzMinutes = Number(digit);
    }
    if (state.mode === 'remove-menu' && !['1', '2'].includes(digit)) {
      if (digit === '*') return favoritesPrompt(callId, state);
      if (digit === '0') return main(state, callId);
      return removeMenu(callId, state);
    }
    if (state.mode === 'favorites') {
      if (digit === '*') return main(state, callId);
      if (!['1', '2', '3', '4', '5', '6', '7'].includes(digit)) return favoritesPrompt(callId, state);
      if (!callerId && !(digit === '3' && state.resume)) return favoritesPrompt(callId, state, t("For saved items, press 8 to open a private profile or call with caller ID.", "Marque 8 para un perfil privado o llame con identificación.", "הקישו 8 לפרופיל אישי או התקשרו ממספר גלוי."));
    }
    if (state.mode === 'favorites' && digit === '5') return removeMenu(callId, state);
    if (state.mode === 'voice-search' && speech) state = { ...state, query: speech };
    const needsProfile = (state.mode === 'main' && mainAction === 'account') || ['favorites', 'remove-menu', 'remove-confirm', 'personal-shortcuts', 'followed-series'].includes(state.mode) || state.savedOnly || state.list?.kind === 'saved'
      || state.list?.savedOnly || (state.mode === 'recordings' && digit === '*' && state.list?.shortcutSlot);
    const profileRequest = callerId && needsProfile && library
      ? withDeadline(library.get(callerId), 1600).catch(() => null)
      : Promise.resolve({ recordings: [], rabbis: [], recent: [], resume: null });
    try {
      const [source, profile] = await Promise.all([getCatalog(), profileRequest]);
      if (!profile) return main(state, callId, t("Your saved library is temporarily unavailable. Please try again.", "Su biblioteca guardada no está disponible en este momento. Intente de nuevo.", "הספרייה האישית אינה זמינה כרגע. אנא נסו שוב."));
      const catalog = needsProfile ? { ...source, profile } : source;
      if (['resume-offer', 'smart-search', 'voice-search', 'voice-confirm', 'shiur-number', 'speed', 'listen-tools', 'shortcut-set', 'shortcut-target', 'personal-shortcuts', 'followed-series', 'session-scope', 'session-time'].includes(state.mode)) return await advancedRespond(catalog, state, digit, speech, callId, callerId, playback);
      if (state.mode === 'daf-scope' && !state.choices) return listMenu(catalog,{mode:'daf-scope',resume:state.resume},callId);
      if (requestedDate) {
        if (!catalog.dates.has(requestedDate)) return datePrompt(callId, state, t(`No shiurim were found for ${sayDate(requestedDate)}. Try another date.`, `No hay clases para el ${sayDate(requestedDate)}. Intente con otra fecha.`, `לא נמצאו שיעורים בתאריך ${sayDate(requestedDate)}. נסו תאריך אחר.`));
        return listMenu(catalog, { mode: 'recordings', list: { kind: 'date', id: requestedDate }, resume: state.resume }, callId);
      }
      if (state.mode === 'search') return listMenu(catalog, { mode: 'recordings', list: { kind: 'search', digits: digit }, resume: state.resume }, callId);
      if (state.mode === 'daf-search') {
        const number = Number(digit);
        if (!dafMatches(catalog, number,state.tractate).length) return dafPrompt(callId, state, t(`No Bekiyus shiurim found for daf ${number}.`, `No hay clases de Bekiyus para el daf ${number}.`, `לא נמצאו שיעורי בקיאות לדף ${number}.`));
        return listMenu(catalog, { mode: 'recordings', list: { kind: 'daf', number, tractate:state.tractate }, resume: state.resume }, callId);
      }
      if (state.mode === 'rabbi-search') {
        const results = { mode: 'rabbis', query: digit, resume: state.resume };
        if (digit && !itemsFor(catalog, results).length) return rabbiSearchPrompt(callId, state, t("No matching results. Try fewer letters.", "No hay resultados. Pruebe con otros tres dígitos.", "לא נמצאו תוצאות. נסו שלוש ספרות אחרות."));
        return listMenu(catalog, results, callId);
      }
      if (shmuzMinutes) return listMenu(catalog, { mode: 'recordings', list: { kind: 'shmuz', minutes: shmuzMinutes }, resume: state.resume }, callId);
      if (state.mode === 'remove-menu') {
        const choices = digit === '1' ? { mode: 'recordings', list: { kind: 'saved' } } : { mode: 'rabbis', savedOnly: true };
        return listMenu(catalog, { ...choices, removing: true, resume: state.resume }, callId);
      }
      if (state.mode === 'remove-confirm') {
        const { selection, itemId, itemLabel } = state;
        if (digit === '*') return listMenu(catalog, selection, callId);
        if (digit !== '1') return confirmRemoval(callId, state, itemLabel);
        const kind = selection.mode === 'rabbis' ? 'rabbis' : 'recordings';
        try {
          if (!callerId || !library) return favoritesPrompt(callId, state);
          await withDeadline(library.remove(callerId, kind, itemId), 1800);
          return listMenu({ ...catalog, profile: { ...profile, [kind]: profile[kind].filter((id) => id !== itemId) } },
            selection, callId, t('Removed from favorites.', 'Eliminado de favoritos.', 'הוסר מהמועדפים.'));
        } catch {
          return listMenu(catalog, selection, callId, t('Removal could not be confirmed. Try again.', 'No se pudo confirmar. Intente de nuevo.', 'לא ניתן לאשר את ההסרה. נסו שוב.'));
        }
      }
      if (state.mode === 'favorites') {
        if (digit === '6') return followedPrompt(callId, state, profile);
        if (digit === '7') return personalPrompt(callId, state, profile);
        if (digit === '4') return listMenu(catalog, { mode: 'recordings', list: { kind: 'recent', ids: (profile.recent || []).slice(0, 10) }, resume: state.resume }, callId);
        if (digit === '3') {
          const resume = state.resume || profile.resume;
          return resume ? playback(catalog, { ...resume, paused: false }, callId, t("Continuing your shiur.", "Continuando su clase.", "ממשיכים את השיעור."), true)
            : favoritesPrompt(callId, state, t("You have no saved listening position yet.", "Todavía no tiene un punto de escucha guardado.", "עדיין לא נשמר מקום להמשך האזנה."));
        }
        return listMenu(catalog, digit === '1'
          ? { mode: 'recordings', list: { kind: 'saved' }, resume: state.resume }
          : { mode: 'rabbis', savedOnly: true, resume: state.resume }, callId);
      }
      if (state.mode === 'save') {
        if (digit === '3') return playback(catalog, { ...state, paused: false }, callId);
        if (digit === '*') return toolsPrompt(callId, state);
        if (!['1', '2'].includes(digit)) return savePrompt(callId, state);
        if (!callerId || !library) return savePrompt(callId, state, t("Use a visible caller ID or sign into a private profile under My Account, 8.", "Use identificación o el perfil privado en Mi cuenta, 8.", "לשמירה התקשרו ממספר גלוי או בחרו 8 בחשבון שלי."));
        const recording = catalog.recordingsById.get(state.recordingId);
        const id = digit === '1' ? recording?.id : recording?.rabbiId || recording?.rabbiName;
        if (!id) return savePrompt(callId, state, t("That item is unavailable.", "Esa opción no está disponible.", "הפריט אינו זמין."));
        try {
          const saved = await withDeadline(library.save(callerId, digit === '1' ? 'recordings' : 'rabbis', id), 1800);
          return savePrompt(callId, state, saved ? t("Saved to favorites.", "Guardado en favoritos.", "נשמר במועדפים.") : t("Already in favorites.", "Ya está en favoritos.", "כבר נמצא במועדפים."));
        } catch {
          return savePrompt(callId, state, t("Saving could not be confirmed. Check your favorites or try again.", "No se pudo confirmar que se guardó. Revise sus favoritos o intente de nuevo.", "לא ניתן לאשר שהשמירה הצליחה. בדקו את המועדפים או נסו שוב."));
        }
      }
      if (state.mode === 'playback' || state.mode === 'playback-end') {
        const recording = catalog.recordingsById.get(state.recordingId);
        const resume = snapshot(state, recording, receivedAt);
        const offsetSeconds = resume.offsetSeconds;
        const ended = state.mode === 'playback-end';
        const status = audioStatus(state.playbackId);
        const duration = Number(status?.duration || recording?.durationSeconds);
        const earlyEnd = !digit && !state.paused && state.playbackId && (!status?.startedAt
          || (duration > 0 && offsetSeconds + 5 < duration));
        const failed = ended ? state.failed : Boolean(status?.failed || earlyEnd);
        if (!recording) return main({}, callId, t("This recording is no longer available.", "Esta grabación ya no está disponible.", "ההקלטה אינה זמינה עוד."));
        if (!digit && !state.paused) {
          if (status?.continueAt && !status.failed && offsetSeconds + 4 >= status.continueAt) {
            if (!(Number(status.duration) > 0 && status.continueAt >= status.duration - 0.05)) {
              return playback(catalog, { ...state, offsetSeconds: status.continueAt, retryCount: 0, continuingSegment: true }, callId);
            }
            library?.stop(callerId, callId, null);
            return completedPlayback(catalog, { ...state, offsetSeconds }, callId, callerId, playback);
          }
          if ((status?.preparing || failed) && (state.retryCount || 0) < 4) {
            const retryCount = (state.retryCount || 0) + 1;
            const message = retryCount === 1
              ? t('The recording is loading. One moment.', 'La grabación se está cargando.', 'השיעור נטען. נא להמתין.')
              : '';
            return playback(catalog, { ...state, offsetSeconds, retryCount }, callId, message);
          }
          if (!failed) return completedPlayback(catalog, { ...state, offsetSeconds }, callId, callerId, playback);
          log('audio_early_end', new Error('Playback ended early'), { recordingId: state.recordingId });
          library?.stop(callerId, callId, failed ? resume : null);
          return playbackEnd(callId, { ...state, offsetSeconds, failed }, failed);
        }
        if (digit === '*' && (!state.controls || ended)) {
          const bookmark = ended && !failed ? null : resume;
          library?.stop(callerId, callId, bookmark);
          return listMenu(catalog, { mode: 'recordings', list: state.list, page: state.page, resume: bookmark }, callId);
        }
        if (digit === '*' && state.controls === 'quick') {
          return playback(catalog, { ...state, offsetSeconds, paused: true, controls: 'full' }, callId,
            playbackHelp + t(" Press 8 for favorites.", " Oprima 8 para favoritos.", " הקישו 8 למועדפים."));
        }
        if (state.controls === 'quick' && digit === '4') return speedPrompt(callId, { ...state, offsetSeconds });
        if (state.controls === 'quick' && digit === '6') return toolsPrompt(callId, { ...state, offsetSeconds });
        if (ended && !['2', '#', '5'].includes(digit)) return playbackEnd(callId, state, failed);
        if (!digit) return playback(catalog, state, callId, state.controls === 'quick' ? quickControls : '');
        if (digit === '8' && state.paused) return toolsPrompt(callId, {...state,offsetSeconds});
        if (digit === '2') return playback(catalog, { ...state, offsetSeconds: ended && !failed ? 0 : offsetSeconds, paused: !state.paused, retryCount: 0 }, callId);
        if (digit === '#') return playback(catalog, { ...state, offsetSeconds: 0, paused: false }, callId, '', true);
        if (digit === '5') {
          const recordings = recordsFor(catalog, state.list);
          const index = recordings.findIndex((item) => item.id === recording.id);
          const next = recordings[index + 1];
          if (!next) library?.stop(callerId, callId, ended && !failed ? null : resume);
          return index >= 0 && next ? playback(catalog, { ...state, recordingId: next.id, offsetSeconds: 0, paused: false, page: Math.floor((index + 1) / pageSize) }, callId, '', true)
            : listMenu(catalog, { mode: 'recordings', list: state.list, page: state.page, resume: ended && !failed ? null : resume }, callId, t("You have reached the last shiur in this list.", "Ha llegado a la última clase de esta lista.", "הגעתם לשיעור האחרון ברשימה."));
        }
        const seek = { '1': -30, '3': 30, '4': -60, '6': 60, '7': -300, '9': 300 }[digit];
        if (seek !== undefined) return playback(catalog, { ...state, offsetSeconds: offsetSeconds + seek, paused: false, retryCount: 0 }, callId);
        if (digit === '8') {
          const paused = {...state,offsetSeconds,playbackId:undefined,paused:true,controls:undefined};
          library?.track(callerId,callId,paused,recording);
          return speedPrompt(callId,paused);
        }
        return state.paused ? playback(catalog, state, callId, quickControls)
          : playback(catalog, { ...state, offsetSeconds }, callId);
      }
      if (state.mode === 'holiday-shelves') return listMenu(catalog, { mode: 'recordings', list: { kind: 'holiday', ids: activeHolidayNames() }, resume: state.resume }, callId);
      if (state.mode === 'main') {
        if (mainAction === 'account') return favoritesPrompt(callId, state);
        if (mainAction === 'parsha') return listMenu(catalog, { mode: 'rabbis', parshaOnly: true, resume: state.resume }, callId);
        if (mainAction === 'holiday') return activeHolidayNames().length
          ? listMenu(catalog, { mode: 'recordings', list: { kind: 'holiday', ids: activeHolidayNames() }, resume: state.resume }, callId)
          : main(state, callId, t('There are no holiday shiurim in the current holiday window.', 'No hay clases de festividades en el período actual.', 'אין שיעורי חג בתקופה הנוכחית.'));
        if (mainAction === 'categories') return listMenu(catalog, { mode: 'categories', resume: state.resume }, callId);
        if (mainAction === 'random') {
          const recording = catalog.recordings[Math.floor(Math.random() * catalog.recordings.length)];
          return recording ? playback(catalog, { recordingId: recording.id, offsetSeconds: 0 }, callId, '', true)
            : main(state, callId, t("There are no available shiurim right now.", "No hay clases disponibles en este momento.", "אין שיעורים זמינים כרגע."));
        }
        return listMenu(catalog, { mode: 'recordings', list: { kind: 'featured' }, resume: state.resume }, callId);
      }
      if (digit === '*') {
        if (state.list?.shortcutSlot) return personalPrompt(callId, state, catalog.profile);
        if (state.sessionPick && !state.parentId) return sessionScope(callId, state);
        if (state.removing) return removeMenu(callId, state);
        if (state.list?.kind === 'daf') return dafPrompt(callId, state);
        if (state.mode === 'rabbi-folders' && state.list.folderId) {
          const rabbi = catalog.rabbis.find((item) => item.id === state.list.id);
          const path = rabbi?.recordings.map(rabbiFolderPath).find((folders) => folders.some((folder) => folder.id === state.list.folderId)) || [];
          const parent = path[path.findIndex((folder) => folder.id === state.list.folderId) - 1];
          return listMenu(catalog, { ...state, page: 0, list: { ...state.list, folderId: parent?.id } }, callId);
        }
        if (state.mode === 'rabbi-folders') return listMenu(catalog, { mode: 'rabbis', query: state.list.query, page: state.list.parentPage, resume: state.resume }, callId);
        if (state.mode === 'recordings' && state.list?.kind === 'rabbi' && state.list.fromFolders) {
          const folderId = state.list.fromFolders === 'root' ? undefined : state.list.fromFolders;
          return listMenu(catalog, { mode: 'rabbi-folders', list: { ...state.list, folderId, fromFolders: undefined }, resume: state.resume }, callId);
        }
        if (state.list?.kind === 'smart' && !state.list.keypad) return voicePrompt(callId,state);
        if (state.list?.kind === 'smart') return advancedPrompt('smart-search', callId, state);
        if (state.list?.kind === 'series') return favoritesPrompt(callId, state);
        if (state.list?.kind === 'session') return sessionScope(callId, state);
        if (state.list?.kind === 'date') return datePrompt(callId, state);
        if (state.list?.kind === 'shmuz') return shmuzPrompt(callId, state);
        if (state.list?.kind === 'parsha-rabbi') return listMenu(catalog, { mode: 'rabbis', parshaOnly: true, page: state.list.parentPage, resume: state.resume }, callId);
        if (state.mode === 'rabbis' && !state.savedOnly && !state.parshaOnly) return rabbiSearchPrompt(callId, state);
        if (state.list?.kind === 'search') return searchPrompt(callId, state);
        if (['saved', 'recent'].includes(state.list?.kind) || state.savedOnly) return favoritesPrompt(callId, state);
        if (state.mode === 'recordings' && state.list?.kind === 'rabbi') return listMenu(catalog, { mode: 'rabbis', savedOnly: state.list.savedOnly, query: state.list.query, page: state.list.parentPage, resume: state.resume }, callId);
        if (state.mode === 'recordings' && state.list?.kind === 'category') return listMenu(catalog, { mode: 'categories', parentId: state.list.parentId, page: state.list.parentPage, resume: state.resume }, callId);
        if (state.mode === 'recordings' && state.list?.kind === 'holiday') return main(state, callId);
        if (state.mode === 'holiday-shelves') return main(state, callId);
        if (state.mode === 'categories' && state.parentId) {
          const parent = catalog.categories.find((item) => item.id === state.parentId);
          return listMenu(catalog, { mode: 'categories', parentId: parent?.parentId || null, resume: state.resume }, callId);
        }
        return main(state, callId);
      }
      const items = itemsFor(catalog, state);
      const page = pageItems(items, state.page);
      if (digit === '7' || digit === '8') return listMenu(catalog, {...state, page:page.page + (digit === '7' ? -1 : 1)}, callId);
      if (!digit || digit === '9') return listMenu(catalog, state, callId);
      const selectedId = state.choices?.[Number(digit) - 1];
      const selected = /^[1-6]$/.test(digit)
        ? selectedId !== undefined ? items.find((item) => item.id === selectedId) : page.items[Number(digit) - 1]
        : null;
      if (!selected) return listMenu(catalog, state, callId, t("Please press a key for one of the choices you hear.", "Oprima la tecla correspondiente a una opción anunciada.", "הקישו על המקש המתאים לאחת מהאפשרויות ששמעתם."));
      if (state.removing) {
        const { choices, ...selection } = state;
        const label = state.mode === 'rabbis' ? selected.name : recordingDetails(selected);
        return confirmRemoval(callId, { selection, itemId: selected.id, itemLabel: label.slice(0, 250), resume: state.resume }, label.slice(0, 250));
      }
      if (state.mode === 'daf-scope') return dafPrompt(callId,{...state,tractate:selected.id});
      if (state.sessionPick) {
        if (state.mode === 'categories' && !selected.recordingsOnly && categoryMenuItems(catalog, selected.id).length) return listMenu(catalog, { ...state, parentId: selected.id, page: 0 }, callId);
        return advancedPrompt('session-time', callId, { resume: state.resume, sessionScope: { kind: state.mode === 'rabbis' ? 'rabbi' : 'category', id: selected.id } });
      }
      if (state.mode === 'rabbis') {
        const list = { kind: state.parshaOnly ? 'parsha-rabbi' : 'rabbi', id: selected.id, savedOnly: state.savedOnly, query: state.query, parentPage: page.page };
        const folders = !state.parshaOnly && !state.savedOnly && rabbiFolderChoices(catalog, list).length;
        return listMenu(catalog, { mode: folders ? 'rabbi-folders' : 'recordings', list, resume: state.resume }, callId);
      }
      if (state.mode === 'rabbi-folders') {
        const list = { ...state.list, folderId: selected.id || state.list.folderId };
        if (selected.id && rabbiFolderChoices(catalog, list).length) {
          return listMenu(catalog, { mode: 'rabbi-folders', list, resume: state.resume }, callId);
        }
        list.fromFolders = state.list.folderId || 'root';
        return listMenu(catalog, { mode: 'recordings', list, resume: state.resume }, callId);
      }

      if (state.mode === 'categories') {
        if (!selected.recordingsOnly && categoryMenuItems(catalog, selected.id).length) return listMenu(catalog, { mode: 'categories', parentId: selected.id, resume: state.resume }, callId);
        return listMenu(catalog, { mode: 'recordings', list: { kind: 'category', id: selected.id, parentId: state.parentId, parentPage: page.page }, resume: state.resume }, callId);
      }
      return playback(catalog, { recordingId: selected.id, list: state.list, page: page.page, offsetSeconds: 0 }, callId, '', true);
    } catch (error) {
      log('catalog_wait', error, { mode: state.mode, listKind: state.list?.kind });
      return loading(state, digit, callId, receivedAt);
    }
  }

  function advancedPrompt(mode, callId, state, prefix = '') {
    const prompt = mode === 'shiur-number' ? t('Enter the shiur number from the website, then pound.','Ingrese el número de clase del sitio y numeral.','הקישו את מספר השיעור מהאתר וסולמית.')
      : mode === 'session-time' ? t('How many minutes do you have? Enter 1 through 180, then pound.','Ingrese de 1 a 180 minutos y numeral.','הקישו בין דקה אחת למאה ושמונים דקות וסולמית.')
      : t('Search titles, Rabbis, topics, and holidays. Enter keypad letters, with zero between words, then pound. For Torah, enter 8 6 7 2 4.','Busque por título, rabino, tema o festividad. Use cero entre palabras y termine con numeral.','לחיפוש הקישו אותיות, אפס בין מילים וסולמית בסוף. בעברית: 2 אבג, 3 דהו, 4 זחט, 5 יכל, 6 מנס, 7 עפצ, 8 קרש, 9 ת.');
    return listen({ ...state, mode }, callId, say(prefix + prompt + t(' Star then pound goes back.',' Asterisco y numeral para volver.',' כוכבית וסולמית לחזרה.')), { digits: mode === 'shiur-number' ? 10 : mode === 'session-time' ? 3 : 48, finishOnKey: '#' });
  }
  function voicePrompt(callId, state, prefix = '') {
    return listen({ mode: 'voice-search', resume: state.resume }, callId,
      say(prefix + t('After this prompt, say a Rabbi name, topic, or holiday. Press 1 for keypad search, or star to go back.','Diga el nombre de un rabino, tema o festividad. Uno para teclado, asterisco para volver.','אמרו שם רב, נושא או חג. 1 לחיפוש במקשים וכוכבית לחזרה.')),
      { input: 'speech dtmf', language: locale, timeout: 7, hints: 'Rabbi,Shivti,Torah,shiur,Chanukah,Pesach,Shabbos,Kiddushin,Feldstein,Bornstein,Pfeifer,' + speechHints() });
  }
  function sessionScope(callId, state) {
    return listen({ mode: 'session-scope', resume: state.resume }, callId, say(t('Build a listening session. Press 1 for all topics, 2 to choose a Rabbi, 3 to choose a category, or star to go back.','Prepare una sesión. 1 todos los temas, 2 por rabino, 3 por categoría, asterisco para volver.','תכנון האזנה. 1 לכל הנושאים, 2 לבחירת רב, 3 לקטגוריה, כוכבית לחזרה.')));
  }
  function speedPrompt(callId, state, prefix = '') {
    return listen({ ...state, mode: 'speed' }, callId, say(prefix + t('Playback speed. Press 1 for three-quarter speed, 2 for normal, 3 for 1.25, 4 for 1.5, 5 for 1.75, or 6 for double speed. Star resumes without changing speed.','Velocidad. 1 para 0,75; 2 normal; 3 para 1,25; 4 para 1,5; 5 para 1,75; 6 doble. Asterisco para continuar.','מהירות השמעה. 1 לשלושה רבעים, 2 לרגיל, 3 לאחד ורבע, 4 לאחד וחצי, 5 לאחד ושלושה רבעים, 6 לכפול. כוכבית להמשך.')));
  }
  function toolsPrompt(callId, state, prefix = '') {
    return listen({ ...state, mode: 'listen-tools' }, callId, say(prefix + t('Listening tools. Press 1 to turn automatic next shiur on or off, 2 to follow this series, 3 to assign this Rabbi or folder a personal shortcut, 4 to hear the shiur number, 5 to build a listening session, 6 for favorites, or star to resume.','Herramientas. 1 reproducción automática, 2 seguir serie, 3 asignar atajo, 4 número de clase, 5 preparar sesión, 6 favoritos. Asterisco para continuar.','כלי האזנה. 1 להפעלה אוטומטית, 2 למעקב אחרי סדרה, 3 לקיצור אישי, 4 למספר השיעור, 5 לתכנון האזנה, 6 למועדפים. כוכבית להמשך.')));
  }
  function personalPrompt(callId, state, profile, prefix = '') {
    const entries = Object.entries(profile.shortcuts || {}).filter(([slot]) => /^[1-9]$/.test(slot));
    return listen({ mode: 'personal-shortcuts', removing:state.removing, resume: state.resume }, callId, say(prefix + (state.removing?t('Choose a shortcut to delete. ','Elija el atajo que desea quitar. ','בחרו קיצור למחיקה. '):t('Personal shortcuts. ','Atajos personales. ','קיצורים אישיים. ')) + (entries.length
      ? entries.map(([slot, target]) => t(`Press ${slot} for ${target.label}.`,`Oprima ${slot} para ${target.label}.`,`הקישו ${slot} עבור ${target.label}.`)).join(' ')
      : t('No shortcuts yet. While listening, press 2, then 8, then 3 to assign one.','Sin atajos. Al escuchar, marque 2, 8 y 3 para crear uno.','אין קיצורים. בזמן השמעה הקישו 2, 8 ואז 3 ליצירת קיצור.')) + t(' Pound to delete a shortcut. Star to go back.',' Numeral para borrar, asterisco para volver.',' סולמית למחיקה, כוכבית לחזרה.')));
  }
  function followedPrompt(callId, state, profile, prefix = '') {
    const page = pageItems(profile.series || [], state.page);
    return listen({ mode: 'followed-series', removing:state.removing, choices: page.items.map((item) => `${item.id}|${item.folderId || ''}`), page: page.page, resume: state.resume }, callId,
      say(prefix + (state.removing?t('Choose a series to unfollow. ','Elija la serie que desea dejar de seguir. ','בחרו סדרה להסרת המעקב. '):t('Followed series. ','Series seguidas. ','סדרות במעקב. ')) + (page.items.length ? page.items.map((item, index) => t(`Press ${index+1} for ${item.label}.`,`Oprima ${index+1} para ${item.label}.`,`הקישו ${index+1} עבור ${item.label}.`)).join(' ') : t('No followed series yet. Follow a series from the listening tools.','No sigue ninguna serie. Puede hacerlo en herramientas.','עדיין אין סדרות במעקב. אפשר לעקוב דרך כלי ההאזנה.')) + t(' 7 previous page, 8 next page, 9 repeat. Pound to unfollow. Star to go back.',' 7 anterior, 8 siguiente, 9 repetir. Numeral para dejar de seguir. Asterisco para volver.',' 7 לעמוד הקודם, 8 לבא, 9 לחזרה. סולמית לביטול מעקב וכוכבית לחזרה.')), {timeout:20});
  }
  function completedPlayback(catalog, state, callId, callerId, playback) {
    library?.complete?.(callerId, state.recordingId, state.list).catch(() => {});
    if (state.autoNext) {
      const recordings = recordsFor(catalog, state.list);
      const index = recordings.findIndex((item) => item.id === state.recordingId);
      const next = index >= 0 && recordings[index + 1];
      if (next) return playback(catalog, { ...state, recordingId: next.id, offsetSeconds: 0, retryCount: 0, continuingSegment: false, paused: false }, callId, t('Next shiur. ','Clase siguiente. ','השיעור הבא. '), true);
    }
    library?.stop(callerId, callId, null);
    return playbackEnd(callId, { ...state, failed: false }, false);
  }
  async function advancedRespond(catalog, state, digit, speech, callId, callerId, playback) {
    if (state.mode === 'resume-offer') return state.resume ? playback(catalog, { ...state.resume, paused: false }, callId, t('Continuing your shiur. ','Continuando su clase. ','ממשיכים בשיעור. '), true) : main(state, callId);
    if (state.mode === 'voice-search' || state.mode === 'voice-confirm' || state.mode === 'smart-search') {
      const query = state.mode === 'voice-confirm' ? state.query : speech || digit;
      return listMenu(catalog, { mode: 'recordings', list: { kind: 'smart', query, keypad: state.mode === 'smart-search' }, resume: state.resume }, callId);
    }
    if (state.mode === 'shiur-number') {
      const recording = catalog.recordings.find((item) => item.shiurNumber === digit);
      return recording ? playback(catalog, { recordingId: recording.id }, callId, '', true) : advancedPrompt('shiur-number', callId, state, t('That shiur number is unavailable. Check the number or try smart search. ','Clase no disponible. Revise el número o pruebe la búsqueda. ','מספר השיעור אינו זמין. בדקו את המספר או נסו חיפוש. '));
    }
    if (state.mode === 'session-scope') return listMenu(catalog, { mode: digit === '2' ? 'rabbis' : 'categories', sessionPick: true, resume: state.resume }, callId);
    if (state.mode === 'session-time') {
      const rate = callSettings.get(callId)?.rate || 1;
      return listMenu(catalog, { mode: 'recordings', list: { kind: 'session', minutes: Number(digit), scope: state.sessionScope, rate }, resume: state.resume }, callId);
    }
    if (state.mode === 'speed') {
      if (digit === '*') return playback(catalog, { ...state, paused: false }, callId);
      const rate = [0.75, 1, 1.25, 1.5, 1.75, 2][Number(digit) - 1];
      if (!rate) return speedPrompt(callId, state);
      callSettings.set(callId, { ...callSettings.get(callId), rate });
      let prefix = t(`Playback speed ${rate}. `,`Velocidad ${rate}. `,`מהירות ${rate}. `);
      if (callerId && library?.settings) try { await withDeadline(library.settings(callerId, { rate }), 1600); } catch { prefix += t('This speed is set for this call; saving it for later could not be confirmed. ','La velocidad se aplicó solo a esta llamada. ','המהירות עודכנה לשיחה זו בלבד. '); }
      return playback(catalog, { ...state, rate, paused: false, controls: undefined }, callId, prefix);
    }
    if (state.mode === 'listen-tools') {
      if (digit === '*') return playback(catalog, { ...state, paused: false }, callId);
      const recording = catalog.recordingsById.get(state.recordingId);
      if (!recording) return main(state, callId);
      if (digit === '1') {
        const autoNext = !state.autoNext;
        callSettings.set(callId, { ...callSettings.get(callId), autoNext });
        let saved = true;
        if (callerId && library?.settings) try { await withDeadline(library.settings(callerId, { autoNext }), 1600); } catch { saved = false; }
        return toolsPrompt(callId, { ...state, autoNext }, t(`Automatic next shiur ${autoNext ? 'on' : 'off'}. `,`Reproducción automática ${autoNext?'activada':'desactivada'}. `,`השמעה אוטומטית ${autoNext?'פעילה':'כבויה'}. `) + (saved?'':t('Setting not saved for future calls. ','Cambio no guardado. ','השינוי לא נשמר להבא. ')));
      }
      if (digit === '4') return toolsPrompt(callId, state, recording.shiurNumber ? t('Shiur number ','Número de clase ','מספר שיעור ') + recording.shiurNumber.split('').join(' ') + '. ' : t('The shiur number is temporarily unavailable. ','El número de clase no está disponible. ','מספר השיעור אינו זמין כעת. '));
      if (digit === '5') return sessionScope(callId, state);
      if (digit === '6') return savePrompt(callId,state);
      if (!callerId) return toolsPrompt(callId,state,t('Use a visible caller ID or choose My Account, 8. ','Use identificación o elija Mi cuenta, 8. ','בחרו 8 בחשבון שלי או התקשרו ממספר גלוי. '));
      const target = seriesFor(recording);
      if (digit === '3') return listen({ ...state, mode: 'shortcut-target', target }, callId, say(t('Personal shortcut. Press 1 for this Rabbi, 2 for the current series or folder, or star to cancel.','Atajo personal. 1 para este rabino, 2 para la serie, asterisco para cancelar.','קיצור אישי. 1 לרב הזה, 2 לסדרה או לתיקייה, כוכבית לביטול.')));
      if (digit === '2') try {
        if (!await withDeadline(library.follow(callerId, target), 1600)) throw new Error('Unavailable');
        return toolsPrompt(callId, state, t('Series followed. Find it under My Account, followed series. ','Serie guardada en Mi cuenta. ','הסדרה נשמרה בחשבון שלי. '));
      } catch { return toolsPrompt(callId, state, t('Following this series could not be confirmed. Please try again. ','No se confirmó el seguimiento. Intente de nuevo. ','המעקב לא אושר. נסו שוב. ')); }
      return toolsPrompt(callId, state);
    }
    if (state.mode === 'shortcut-target') {
      if (!['1', '2'].includes(digit)) return toolsPrompt(callId, state);
      const recording = catalog.recordingsById.get(state.recordingId);
      const target = digit === '1' ? { kind: 'rabbi', id: recording.rabbiId || recording.rabbiName, label: recording.rabbiName } : state.target;
      return listen({ ...state, mode: 'shortcut-set', target }, callId, say(t(`Assign ${target.label} to a personal shortcut. Press any digit from 1 through 9. An existing shortcut on that digit will be replaced. Star cancels.`,`Asignar ${target.label}. Elija 1 a 9; sustituye el atajo anterior. Asterisco cancela.`,`שיוך ${target.label}. בחרו 1 עד 9. קיצור קודם יוחלף. כוכבית לביטול.`)));
    }
    if (state.mode === 'shortcut-set') {
      if (digit === '*') return toolsPrompt(callId, state);
      if (!/^[1-9]$/.test(digit)) return toolsPrompt(callId, state, t('Shortcut assignment cancelled. ','Asignación cancelada. ','שיוך הקיצור בוטל. '));
      try {
        if (!callerId || !await withDeadline(library.shortcut(callerId, digit, state.target), 1600)) throw new Error('Unavailable');
        return toolsPrompt(callId, state, t(`Personal shortcut ${digit} saved. `,`Atajo ${digit} guardado. `,`קיצור ${digit} נשמר. `));
      } catch { return toolsPrompt(callId, state, t('The shortcut could not be saved. Please try again. ','No se guardó el atajo. Intente de nuevo. ','הקיצור לא נשמר. נסו שוב. ')); }
    }
    if (state.mode === 'personal-shortcuts') {
      if (digit === '*') return favoritesPrompt(callId, state);
      if (digit === '#') return personalPrompt(callId,{...state,removing:true},catalog.profile);
      const target = catalog.profile.shortcuts?.[digit];
      if (state.removing && target) { await library.deleteShortcut(callerId,digit); return personalPrompt(callId,{},await library.get(callerId),t('Shortcut deleted. ','Atajo eliminado. ','הקיצור נמחק. ')); }
      return target ? listMenu(catalog, { mode: 'recordings', list: { ...target, shortcutSlot: digit }, resume: state.resume }, callId) : personalPrompt(callId, state, catalog.profile);
    }
    if (state.mode === 'followed-series') {
      if (digit === '#' && !state.removing) return followedPrompt(callId,{...state,removing:true},catalog.profile);
      if (digit === '*' && state.removing) return followedPrompt(callId,{...state,removing:false},catalog.profile);
      if (digit === '*') return favoritesPrompt(callId, state);
      if (['','7','8','9'].includes(digit)) return followedPrompt(callId,{...state,page:(state.page||0)+(digit==='7'?-1:digit==='8'?1:0)},catalog.profile);
      const key = state.choices?.[Number(digit) - 1];
      const target = catalog.profile.series?.find((item) => `${item.id}|${item.folderId || ''}` === key);
      if (!target) return followedPrompt(callId, state, catalog.profile);
      if (state.removing) { await library.unfollow(callerId,target); return followedPrompt(callId,{page:0},await library.get(callerId),t('Series removed. ','Serie eliminada. ','הסדרה הוסרה. ')); }
      const records = seriesRecordings(catalog.recordings, target);
      const completed = new Set(catalog.profile.completed || []);
      const resume = catalog.profile.resume;
      const progress = records.findIndex((item) => item.id === target.lastCompleted);
      const remaining = records.slice(progress + 1);
      const recording = remaining.find((item) => item.id === resume?.recordingId && !completed.has(item.id)) || remaining.find((item) => !completed.has(item.id));
      return recording ? playback(catalog, { recordingId: recording.id, list: target, offsetSeconds: recording.id === resume?.recordingId ? resume.offsetSeconds : 0 }, callId, t('Continuing your series. ','Continuando la serie. ','ממשיכים בסדרה. '), true) : followedPrompt(callId, state, catalog.profile, t('You are caught up with this series. ','Terminó esta serie. ','סיימתם את הסדרה. '));
    }
    return main(state, callId);
  }

  function voice(callId = '', introAudioUrl = '', resume = null, firstName = null, settings = {}) {
    callSettings.delete(callId); callSettings.set(callId, settings);
    while (callSettings.size > 500) callSettings.delete(callSettings.keys().next().value);
    let intro = '';
    try { const value = new URL(introAudioUrl); if (value.protocol === 'https:') intro = `<Play>${xmlEscape(value.toString())}</Play>`; } catch {}
    if (resume) return listen({ mode: 'resume-offer', resume: { ...resume, rate: settings.rate || resume.rate || 1 } }, callId, intro + say(firstName ? `Welcome back ${firstName}. Press 1 to continue your last shiur, or 2 for the main menu.` : 'Welcome back to Shivti Torah. Press 1 to continue your last shiur, or 2 for the main menu.'));
    return main({ resume, compact:!offerLanguages }, callId, '', intro, firstName);
  }
  return { voice, respond, main };
}

module.exports = { createHotlineMenu, pageItems, pageSize };
