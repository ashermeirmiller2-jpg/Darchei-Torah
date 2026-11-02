const assert = require('node:assert/strict');
const { fetchTorahAnytimeRecordings, normalizeTorahAnytimeLecture } = require('./torahanytime');

const lecture = {
  id: 485615,
  title: 'Parashas Lech Lecha',
  desc: 'A shiur description',
  duration: 1506,
  date_recorded: '2026-10-23',
  date_created: '2026-10-23T15:07:05.000Z',
  speaker_title: 'Rabbi',
  speaker_name_first: 'Menachem',
  speaker_name_last: 'Feifer',
  audio_url: 'https://proxier.torahanytime.com/example.mp3',
  thumbnail_url: 'https://ta-lectures.example/thumb.jpg',
};

const normalized = normalizeTorahAnytimeLecture(lecture, '1210');
assert.equal(normalized.id, 'torahanytime-485615');
assert.equal(normalized.title, 'Parashas Lech Lecha');
assert.equal(normalized.durationSeconds, 1506);
assert.equal(normalized.rabbiName, 'Rabbi Pfeifer');
assert.equal(normalized.streamUrl, lecture.audio_url);
assert.equal(normalized.mimeType, 'audio/mpeg');
assert.equal(normalizeTorahAnytimeLecture({ id: 2, title: 'No audio' }, '1210'), null);

let requestedUrl;
fetchTorahAnytimeRecordings({
  speakerId: '1210',
  fetchImpl: async (url) => {
    requestedUrl = String(url);
    return { ok: true, json: async () => ({ resultsCount: 1, lecture: [lecture] }) };
  },
}).then((recordings) => {
  assert.match(requestedUrl, /\/speakers\/1210\/lectures\?/);
  assert.match(requestedUrl, /project_id=1/);
  assert.equal(recordings.length, 1);
  console.log('TorahAnytime normalization and API tests passed');
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
