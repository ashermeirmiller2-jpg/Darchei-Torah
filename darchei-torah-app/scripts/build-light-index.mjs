import fs from 'node:fs';
import path from 'node:path';

const APP_DIR = process.cwd();
const TRANSCRIPTS_DIR = path.join(APP_DIR, 'public', 'shivti-transcripts');
const CATALOG_PATH = path.join(APP_DIR, 'public', 'shivti-catalog.json');
const OUT_PATH = path.join(APP_DIR, 'public', 'shivti-light.json');

// Heuristic markers for skippable tangents, repeated examples, housekeeping, or side stories.
const SIDE_EXAMPLE_START_RE =
  /^\s*(for example|for instance|let me tell you|i remember|one time|there was a guy|there was once|true story|funny story|by the way|speaking of|on a side note|before i forget|announcement|quick announcement|just to mention|real quick|i once heard|mashal|למשל|מעשה שהיה|דרך אגב)/i;

const FILLER_INLINE_RE = /\b(um+|uh+|er+|ah+|you know|i mean|like i said|sort of|kind of|basically|literally)\b[,\s]*/gi;

function loadCatalogMap() {
  const map = new Map();
  if (!fs.existsSync(CATALOG_PATH)) return map;
  const raw = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const recs = raw?.home?.recordings || raw?.recordings || [];
  for (const r of recs) {
    if (r?.id) map.set(r.id, r);
  }
  return map;
}

function mergeRanges(ranges, gapTolerance = 1.2) {
  if (!ranges.length) return [];
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const out = [sorted[0].slice()];
  for (let i = 1; i < sorted.length; i++) {
    const [s, e] = sorted[i];
    const last = out[out.length - 1];
    if (s <= last[1] + gapTolerance) {
      if (e > last[1]) last[1] = e;
    } else {
      out.push([s, e]);
    }
  }
  return out.map(([s, e]) => [Number(s.toFixed(1)), Number(e.toFixed(1))]);
}

function cleanLightText(p) {
  return String(p || '')
    .replace(FILLER_INLINE_RE, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const catalogMap = loadCatalogMap();
const files = fs.readdirSync(TRANSCRIPTS_DIR).filter((f) => f.endsWith('.json')).sort();
const items = [];

for (const fn of files) {
  const data = JSON.parse(fs.readFileSync(path.join(TRANSCRIPTS_DIR, fn), 'utf8'));
  const rid = data.recordingId || fn.replace(/\.json$/, '');
  if (data.status === 'excerpt') continue;
  const paras = Array.isArray(data.paragraphs) ? data.paragraphs : [];
  if (!paras.length) continue;

  const rec = catalogMap.get(rid) || {};
  const title = rec.title || data.title || rid;
  const rabbi = rec.rabbiName || 'Shivti';
  const category = rec.category || '';
  const words = Array.isArray(data.words) && data.words.length > 0 ? data.words : null;
  const originalSec = Math.round(
    Number(data.durationSeconds || rec.durationSeconds || (words ? words[words.length - 1].end : 0) || 0)
  );

  // Identify core paragraphs vs. skippable side examples / tangents
  const keptParaIdx = new Set();
  let cutExamples = 0;
  let originalWords = 0;
  let lightWords = 0;
  const previewParts = [];

  for (let i = 0; i < paras.length; i++) {
    const p = String(paras[i] || '').trim();
    const wc = p.split(/\s+/).filter(Boolean).length;
    originalWords += wc;

    const isTinyFiller = wc < 10 && i > 0 && i < paras.length - 1;
    const isSideExample =
      paras.length >= 6 && i > 0 && i < paras.length - 1 && SIDE_EXAMPLE_START_RE.test(p) && wc < 220;

    if (isTinyFiller || isSideExample) {
      cutExamples += 1;
      continue;
    }
    keptParaIdx.add(i);
    const cleaned = cleanLightText(p);
    lightWords += cleaned.split(/\s+/).filter(Boolean).length;
    if (previewParts.length < 2 && cleaned.length > 40) {
      previewParts.push(cleaned.slice(0, 180));
    }
  }

  // Fallback: never strip everything
  if (keptParaIdx.size === 0) {
    paras.forEach((_, i) => keptParaIdx.add(i));
    lightWords = originalWords;
    cutExamples = 0;
  }

  let keepSegments = [];
  let lightSec = 0;
  let deadAirSavedSec = 0;

  if (words) {
    // Group word timestamps into tight speech segments, dropping dead-air pauses > 1.8s
    const rawRanges = [];
    let segStart = null;
    let segEnd = null;
    for (const w of words) {
      if (!keptParaIdx.has(w.paragraphIndex)) continue;
      if (segStart === null) {
        segStart = w.start;
        segEnd = w.end;
      } else if (w.start - segEnd > 1.8) {
        rawRanges.push([segStart, segEnd]);
        deadAirSavedSec += Math.max(0, w.start - segEnd - 0.35);
        segStart = w.start;
        segEnd = w.end;
      } else {
        segEnd = w.end;
      }
    }
    if (segStart !== null && segEnd !== null) rawRanges.push([segStart, segEnd]);
    keepSegments = mergeRanges(rawRanges, 1.2);
    // Only keep segments array if reasonably compact (<= 220 ranges)
    if (keepSegments.length > 220) {
      keepSegments = mergeRanges(rawRanges, 4.0);
    }
    lightSec = Math.round(keepSegments.reduce((sum, [s, e]) => sum + Math.max(0, e - s), 0));
  } else {
    const ratio = originalWords > 0 ? lightWords / originalWords : 0.85;
    lightSec = Math.round((originalSec > 0 ? originalSec : originalWords / 2.35) * Math.min(0.95, ratio));
  }

  const baseSec = originalSec > 0 ? originalSec : Math.round(originalWords / 2.35);
  const effectiveLight = Math.max(30, Math.min(baseSec, lightSec || baseSec));
  const savedPct = baseSec > 0 ? Math.max(0, Math.round((1 - effectiveLight / baseSec) * 100)) : 0;

  items.push({
    id: rid,
    title,
    rabbi,
    category,
    originalSec: baseSec,
    lightSec: effectiveLight,
    savedPct,
    cutExamples,
    deadAirSavedSec: Math.round(deadAirSavedSec),
    hasAudioSkip: Boolean(words && keepSegments.length > 1),
    keepSegments: words ? keepSegments : undefined,
    preview: previewParts.join(' '),
  });
}

items.sort((a, b) => Number(b.hasAudioSkip) - Number(a.hasAudioSkip) || b.savedPct - a.savedPct || a.title.localeCompare(b.title));

const payload = {
  generatedAt: new Date().toISOString(),
  totalShiurim: items.length,
  audioAutoSkipCount: items.filter((i) => i.hasAudioSkip).length,
  items,
};

fs.writeFileSync(OUT_PATH, JSON.stringify(payload, null, 0));
console.log(`Wrote ${OUT_PATH}: ${items.length} shiurim (${payload.audioAutoSkipCount} with auto-skip audio segments)`);
