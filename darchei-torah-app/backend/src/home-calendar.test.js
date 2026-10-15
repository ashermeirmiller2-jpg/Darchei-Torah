const assert = require('node:assert/strict');
const {
  getDateAwareFeaturedRecordings,
  getRecordingsForThisWeekParsha,
  getThisWeekParsha,
  hasParshaTitleMatch,
  initializeHomeCalendar,
  isRecordingNearCalendarDate,
} = require('./home-calendar');

async function run() {
  await initializeHomeCalendar();
  const timeZone = 'America/New_York';
  const now = new Date('2026-10-15T16:00:00.000Z');

  for (const offset of [-5, 5]) {
    const date = new Date(now.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
    assert.equal(isRecordingNearCalendarDate({ recordingDate: date }, now, timeZone), true, `${date} is inclusive`);
  }
  for (const offset of [-6, 6]) {
    const date = new Date(now.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
    assert.equal(isRecordingNearCalendarDate({ recordingDate: date }, now, timeZone), false, `${date} is outside window`);
  }
  assert.equal(isRecordingNearCalendarDate({ name: 'No date or structured date.mp3' }, now, timeZone), false);
  assert.equal(isRecordingNearCalendarDate({ hebrewDate: { day: 4, month: 8, year: 5780 } }, now, timeZone), true);
  assert.equal(isRecordingNearCalendarDate({ hebrewDate: '4 Cheshvan 5780' }, now, timeZone), true);
  assert.equal(isRecordingNearCalendarDate({ hebrewDate: { day: 15, month: 8, year: 5780 } }, now, timeZone), false);

  const selected = getDateAwareFeaturedRecordings([
    { id: 'manual', featured: true, title: 'Admin choice' },
    { id: 'date', recordingDate: '2026-10-20', title: 'Date match' },
    { id: 'near-both', featured: true, recordingDate: '2026-10-20', title: 'Deduplicate me' },
    { id: 'unrelated', recordingDate: '2026-10-22', title: 'Not a match' },
  ], ['manual', 'near-both'], now, timeZone);
  assert.deepEqual(selected.map((recording) => recording.id).sort(), ['date', 'manual', 'near-both']);
  assert.equal(new Set(selected.map((recording) => recording.id)).size, selected.length);

  const shabbatDate = new Date('2026-10-15T16:00:00.000Z');
  assert.deepEqual(getThisWeekParsha(shabbatDate, timeZone, false), ['Noach']);
  assert.deepEqual(getThisWeekParsha(shabbatDate, timeZone, true), ['Noach']);
  assert.equal(getThisWeekParsha(new Date('2026-04-02T16:00:00.000Z'), timeZone, false), null);

  assert.equal(hasParshaTitleMatch({ title: 'Parshas Noach: Building the Teivah' }, ['Noach']), true);
  assert.equal(hasParshaTitleMatch({ title: 'פרשת נח - שיעור' }, ['Noach']), true);
  assert.equal(hasParshaTitleMatch({ title: 'A Noah’s Ark discussion' }, ['Noach']), false);
  assert.equal(hasParshaTitleMatch({ title: 'A recording about Boaz' }, ['Bo']), false);
  assert.equal(hasParshaTitleMatch({ title: 'Parshas Ki Savo' }, ['Ki Tavo']), true);
  assert.equal(hasParshaTitleMatch({ title: 'An unrelated shiur' }, ['Noach']), false);

  const parshaRecordings = getRecordingsForThisWeekParsha([
    { id: 'title-match', title: 'Parshas Noach' },
    { id: 'structured-match', title: 'Some class', parshaName: 'Noach' },
    { id: 'duplicate', title: 'Noach', parsha: ['Noach'] },
    { id: 'wrong-week', title: 'Parshas Lech Lecha' },
  ], ['Noach']);
  assert.deepEqual(parshaRecordings.map((recording) => recording.id), ['title-match', 'structured-match', 'duplicate']);
  assert.equal(new Set(parshaRecordings.map((recording) => recording.id)).size, parshaRecordings.length);
  console.log('featured calendar and weekly Parsha tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
