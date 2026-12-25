import { apiUrl } from './api';
import { applyId3v23Tag, buildMp3Filename, cleanFilenamePart, type Mp3TagMetadata } from './id3';
import { hasFullTranscript } from './generated-transcript-availability';
import { normalizeRecordingTitle } from './recording-title';

export type ZipEntry = {
  name: string;
  data: Uint8Array;
};

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeU16(arr: Uint8Array, offset: number, val: number) {
  arr[offset] = val & 0xff;
  arr[offset + 1] = (val >>> 8) & 0xff;
}

function writeU32(arr: Uint8Array, offset: number, val: number) {
  arr[offset] = val & 0xff;
  arr[offset + 1] = (val >>> 8) & 0xff;
  arr[offset + 2] = (val >>> 16) & 0xff;
  arr[offset + 3] = (val >>> 24) & 0xff;
}

/** Zero-dependency ZIP builder using STORE (ideal for pre-compressed MP3 & PDF files). */
export function buildZipBlob(entries: ZipEntry[]): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data;
    const crc = crc32(data);
    const size = data.length;

    const localHeader = new Uint8Array(30 + nameBytes.length);
    writeU32(localHeader, 0, 0x04034b50); // local file header signature
    writeU16(localHeader, 4, 20);         // version needed
    writeU16(localHeader, 6, 0x0800);     // UTF-8 filename flag
    writeU16(localHeader, 8, 0);          // compression: STORE
    writeU16(localHeader, 10, 0);
    writeU16(localHeader, 12, 0);
    writeU32(localHeader, 14, crc);
    writeU32(localHeader, 18, size);
    writeU32(localHeader, 22, size);
    writeU16(localHeader, 26, nameBytes.length);
    writeU16(localHeader, 28, 0);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    writeU32(centralHeader, 0, 0x02014b50); // central dir signature
    writeU16(centralHeader, 4, 20);
    writeU16(centralHeader, 6, 20);
    writeU16(centralHeader, 8, 0x0800);     // UTF-8 filename flag
    writeU16(centralHeader, 10, 0);
    writeU16(centralHeader, 12, 0);
    writeU16(centralHeader, 14, 0);
    writeU32(centralHeader, 16, crc);
    writeU32(centralHeader, 20, size);
    writeU32(centralHeader, 24, size);
    writeU16(centralHeader, 28, nameBytes.length);
    writeU16(centralHeader, 30, 0);
    writeU16(centralHeader, 32, 0);
    writeU16(centralHeader, 34, 0);
    writeU16(centralHeader, 36, 0);
    writeU32(centralHeader, 38, 0);
    writeU32(centralHeader, 42, offset);
    centralHeader.set(nameBytes, 46);
    centralParts.push(centralHeader);

    offset += localHeader.length + size;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  writeU32(eocd, 0, 0x06054b50);
  writeU16(eocd, 4, 0);
  writeU16(eocd, 6, 0);
  writeU16(eocd, 8, entries.length);
  writeU16(eocd, 10, entries.length);
  writeU32(eocd, 12, centralSize);
  writeU32(eocd, 16, offset);
  writeU16(eocd, 20, 0);

  return new Blob([...localParts, ...centralParts, eocd] as BlobPart[], { type: 'application/zip' });
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

export async function downloadMp3SeriesAsZip(
  items: Mp3TagMetadata[],
  bundleLabel: string,
  onProgress?: (done: number, total: number) => void,
): Promise<{ added: number; skipped: number }> {
  const entries: ZipEntry[] = [];
  const seenNames = new Set<string>();
  let skipped = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    onProgress?.(i, items.length);
    try {
      const id = item.id.replace(/^\/api\/recordings\//, '');
      const res = await fetch(apiUrl('/api/recordings/' + encodeURIComponent(id)));
      if (!res.ok) throw new Error('Audio unavailable');
      const raw = new Uint8Array(await res.arrayBuffer());
      const tagged = applyId3v23Tag(raw, { ...item, series: item.series || bundleLabel }, i + 1);
      let name = buildMp3Filename({ ...item, series: item.series || bundleLabel }, i + 1);
      if (seenNames.has(name)) name = name.replace(/\.mp3$/i, ` (${i + 1}).mp3`);
      seenNames.add(name);
      entries.push({ name, data: tagged });
    } catch {
      skipped += 1;
    }
  }

  onProgress?.(items.length, items.length);
  if (!entries.length) throw new Error('No MP3 files could be downloaded.');
  const zipBlob = buildZipBlob(entries);
  const zipName = `${cleanFilenamePart(bundleLabel, 60) || 'Shivti'} - MP3s.zip`;
  triggerBlobDownload(zipBlob, zipName);
  return { added: entries.length, skipped };
}

export async function downloadPrintablesAsZip(
  items: Mp3TagMetadata[],
  bundleLabel: string,
  onProgress?: (done: number, total: number) => void,
): Promise<{ added: number; skipped: number }> {
  const printableItems = items.filter((item) => hasFullTranscript(item.id));
  const entries: ZipEntry[] = [];
  const encoder = new TextEncoder();
  let skipped = 0;

  for (let i = 0; i < printableItems.length; i++) {
    const item = printableItems[i];
    onProgress?.(i, printableItems.length);
    const stem = [
      String(i + 1).padStart(2, '0'),
      cleanFilenamePart(item.rabbi, 32),
      cleanFilenamePart(normalizeRecordingTitle(item.title) || 'Shiur', 64),
    ].filter(Boolean).join(' - ');

    let addedThis = false;
    try {
      const pdfCandidates = [
        `/shivti-transcripts/${encodeURIComponent(item.id)}-written-en.pdf`,
        `/shivti-transcripts/${encodeURIComponent(item.id)}-written-draft-en.pdf`,
      ];
      for (const pdfUrl of pdfCandidates) {
        const pdfRes = await fetch(pdfUrl);
        if (pdfRes.ok && (pdfRes.headers.get('content-type') || '').includes('pdf')) {
          entries.push({ name: `${stem}.pdf`, data: new Uint8Array(await pdfRes.arrayBuffer()) });
          addedThis = true;
          break;
        }
      }
      if (!addedThis) {
        const jsonRes = await fetch(`/shivti-transcripts/${encodeURIComponent(item.id)}.json?v=2`);
        if (jsonRes.ok) {
          const parsed = await jsonRes.json() as { paragraphs?: string[] };
          const header = [
            normalizeRecordingTitle(item.title) || item.id,
            item.rabbi || 'Shivti',
            item.hotlineId ? `Hotline ID: ${item.hotlineId}#` : '',
            '----------------------------------------',
            '',
          ].filter((l) => l !== '').join('\n');
          const body = Array.isArray(parsed.paragraphs) ? parsed.paragraphs.join('\n\n') : '';
          if (body) {
            entries.push({ name: `${stem}.txt`, data: encoder.encode(`${header}\n${body}`) });
            addedThis = true;
          }
        }
      }
    } catch {
      // fall through
    }
    if (!addedThis) skipped += 1;
  }

  onProgress?.(printableItems.length, printableItems.length);
  if (!entries.length) throw new Error('No printable files were found for these shiurim.');
  const zipBlob = buildZipBlob(entries);
  const zipName = `${cleanFilenamePart(bundleLabel, 60) || 'Shivti'} - Printables.zip`;
  triggerBlobDownload(zipBlob, zipName);
  return { added: entries.length, skipped };
}
