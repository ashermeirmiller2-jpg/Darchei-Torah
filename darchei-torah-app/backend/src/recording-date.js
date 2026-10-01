const defaultTimeZone = 'America/New_York';

function zonedParts(date, timeZone) {
  const values = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(values.filter((part) => part.type !== 'literal').map((part) => [part.type, Number(part.value)]));
}

function localDateTimeToInstant({ year, month, day, hour, minute }, timeZone) {
  let instant = Date.UTC(year, month - 1, day, hour, minute);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const actual = zonedParts(new Date(instant), timeZone);
    const target = Date.UTC(year, month - 1, day, hour, minute);
    const observed = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
    if (target === observed) return new Date(instant);
    instant += target - observed;
  }
  const result = new Date(instant);
  const verified = zonedParts(result, timeZone);
  return verified.year === year && verified.month === month && verified.day === day && verified.hour === hour && verified.minute === minute ? result : null;
}

function formatRecordingDate(date, timeZone) {
  const gregorian = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
  const time = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
  const hebrew = new Intl.DateTimeFormat('en-u-ca-hebrew', {
    timeZone,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date);
  return `${gregorian} • ${time} • ${hebrew}`;
}

function formatParenthesizedRecordingDate(month, day, year, timeZone = defaultTimeZone) {
  const normalizedYear = year < 100 ? 2000 + year : year;
  if (normalizedYear < 2000 || normalizedYear > 2099 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(normalizedYear, month - 1, day, 16));
  if (date.getUTCFullYear() !== normalizedYear || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  try {
    const gregorian = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
    const hebrew = new Intl.DateTimeFormat('en-u-ca-hebrew', {
      timeZone,
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
    return `${gregorian} — ${hebrew}`;
  } catch {
    return null;
  }
}

function parseFilenameRecordingDate(name, timeZone = defaultTimeZone) {
  const match = /(?:^|[^\d])(\d{8}|\d{6})[ _-]?(\d{4})(?!\d)/.exec(String(name || ''));
  if (!match) return null;
  const compactDate = match[1];
  const year = compactDate.length === 8 ? Number(compactDate.slice(0, 4)) : 2000 + Number(compactDate.slice(0, 2));
  const month = Number(compactDate.slice(-4, -2));
  const day = Number(compactDate.slice(-2));
  const hour = Number(match[2].slice(0, 2));
  const minute = Number(match[2].slice(2));
  if (year < 2000 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  try {
    const recordedAt = localDateTimeToInstant({ year, month, day, hour, minute }, timeZone);
    if (!recordedAt) return null;
    return { recordedAt: recordedAt.toISOString(), recordedDateLabel: formatRecordingDate(recordedAt, timeZone), recordedAtSource: 'filename' };
  } catch {
    return null;
  }
}

function recordingDateForFile(file, timeZone = defaultTimeZone) {
  const parsed = parseFilenameRecordingDate(file.name, timeZone);
  if (parsed) return parsed;
  const fallback = new Date(file.createdTime || file.modifiedTime || '');
  if (Number.isNaN(fallback.getTime())) return { recordedAt: null, recordedDateLabel: null, recordedAtSource: null };
  try {
    return { recordedAt: fallback.toISOString(), recordedDateLabel: formatRecordingDate(fallback, timeZone), recordedAtSource: 'drive' };
  } catch {
    return { recordedAt: fallback.toISOString(), recordedDateLabel: null, recordedAtSource: 'drive' };
  }
}

module.exports = { formatParenthesizedRecordingDate, parseFilenameRecordingDate, recordingDateForFile };
