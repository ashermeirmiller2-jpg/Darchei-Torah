const assert = require('node:assert/strict');
const {
  getDateAwareFeaturedRecordings,
  getHomepageFeaturedRecordings,
  getHolidayShelves,
  getRecordingsForThisWeekParsha,
  getThisWeekParsha,
  getWeeklyParshaSourceCategoryId,
  hasParshaTitleMatch,
  initializeHomeCalendar,
  isRecordingNearCalendarDate,
  titleDateParts,
} = require('./home-calendar');

async function run() {
  await initializeHomeCalendar();
  const timeZone = 'America/New_York';
  const now = new Date('2026-10-15T16:00:00.000Z');

  for (const offset of [-3, 0]) {
    const date = new Date(now.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
    assert.equal(isRecordingNearCalendarDate({ recordingDate: date }, now, timeZone), true, `${date} is inclusive`);
  }
  for (const offset of [-4, 1]) {
    const date = new Date(now.getTime() + offset * 86_400_000).toISOString().slice(0, 10);
    assert.equal(isRecordingNearCalendarDate({ recordingDate: date }, now, timeZone), false, `${date} is outside window`);
  }
  assert.equal(isRecordingNearCalendarDate({ name: 'No date or structured date.mp3' }, now, timeZone), false);
  assert.equal(isRecordingNearCalendarDate({ title: 'Shiur Oct 15' }, now, timeZone, 5, true), true);
  assert.equal(isRecordingNearCalendarDate({ title: 'Shiur 10/10' }, now, timeZone, 5, true), true);
  assert.equal(isRecordingNearCalendarDate({ title: 'Shiur Oct 9' }, now, timeZone, 3, true), false);
  assert.equal(isRecordingNearCalendarDate({ title: 'Shiur Oct 16' }, now, timeZone, 3, true), false);
  assert.equal(titleDateParts({ title: 'Shiur 2026-10-15' }, now, timeZone).date, '2026-10-15');
  const newYear = new Date('2027-01-02T16:00:00.000Z');
  assert.equal(isRecordingNearCalendarDate({ title: 'Shiur Dec 31' }, newYear, timeZone, 5, true), true);
  assert.equal(isRecordingNearCalendarDate({ hebrewDate: { day: 4, month: 8, year: 5780 } }, now, timeZone), true);
  assert.equal(isRecordingNearCalendarDate({ hebrewDate: '4 Cheshvan 5780' }, now, timeZone), true);
  assert.equal(isRecordingNearCalendarDate({ hebrewDate: { day: 15, month: 8, year: 5780 } }, now, timeZone), false);

  const selected = getDateAwareFeaturedRecordings([
    { id: 'manual', featured: true, title: 'Admin choice' },
    { id: 'date', recordingDate: '2026-10-14', title: 'Date match' },
    { id: 'near-both', featured: true, recordingDate: '2026-10-14', title: 'Deduplicate me' },
    { id: 'unrelated', recordingDate: '2026-10-20', title: 'Not a match' },
  ], ['manual', 'near-both'], now, timeZone);
  assert.deepEqual(selected.map((recording) => recording.id).sort(), ['date', 'manual', 'near-both']);
  assert.equal(new Set(selected.map((recording) => recording.id)).size, selected.length);
  assert.deepEqual(
    getHomepageFeaturedRecordings([
      { id: 'featured-without-title', title: '', recordingDate: '2026-10-15', featured: true },
      { id: 'readable-fallback', title: 'A real shiur title', recordingDate: '2026-10-14' },
      { id: 'also-titleless', title: '', recordingDate: '2026-10-15' },
    ], ['featured-without-title'], now, timeZone).map((recording) => recording.id),
    ['readable-fallback'],
  );
  assert.deepEqual(
    getHomepageFeaturedRecordings([
      { id: 'configured', title: 'Curated shiur', featured: true, recordingDate: '2026-10-15' },
      { id: 'fallback', title: 'Another shiur', recordingDate: '2026-10-01' },
    ], ['configured'], now, timeZone).map((recording) => recording.id),
    ['configured'],
  );
  assert.equal(
    getHomepageFeaturedRecordings(
      Array.from({ length: 15 }, (_, index) => ({ id: `fallback-${index}`, title: `Shiur ${index}`, recordingDate: '2026-10-15' })),
      [],
      now,
      timeZone,
    ).length,
    15,
  );

  const fiveDays = [
    { id: 'today', title: 'Today’s shiur', recordingDate: '2026-11-15' },
    { id: 'title-date', title: 'Nov 11 2026 Torah study', recordedAt: '2026-10-01T15:00:00Z' },
    { id: 'too-old', title: 'Nov 10 2026 Torah study', recordingDate: '2026-11-15' },
    { id: 'future', title: 'Nov 16 2026 Torah study' },
    { id: 'untitled', title: '', recordingDate: '2026-11-15' },
  ];
  assert.deepEqual(getHomepageFeaturedRecordings(
    fiveDays, [], new Date('2026-11-15T16:00:00Z'), timeZone,
  ).map((recording) => recording.id), ['today', 'title-date']);

  const holidayRecordings = ['Chanukah', 'Hanukah', 'Chanookah', 'Hanukkah', 'חֲנוּכָּה', 'Unrelated shiur']
    .map((title, index) => ({ title, id: String(index) }));
  const chanukah = (day) => getHolidayShelves(holidayRecordings, new Date(day + 'T16:00:00Z'), timeZone)
    .find((shelf) => shelf.name === 'Chanukah');
  assert.equal(chanukah('2026-11-18'), undefined);
  assert.deepEqual(chanukah('2026-11-19').recordings.map((recording) => recording.id), ['0', '1', '2', '3', '4']);
  assert.equal(chanukah('2026-12-12').recordings.length, 5);
  assert.equal(chanukah('2026-12-13'), undefined);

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
  assert.equal(hasParshaTitleMatch({ title: 'An unrelated shiur', parshaName: 'Noach' }, ['Noach']), false);

  const parshaRecordings = getRecordingsForThisWeekParsha([
    { id: 'title-match', title: 'Parshas Noach' },
    { id: 'structured-match', title: 'Some class', parshaName: 'Noach' },
    { id: 'duplicate', title: 'Noach', parsha: ['Noach'] },
    { id: 'wrong-week', title: 'Parshas Lech Lecha' },
  ], ['Noach']);
  assert.deepEqual(parshaRecordings.map((recording) => recording.id), ['title-match', 'duplicate']);
  assert.equal(new Set(parshaRecordings.map((recording) => recording.id)).size, parshaRecordings.length);
  assert.equal(getWeeklyParshaSourceCategoryId([{ id: 'shmuzin', name: 'Shmuzin' }], {}).toString(), 'shmuzin');
  assert.equal(getWeeklyParshaSourceCategoryId([{ id: 'other', name: 'Other' }], {}), null);
  assert.equal(getWeeklyParshaSourceCategoryId([{ id: 'configured', name: 'Other' }], { weeklyParshaCategoryId: 'configured' }), 'configured');
  console.log('featured calendar and weekly Parsha tests passed');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
