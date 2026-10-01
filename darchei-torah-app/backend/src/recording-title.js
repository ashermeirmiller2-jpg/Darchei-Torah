const audioDisplaySuffix = /\.(?:3g2|3gp|3gpp|aac|ac3|aif|aiff|alac|amr|ape|caf|flac|m4a|m4b|mid|midi|mka|mp3|mp4|oga|ogg|ogx|opus|wav|wma|weba|webm)(?:\.ogx)?$/i;

function displayRecordingTitle(value) {
  const title = String(value || '').trim();
  const withoutExtension = title.replace(audioDisplaySuffix, '').trim();
  const withoutTimestampPrefix = withoutExtension.replace(/^(?:\d{8}|\d{6})[ _-]?\d{4}(?:[ _-]+)?/, '');
  return (withoutTimestampPrefix || withoutExtension).replace(/[_]+/g, ' ').replace(/\s{2,}/g, ' ').trim() || title;
}

module.exports = { displayRecordingTitle };
