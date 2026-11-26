const assert = require('node:assert/strict');
const { initializeHomeCalendar, getHolidayShelves } = require('./home-calendar');
const { createHotlineMenu } = require('./hotline-menu');
const { normalizeCatalog, decodeToken, encodeToken } = require('./hotline');

async function run() {
  await initializeHomeCalendar();
  const secret = 'holiday-menu-test';
  const timeZone = 'America/New_York';
  let clock = Date.parse('2026-11-18T17:00:00Z');
  let sourceRequests = 0;
  let profileRequests = 0;
  let unavailable = false;
  const recordings = Array.from({ length: 14 }, (_, index) => ({
    id: `holiday-${index}`, title: `Chanaka ${5775 + index}`, rabbiName: 'Rabbi Chaim', rabbiId: 'chaim',
    categoryId: 'torah', category: 'Torah', streamUrl: '/audio', durationSeconds: 600,
  }));
  const source = normalizeCatalog({ recordings, categories: [{ id: 'torah', name: 'Torah' }],
    holidays: [{ name: 'Chanukah', recordings }, { name: 'Pesach', recordings: [recordings[0]] }],
  });
  const options = {
    secret: () => secret, now: () => clock,
    actionUrl: () => 'https://example.com/api/hotline/gather', audioBaseUrl: () => 'https://example.com',
    getHolidayNames: (at) => getHolidayShelves([], new Date(at), timeZone).map((shelf) => shelf.name),
    getCatalog: async () => { sourceRequests++; if (unavailable) throw new Error('offline'); return source; },
    library: { track() {}, stop() {}, get: async () => { profileRequests++; return { recordings: [], rabbis: [], recent: [], resume: null }; } },
  };
  const menu = createHotlineMenu(options);
  const labels = (xml) => xml.replace(/<sub alias="[^"]*">([^<]*)<\/sub>/g, '$1');
  const state = (xml) => {
    assert.match(xml, /<Gather.*actionOnEmptyResult="true"/);
    assert.doesNotMatch(xml, /<Hangup/);
    const action = xml.match(/<Gather[^>]+action="([^"]+)"/)[1].replace(/&amp;/g, '&');
    assert.ok(action.length < 1600);
    const token = new URL(action).searchParams.get('state');
    return { token, value: decodeToken(token, secret, clock) };
  };
  const step = (xml, digit = '', engine = menu) => engine.respond({ token: state(xml).token, digit, callId: 'holiday-call', callerId: 'caller' });
  const voice = () => menu.voice('holiday-call');
  const outside = voice();
  assert.doesNotMatch(labels(outside), /holiday shiurim/);
  assert.match(labels(await step(outside,"#")), /Press 4 for Categories.*Press 5 for Shmuz Hub.*Press 6 for a random.*Press 7 for My Account/);
  assert.equal(sourceRequests, 0, 'The first greeting must not wait for the recording catalog');
  assert.equal(state(await step(outside, '4')).value.mode, 'categories');
  assert.equal(state(await step(outside, '5')).value.mode, 'shmuz-time');
  assert.equal(state(await step(outside, '6')).value.mode, 'playback');
  assert.equal(state(await step(outside, '7')).value.mode, 'favorites');
  assert.equal(profileRequests, 1, 'The shifted account key must load caller favorites');
  assert.equal(state(await step(outside, '8')).value.mode, 'main');

  clock = Date.parse('2026-11-19T17:00:00Z');
  const duringWindow = voice();
  assert.deepEqual(state(duringWindow).value.holidayNames, ['Chanukah']);
  assert.match(labels(await step(duringWindow,"#")), /Press 4 for holiday shee-oo-rim.*Press 5 for Categories.*Press 6 for Shmuz Hub.*Press 7 for a random.*Press 8 for My Account/);
  const holidayList = await step(duringWindow, '4');
  assert.equal(state(holidayList).value.mode, 'recordings');
  assert.equal(state(holidayList).value.list.kind, 'holiday');
  assert.match(labels(holidayList), /14 shee-oo-rim/);
  assert.match(labels(holidayList), /Press 1 for Rabbi Chaim/);
  assert.doesNotMatch(labels(holidayList), /Press 1 for Chanukah/);
  let page = holidayList;
  const heard = [];
  while (heard.length < recordings.length) {
    heard.push(...state(page).value.choices);
    if (heard.length < recordings.length) page = await step(page,'8');
  }
  assert.deepEqual(heard, recordings.map((recording) => recording.id), 'Every matching shiur must be announced');
  const playing = await step(holidayList, '1');
  assert.equal(state(playing).value.recordingId, recordings[0].id, 'The first choice plays a shiur directly');
  assert.equal(state(await step(holidayList, '*')).value.mode, 'main');
  assert.equal(state(await step(duringWindow, '5')).value.mode, 'categories');
  assert.equal(state(await step(duringWindow, '6')).value.mode, 'shmuz-time');
  assert.equal(state(await step(duringWindow, '7')).value.mode, 'playback');
  assert.equal(state(await step(duringWindow, '8')).value.mode, 'favorites');
  assert.equal(profileRequests, 2);

  const staleSource = normalizeCatalog({ recordings: [...recordings, { ...recordings[0], id: 'pesach-only', title: 'Pesach 5775' }] });
  const staleMenu = createHotlineMenu({ ...options, getCatalog: async () => staleSource });
  const freshHolidayList = await step(staleMenu.voice('holiday-call'), '4', staleMenu);
  assert.match(labels(freshHolidayList), /14 shee-oo-rim/, 'The first day must work even when cached holiday shelves were built before the window opened');
  assert.doesNotMatch(freshHolidayList, /pesach-only/);

  // A cold catalog must retain the originally announced choice while loading.
  unavailable = true;
  const pending = await step(duringWindow, '5');
  assert.equal(state(pending).value.mode, 'loading');
  unavailable = false;
  assert.equal(state(await step(pending)).value.mode, 'categories');

  // Signed keys remain tied to what was heard when midnight changes the menu.
  clock = Date.parse('2026-12-12T17:00:00Z');
  const lastDay = voice();
  assert.deepEqual(state(lastDay).value.holidayNames, ['Chanukah']);
  clock = Date.parse('2026-12-13T17:00:00Z');
  // Fresh tokens near midnight stay valid across the boundary.
  const priorNight = encodeToken({ v: 2, mode: 'main', callId: 'holiday-call', holidayNames: ['Chanukah'], language: 'en' }, secret, clock - 60_000, 6 * 60 * 60);
  const oldCategories = await menu.respond({ token: priorNight, digit: '5', callId: 'holiday-call' });
  assert.equal(state(oldCategories).value.mode, 'categories', 'A key already announced must not silently change meaning');
  const after = voice();
  assert.doesNotMatch(labels(after), /holiday shee-oo-rim/);
  assert.match(labels(await step(after,"#")), /Press 4 for Categories/);
  assert.equal(state(await step(after, '4')).value.mode, 'categories', 'A stale catalog must not keep the holiday menu visible');

  // Older holiday-name menus are upgraded to the direct recording list.
  clock = Date.parse('2026-11-22T17:00:00Z');
  const legacyToken = encodeToken({ v: 2, mode: 'holiday-shelves', callId: 'holiday-call', language: 'en' }, secret, clock);
  const legacy = await menu.respond({ token: legacyToken, digit: '1', callId: 'holiday-call' });
  assert.equal(state(legacy).value.mode, 'recordings');
  assert.doesNotMatch(labels(legacy), /Press 1 for Chanukah/);

  const overlapSource = normalizeCatalog({ recordings,
    holidays: [{ name: 'Sukkot', recordings: recordings.slice(0, 8) }, { name: 'Shemini Atzeret & Simchat Torah', recordings: recordings.slice(6) }],
  });
  const overlapMenu = createHotlineMenu({ ...options, getHolidayNames: () => ['Sukkot', 'Shemini Atzeret & Simchat Torah'], getCatalog: async () => overlapSource });
  const combined = await step(overlapMenu.voice('holiday-call'), '4', overlapMenu);
  assert.match(labels(combined), /14 shee-oo-rim/, 'Overlapping holidays share one deduplicated list');
  assert.doesNotMatch(labels(combined), /Press 1 for Sukkot/);
  console.log('Holiday window boundaries, automatic numbering, direct lists, all results, overlap and cold-catalog recovery passed');
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
