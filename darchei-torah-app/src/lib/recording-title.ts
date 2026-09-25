const AUDIO_DISPLAY_SUFFIX = /\.(?:3g2|3gp|3gpp|aac|ac3|aif|aiff|alac|amr|ape|caf|flac|m4a|m4b|mid|midi|mka|mp3|mp4|oga|ogg|ogx|opus|wav|wma|weba|webm)(?:\.ogx)?$/i;

export function normalizeRecordingTitle(value: string | null | undefined): string {
  const title = String(value ?? '').trim();
  if (!title) return '';
  const cleaned = title.replace(AUDIO_DISPLAY_SUFFIX, '');
  return cleaned.trim() || title;
}
