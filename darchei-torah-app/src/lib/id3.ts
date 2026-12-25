import { normalizeRecordingTitle } from './recording-title';
import { safeRecordingTimestamp } from './public-recordings';

export type Mp3TagMetadata = {
  id: string;
  title?: string | null;
  rabbi?: string | null;
  series?: string | null;
  recordedAt?: string | null;
  recordingDate?: string | null;
  hotlineId?: string | null;
};

/** Remove filesystem-unsafe chars and keep filenames clean for kosher MP3 players. */
export function cleanFilenamePart(value?: string | null, maxLen = 70): string {
  const cleaned = String(value || '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*#]+/gu, ' ')
    .replace(/[\u202a-\u202e\u2066-\u2069]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^[.\s-]+|[.\s-]+$/gu, '');
  if (!cleaned) return '';
  return Array.from(cleaned).slice(0, maxLen).join('').trim().replace(/[.\s-]+$/gu, '');
}

export function buildMp3Filename(meta: Mp3TagMetadata, trackNumber?: number): string {
  const title = cleanFilenamePart(normalizeRecordingTitle(meta.title) || 'Shiur', 72);
  const rabbi = cleanFilenamePart(meta.rabbi, 36);
  const ts = safeRecordingTimestamp(meta.recordingDate || meta.recordedAt);
  const dateStr = ts > 0 ? new Date(ts).toISOString().slice(0, 10) : '';
  const prefix = typeof trackNumber === 'number' && trackNumber > 0 ? `${String(trackNumber).padStart(2, '0')} - ` : '';
  const parts = [rabbi, title].filter(Boolean).join(' - ') || 'Shivti Shiur';
  return `${prefix}${parts}${dateStr ? ` (${dateStr})` : ''}.mp3`;
}

function syncsafeEncode(size: number): Uint8Array {
  return new Uint8Array([
    (size >> 21) & 0x7f,
    (size >> 14) & 0x7f,
    (size >> 7) & 0x7f,
    size & 0x7f,
  ]);
}

function encodeUtf16LeWithBom(text: string): Uint8Array {
  const buf = new Uint8Array(2 + text.length * 2);
  buf[0] = 0xff;
  buf[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    buf[2 + i * 2] = code & 0xff;
    buf[2 + i * 2 + 1] = (code >> 8) & 0xff;
  }
  return buf;
}

function makeTextFrame(frameId: string, value: string): Uint8Array {
  const textBytes = encodeUtf16LeWithBom(value);
  const payload = new Uint8Array(1 + textBytes.length);
  payload[0] = 0x01; // UTF-16 with BOM (ID3v2.3 universal compatibility)
  payload.set(textBytes, 1);

  const frame = new Uint8Array(10 + payload.length);
  for (let i = 0; i < 4; i++) frame[i] = frameId.charCodeAt(i);
  const len = payload.length;
  frame[4] = (len >>> 24) & 0xff;
  frame[5] = (len >>> 16) & 0xff;
  frame[6] = (len >>> 8) & 0xff;
  frame[7] = len & 0xff;
  // flags = 0, 0
  frame.set(payload, 10);
  return frame;
}

function makeCommentFrame(comment: string): Uint8Array {
  const desc = encodeUtf16LeWithBom('');
  const text = encodeUtf16LeWithBom(comment);
  // encoding(1) + language(3 'eng') + desc + null term(2) + text
  const payload = new Uint8Array(1 + 3 + desc.length + 2 + text.length);
  payload[0] = 0x01;
  payload[1] = 0x65; // e
  payload[2] = 0x6e; // n
  payload[3] = 0x67; // g
  payload.set(desc, 4);
  // 2 zero bytes already initialized
  payload.set(text, 4 + desc.length + 2);

  const frame = new Uint8Array(10 + payload.length);
  frame[0] = 0x43; // C
  frame[1] = 0x4f; // O
  frame[2] = 0x4d; // M
  frame[3] = 0x4d; // M
  const len = payload.length;
  frame[4] = (len >>> 24) & 0xff;
  frame[5] = (len >>> 16) & 0xff;
  frame[6] = (len >>> 8) & 0xff;
  frame[7] = len & 0xff;
  frame.set(payload, 10);
  return frame;
}

function stripExistingId3v2(audioBytes: Uint8Array): Uint8Array {
  if (
    audioBytes.length >= 10 &&
    audioBytes[0] === 0x49 && // I
    audioBytes[1] === 0x44 && // D
    audioBytes[2] === 0x33    // 3
  ) {
    const tagSize =
      ((audioBytes[6] & 0x7f) << 21) |
      ((audioBytes[7] & 0x7f) << 14) |
      ((audioBytes[8] & 0x7f) << 7) |
      (audioBytes[9] & 0x7f);
    const hasFooter = (audioBytes[5] & 0x10) !== 0;
    const total = 10 + tagSize + (hasFooter ? 10 : 0);
    if (total < audioBytes.length) return audioBytes.subarray(total);
  }
  return audioBytes;
}

export function applyId3v23Tag(audioBytes: Uint8Array, meta: Mp3TagMetadata, trackNumber?: number): Uint8Array {
  const frames: Uint8Array[] = [];
  const title = normalizeRecordingTitle(meta.title) || 'Shiur';
  frames.push(makeTextFrame('TIT2', title));
  if (meta.rabbi?.trim()) frames.push(makeTextFrame('TPE1', meta.rabbi.trim()));
  if (meta.series?.trim()) frames.push(makeTextFrame('TALB', meta.series.trim()));
  else frames.push(makeTextFrame('TALB', 'Shivti Torah Library'));
  frames.push(makeTextFrame('TCON', 'Torah'));
  if (typeof trackNumber === 'number' && trackNumber > 0) {
    frames.push(makeTextFrame('TRCK', String(trackNumber)));
  }
  const ts = safeRecordingTimestamp(meta.recordingDate || meta.recordedAt);
  if (ts > 0) {
    frames.push(makeTextFrame('TYER', String(new Date(ts).getUTCFullYear())));
  }
  const note = [
    meta.hotlineId ? `Hotline ID: ${meta.hotlineId}#` : '',
    'Shivti · Torah Listening',
  ].filter(Boolean).join(' · ');
  frames.push(makeCommentFrame(note));

  const framesLen = frames.reduce((sum, f) => sum + f.length, 0);
  const tag = new Uint8Array(10 + framesLen);
  tag[0] = 0x49; // I
  tag[1] = 0x44; // D
  tag[2] = 0x33; // 3
  tag[3] = 0x03; // v2.3
  tag[4] = 0x00;
  tag[5] = 0x00;
  tag.set(syncsafeEncode(framesLen), 6);

  let offset = 10;
  for (const frame of frames) {
    tag.set(frame, offset);
    offset += frame.length;
  }

  const stripped = stripExistingId3v2(audioBytes);
  const out = new Uint8Array(tag.length + stripped.length);
  out.set(tag, 0);
  out.set(stripped, tag.length);
  return out;
}
