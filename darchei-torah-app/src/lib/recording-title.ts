const AUDIO_DISPLAY_SUFFIX = /\.(?:aac|flac|m4a|mp3|mp4|oga|ogg|opus|wav|webm|3gp|3gpp)(?:\.ogx)?$/i;

export function normalizeRecordingTitle(value: string | null | undefined): string {
  const title = String(value ?? '').trim();
  if (!title) return '';
  const cleaned = title.replace(AUDIO_DISPLAY_SUFFIX, '');
  return cleaned.trim() || title;
}
