const assert = require('node:assert/strict');
const { isOlamHaKavod, kestenbaumProfile } = require('./kestenbaum');
const { normalizeTorahAnytimeLecture, fetchTorahAnytimeRecordings } = require('./torahanytime');
const { applyRabbiArtwork, rabbiArtworkUrl } = require('./rabbi-artwork');
async function run() {
  for (const title of ['Olam Ha’Kavod #20: Knowing Your Greatness Is Humility', "New Series! Olam Ha'Kavod #1", 'Olam HaKavod #2', 'Olam Ha Kavod #3', 'Olam Ha&rsquo;Kavod #4']) assert.equal(isOlamHaKavod(title), true, title);
  for (const title of ['Nefesh Ha’Chaim #9', 'Eirchin 3', 'Olam Habah', 'Olam HaKavodim']) assert.equal(isOlamHaKavod(title), false, title);
  const lecture = { id: 490572, speaker: 657, title: 'Olam Ha’Kavod #20: Knowing Your Greatness Is Humility', audio_url: 'https://audio.example/20.mp3', date_recorded: '2026-11-10' };
  const recording = normalizeTorahAnytimeLecture(lecture, '657', 5787);
  assert.equal(recording.rabbiId, kestenbaumProfile.id);
  assert.equal(recording.seriesNumber, 20);
  assert.equal(recording.folderPath[1].name, 'Olam Ha’Kavod');
  assert.equal(normalizeTorahAnytimeLecture({ ...lecture, title: 'Eirchin 3' }, '657'), null);
  for (const field of ['private', 'has_password', 'is_torahanytime_plus']) assert.equal(normalizeTorahAnytimeLecture({ ...lecture, [field]: true }, '657'), null);
  const first = { ...kestenbaumProfile, photoUrl: '/api/rabbis/torahanytime-rabbi-657/photo', updatedAt: '2026-11-22T20:00:00Z' };
  const second = { ...first, updatedAt: '2026-11-22T20:01:00Z' };
  const source = [recording, { ...recording, id: 'other', coverUrl: 'https://source.example/other.jpg' }];
  assert.ok(applyRabbiArtwork(source, [first]).every(r => r.coverUrl === rabbiArtworkUrl(first) && r.rabbiPhotoUrl === rabbiArtworkUrl(first)));
  assert.notEqual(rabbiArtworkUrl(first), rabbiArtworkUrl(second), 'Replacements invalidate image caches');
  assert.ok(applyRabbiArtwork(source, [{ ...first, photoUrl: null }]).every(r => r.coverUrl === null && r.rabbiPhotoUrl === null));
  assert.equal(source[0].coverUrl, kestenbaumProfile.photoUrl, 'Artwork resolution must not mutate cached source data');
  const seen = [];
  const records = await fetchTorahAnytimeRecordings({ speakerId: '657', fetchImpl: async (url) => {
    const offset=Number(url.searchParams.get('offset')); seen.push([offset, Number(url.searchParams.get('limit'))]);
    // A provider that caps requests at 100 must not lose the intervening pages.
    return { ok: true, json: async () => ({ resultsCount: 1001, lecture: Array.from({ length: Math.min(100,1001-offset) }, (_,i) => ({ ...lecture, id: offset+i+1, title: (offset+i===0||offset+i===1000)?`Olam HaKavod #${offset+i+1}`:'Eirchin 3' })) }) };
  } });
  assert.equal(seen[0][1], 1000);
  assert.equal(seen[1][1], 100);
  assert.deepEqual(records.map(r=>r.id), ['torahanytime-1','torahanytime-1001']);
  console.log('Olam HaKavod title variants, selective import, complete paging and shared cover replacement/removal passed');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
