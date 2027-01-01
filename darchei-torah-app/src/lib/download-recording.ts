import { apiUrl } from './api';
import { getInstantHome } from './instant-catalog';
import { applyId3v23Tag, buildMp3Filename, type Mp3TagMetadata } from './id3';
import { triggerBlobDownload } from './zip';

function fallbackDirectDownload(id: string) {
  const anchor = document.createElement('a');
  anchor.href = apiUrl('/api/recordings/' + encodeURIComponent(id) + '/download');
  anchor.download = '';
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
  }
}

function lookupCatalogMeta(id: string): Mp3TagMetadata | null {
  try {
    const home = getInstantHome<{ recordings?: Array<Record<string, any>> }>();
    const rec = home?.recordings?.find((r) => r?.id === id);
    if (!rec) return null;
    const series = rec.folderPath?.slice(1)?.map((f: any) => f?.name).filter(Boolean).join(' · ')
      || rec.category
      || 'Shivti Torah Library';
    return {
      id,
      title: rec.title || rec.name,
      rabbi: rec.rabbiName || 'Shivti',
      series,
      recordedAt: rec.recordedAt,
      recordingDate: rec.recordingDate,
      hotlineId: rec.hotlineId,
    };
  } catch {
    return null;
  }
}

/**
 * Download an MP3 with a clean filename and embedded ID3v2.3 tags (for kosher MP3 players).
 * Falls back to direct server download if buffering or CORS fails.
 */
export function triggerDownload(recordingId: string, providedMeta?: Partial<Mp3TagMetadata>) {
  if (typeof document === 'undefined') return;
  const id = recordingId.replace(/^\/api\/recordings\//, '');
  const catalogMeta = lookupCatalogMeta(id);
  const meta: Mp3TagMetadata | null = providedMeta
    ? { ...(catalogMeta || { id }), ...providedMeta, id }
    : catalogMeta;

  if (!meta) {
    fallbackDirectDownload(id);
    return;
  }

  void (async () => {
    try {
      const res = await fetch(apiUrl('/api/recordings/' + encodeURIComponent(id)));
      if (!res.ok) throw new Error('Stream fetch failed');
      const raw = new Uint8Array(await res.arrayBuffer());
      const tagged = applyId3v23Tag(raw, meta);
      const filename = buildMp3Filename(meta);
      triggerBlobDownload(new Blob([tagged as BlobPart], { type: 'audio/mpeg' }), filename);
    } catch {
      fallbackDirectDownload(id);
    }
  })();
}
