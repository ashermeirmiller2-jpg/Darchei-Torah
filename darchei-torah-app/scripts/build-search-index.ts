import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const TRANSCRIPTS_DIR = path.join(ROOT, 'public', 'shivti-transcripts');
const CATALOG_PATH = path.join(ROOT, 'public', 'shivti-catalog.json');
const DATA_DIR = path.join(ROOT, 'data');
const CHUNKS_OUT = path.join(DATA_DIR, 'search-chunks.json');
const VECTORS_OUT = path.join(DATA_DIR, 'search-vectors.bin');

const MODEL = 'gemini-embedding-001';
const DIMENSIONS = 512;
const CHUNK_WORDS = 400;
const CHUNK_OVERLAP = 50;
const STRIDE = CHUNK_WORDS - CHUNK_OVERLAP;
// Free-tier Gemini embedding quota is 100 embed requests/minute (each item in batchEmbedContents counts as 1).
const BATCH_SIZE = 50;
const BATCH_DELAY_MS = 31000;
const CHECKPOINT_META = path.join(DATA_DIR, '.search-index-progress.json');
const CHECKPOINT_VEC = path.join(DATA_DIR, '.search-vectors-partial.bin');

export type SearchChunk = {
  recordingId: string;
  title: string;
  rabbi: string;
  category: string;
  startSec: number;
  text: string;
};

type CatalogRecording = {
  id: string;
  title?: string;
  name?: string;
  rabbiName?: string | null;
  category?: string | null;
  categoryPath?: Array<{ name?: string }>;
};

type TranscriptWord = {
  word: string;
  start: number;
  end?: number;
  paragraphIndex?: number;
};

type TranscriptFile = {
  recordingId?: string;
  status?: string;
  paragraphs?: string[];
  words?: TranscriptWord[];
  timeUnit?: string;
};

function loadEnvLocal() {
  const envPath = path.join(ROOT, '.env.local');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

function l2Normalize(vec: number[]): Float32Array {
  const out = new Float32Array(DIMENSIONS);
  let sumSq = 0;
  const len = Math.min(vec.length, DIMENSIONS);
  for (let i = 0; i < len; i++) {
    const v = Number(vec[i]) || 0;
    out[i] = v;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm > 0) {
    for (let i = 0; i < len; i++) out[i] /= norm;
  }
  return out;
}

function loadCatalogMap(): Map<string, { title: string; rabbi: string; category: string }> {
  const map = new Map<string, { title: string; rabbi: string; category: string }>();
  if (!fs.existsSync(CATALOG_PATH)) return map;
  const raw = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const recordings: CatalogRecording[] = raw?.home?.recordings || raw?.recordings || [];
  for (const rec of recordings) {
    if (!rec?.id) continue;
    const cat = rec.category || rec.categoryPath?.[0]?.name || 'Torah';
    map.set(rec.id, {
      title: (rec.title || rec.name || rec.id).trim(),
      rabbi: (rec.rabbiName || 'Shivti').trim(),
      category: String(cat || 'Torah').trim(),
    });
  }
  return map;
}

function buildChunks(catalog: Map<string, { title: string; rabbi: string; category: string }>): SearchChunk[] {
  const files = fs.readdirSync(TRANSCRIPTS_DIR)
    .filter((f) => f.endsWith('.json') && f !== 'index.json')
    .sort();

  const chunks: SearchChunk[] = [];
  for (const file of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(TRANSCRIPTS_DIR, file), 'utf8')) as TranscriptFile;
    if (raw.status === 'excerpt') continue;
    const recordingId = raw.recordingId || file.replace(/\.json$/i, '');
    const meta = catalog.get(recordingId) || { title: recordingId, rabbi: 'Shivti', category: 'Torah' };

    const wordItems: Array<{ text: string; startSec: number }> = [];
    if (Array.isArray(raw.words) && raw.words.length > 0) {
      const scale = raw.timeUnit === 'ms' || raw.timeUnit === 'milliseconds' ? 0.001 : 1;
      for (const w of raw.words) {
        if (!w || typeof w.word !== 'string') continue;
        const clean = w.word.trim();
        if (!clean) continue;
        const start = typeof w.start === 'number' && Number.isFinite(w.start) && w.start >= 0 ? w.start * scale : 0;
        wordItems.push({ text: clean, startSec: Math.round(start) });
      }
    } else if (Array.isArray(raw.paragraphs) && raw.paragraphs.length > 0) {
      for (const para of raw.paragraphs) {
        if (typeof para !== 'string') continue;
        for (const token of para.trim().split(/\s+/)) {
          if (token) wordItems.push({ text: token, startSec: 0 });
        }
      }
    }

    if (!wordItems.length) continue;

    for (let i = 0; i < wordItems.length; i += STRIDE) {
      const slice = wordItems.slice(i, i + CHUNK_WORDS);
      if (slice.length < 25 && i > 0) break;
      const text = slice.map((w) => w.text).join(' ');
      chunks.push({
        recordingId,
        title: meta.title,
        rabbi: meta.rabbi,
        category: meta.category,
        startSec: slice[0].startSec,
        text,
      });
      if (i + CHUNK_WORDS >= wordItems.length) break;
    }
  }
  return chunks;
}

async function embedBatch(apiKey: string, inputs: string[]): Promise<number[][]> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:batchEmbedContents?key=${encodeURIComponent(apiKey)}`;
  const body = {
    requests: inputs.map((text) => ({
      model: `models/${MODEL}`,
      content: { parts: [{ text }] },
      taskType: 'RETRIEVAL_DOCUMENT',
      outputDimensionality: DIMENSIONS,
    })),
  };

  for (let attempt = 1; attempt <= 8; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const json = await res.json() as { embeddings?: Array<{ values?: number[] }> };
      const embeddings = json.embeddings;
      if (!Array.isArray(embeddings) || embeddings.length !== inputs.length) {
        throw new Error(`Unexpected embedding count: got ${embeddings?.length}, expected ${inputs.length}`);
      }
      return embeddings.map((e) => e.values || []);
    }
    const errText = await res.text();
    if ((res.status === 429 || res.status >= 500) && attempt < 8) {
      const delayMatch = errText.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
      const suggestedMs = delayMatch ? Math.ceil(Number(delayMatch[1]) * 1000) + 1000 : 0;
      const delay = Math.max(suggestedMs, Math.min(65000, 5000 * attempt));
      console.warn(`Batch HTTP ${res.status} (${errText.slice(0, 180).replace(/\s+/g, ' ')}), retrying in ${Math.round(delay / 1000)}s (attempt ${attempt}/8)...`);
      await new Promise((r) => setTimeout(r, delay));
      continue;
    }
    throw new Error(`Gemini batchEmbedContents failed (${res.status}): ${errText.slice(0, 400)}`);
  }
  throw new Error('Exhausted retries calling Gemini batchEmbedContents');
}

async function main() {
  loadEnvLocal();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Missing GEMINI_API_KEY in environment or .env.local');
  }

  const catalog = loadCatalogMap();
  const chunks = buildChunks(catalog);
  console.log(`Built ${chunks.length} chunks from ${TRANSCRIPTS_DIR}`);

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const totalFloats = chunks.length * DIMENSIONS;
  let vectors = new Float32Array(totalFloats);
  let completed = 0;

  if (fs.existsSync(CHECKPOINT_META) && fs.existsSync(CHECKPOINT_VEC)) {
    try {
      const meta = JSON.parse(fs.readFileSync(CHECKPOINT_META, 'utf8'));
      const raw = fs.readFileSync(CHECKPOINT_VEC);
      if (meta.totalChunks === chunks.length && meta.dimensions === DIMENSIONS && raw.byteLength === totalFloats * 4) {
        vectors = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
        completed = Math.min(chunks.length, Math.max(0, Number(meta.completed) || 0));
        console.log(`Resuming from checkpoint: ${completed}/${chunks.length} chunks already embedded`);
      }
    } catch {
      // Ignore corrupt checkpoint and start fresh
    }
  }

  const remaining = chunks.length - completed;
  const totalBatches = Math.ceil(remaining / BATCH_SIZE);

  for (let b = 0; b < totalBatches; b++) {
    const start = completed + b * BATCH_SIZE;
    const end = Math.min(chunks.length, start + BATCH_SIZE);
    const batchChunks = chunks.slice(start, end);
    const inputs = batchChunks.map((c) => `${c.rabbi} | ${c.title} | ${c.category}: ${c.text}`);

    const rawEmbeddings = await embedBatch(apiKey, inputs);
    for (let i = 0; i < rawEmbeddings.length; i++) {
      const normalized = l2Normalize(rawEmbeddings[i]);
      vectors.set(normalized, (start + i) * DIMENSIONS);
    }
    fs.writeFileSync(CHECKPOINT_VEC, Buffer.from(vectors.buffer));
    fs.writeFileSync(CHECKPOINT_META, JSON.stringify({ totalChunks: chunks.length, dimensions: DIMENSIONS, completed: end }));
    console.log(`Embedded batch ${b + 1}/${totalBatches} (${end}/${chunks.length} chunks)`);

    if (b + 1 < totalBatches) {
      await new Promise((r) => setTimeout(r, BATCH_DELAY_MS));
    }
  }

  fs.writeFileSync(CHUNKS_OUT, JSON.stringify(chunks));
  fs.writeFileSync(VECTORS_OUT, Buffer.from(vectors.buffer));
  if (fs.existsSync(CHECKPOINT_META)) fs.unlinkSync(CHECKPOINT_META);
  if (fs.existsSync(CHECKPOINT_VEC)) fs.unlinkSync(CHECKPOINT_VEC);

  const chunksMB = (fs.statSync(CHUNKS_OUT).size / (1024 * 1024)).toFixed(2);
  const vectorsMB = (fs.statSync(VECTORS_OUT).size / (1024 * 1024)).toFixed(2);
  console.log(`Wrote ${CHUNKS_OUT} (${chunksMB} MB) and ${VECTORS_OUT} (${vectorsMB} MB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
