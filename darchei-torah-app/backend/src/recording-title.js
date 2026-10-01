const audioDisplaySuffix = /\.(?:3g2|3gp|3gpp|aac|ac3|aif|aiff|alac|amr|ape|caf|flac|m4a|m4b|mid|midi|mka|mp3|mp4|oga|ogg|ogx|opus|wav|wma|weba|webm)(?:\.ogx)?$/i;
const { formatParenthesizedRecordingDate } = require('./recording-date');

function displayRecordingTitle(value, fallback = '', timeZone) {
  const title = String(value || '').trim();
  const withoutExtension = title.replace(audioDisplaySuffix, '').trim();
  const withoutTimestampPrefix = withoutExtension.replace(/^(?:\d{8}|\d{6})[ _-]?\d{4}(?:[ _-]+)?/, '');
  const normalized = (withoutTimestampPrefix || withoutExtension).replace(/[_]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!normalized || /^(?:\d{8}|\d{6})[ _-]?\d{4}$/.test(normalized)) return String(fallback || '').trim();
  const dateMatch = /(?:^|\s)\((\d{1,2})-(\d{1,2})-(\d{2}|\d{4})\)$/.exec(normalized);
  if (!dateMatch) return normalized;
  const dateLabel = formatParenthesizedRecordingDate(Number(dateMatch[1]), Number(dateMatch[2]), Number(dateMatch[3]), timeZone);
  if (!dateLabel) return normalized;
  const text = normalized.slice(0, dateMatch.index).trim();
  return text ? `${text} — ${dateLabel}` : dateLabel;
}

module.exports = { displayRecordingTitle };
