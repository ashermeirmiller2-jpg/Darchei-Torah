const assert = require('node:assert/strict');
const { parseFilenameRecordingDate, recordingDateForFile } = require('./recording-date');
const { displayRecordingTitle } = require('./recording-title');

const zone = 'America/New_York';
for (const filename of ['260814_1224.mp3', '20260814_1224.mp3', '20260814 1224.mp3', '20260814-1224.mp3']) {
  const parsed = parseFilenameRecordingDate(filename, zone);
  assert.equal(parsed?.recordedAt, '2026-08-14T16:24:00.000Z');
  assert.match(parsed?.recordedDateLabel || '', /^Friday, August 14, 2026 • 12:24 PM • /);
  assert.equal(parsed?.recordedAtSource, 'filename');
}
for (const filename of ['notes.mp3', '20261314_1224.mp3', '20260814_2460.mp3', '2026081412245.mp3']) {
  assert.equal(parseFilenameRecordingDate(filename, zone), null);
}
const fallback = recordingDateForFile({ name: 'notes.mp3', createdTime: '2026-08-14T16:24:00.000Z' }, zone);
assert.equal(fallback.recordedAtSource, 'drive');
assert.equal(fallback.recordedAt, '2026-08-14T16:24:00.000Z');
assert.equal(displayRecordingTitle('260814_1224_Maseches_Kiddushin_2.mp3'), 'Maseches Kiddushin 2');
assert.equal(displayRecordingTitle('Kiddushin_2.mp3'), 'Kiddushin 2');
assert.equal(displayRecordingTitle('260814_1224.mp3', 'Friday, August 14, 2026 • 12:24 PM'), 'Friday, August 14, 2026 • 12:24 PM');
console.log('recording date parser tests passed');
