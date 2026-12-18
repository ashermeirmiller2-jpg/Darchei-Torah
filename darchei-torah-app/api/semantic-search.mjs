import fs from 'node:fs';
import path from 'node:path';

const MODEL = 'gemini-embedding-001';
const DIMENSIONS = 512;
const RRF_K = 60;
const TOP_K = 10;

// Module-scope cache so warm Vercel invocations never re-read disk.
let cachedChunks = null;
let cachedVectors = null;
let cachedTokenSets = null;

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'"]+/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

function loadIndex() {
  if (cachedChunks && cachedVectors && cachedTokenSets) {
    return { chunks: cachedChunks, vectors: cachedVectors, tokenSets: cachedTokenSets };
  }
  const cwd = process.cwd();
  const candidates = [
    path.join(cwd, 'data'),
    path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'data'),
  ];
  const dataDir = candidates.find((dir) =>
    fs.existsSync(path.join(dir, 'search-chunks.json')) &&
    fs.existsSync(path.join(dir, 'search-vectors.bin'))
  );
  if (!dataDir) {
    throw new Error('Search index files (data/search-chunks.json, data/search-vectors.bin) not found.');
  }

  const chunks = JSON.parse(fs.readFileSync(path.join(dataDir, 'search-chunks.json'), 'utf8'));
  const rawBuf = fs.readFileSync(path.join(dataDir, 'search-vectors.bin'));
  const copy = rawBuf.buffer.slice(rawBuf.byteOffset, rawBuf.byteOffset + rawBuf.byteLength);
  const vectors = new Float32Array(copy);

  if (vectors.length !== chunks.length * DIMENSIONS) {
    throw new Error(`Vector size mismatch: got ${vectors.length}, expected ${chunks.length * DIMENSIONS}`);
  }

  const tokenSets = chunks.map((chunk) =>
    new Set(tokenize(`${chunk.rabbi} ${chunk.title} ${chunk.category} ${chunk.text}`))
  );

  cachedChunks = chunks;
  cachedVectors = vectors;
  cachedTokenSets = tokenSets;
  return { chunks, vectors, tokenSets };
}

function l2Normalize(values) {
  const out = new Float32Array(DIMENSIONS);
  let sumSq = 0;
  const len = Math.min(values.length, DIMENSIONS);
  for (let i = 0; i < len; i++) {
    const v = Number(values[i]) || 0;
    out[i] = v;
    sumSq += v * v;
  }
  const norm = Math.sqrt(sumSq);
  if (norm > 0) {
    for (let i = 0; i < len; i++) out[i] /= norm;
  }
  return out;
}

async function embedQuery(query, apiKey) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:embedContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: `models/${MODEL}`,
      content: { parts: [{ text: query }] },
      taskType: 'RETRIEVAL_QUERY',
      outputDimensionality: DIMENSIONS,
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Embedding API error (${res.status}): ${err.slice(0, 200)}`);
  }
  const data = await res.json();
  const values = data?.embedding?.values;
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error('Embedding API returned empty values');
  }
  return l2Normalize(values);
}

function makeSnippet(text, queryTokens, maxChars = 280) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const lower = clean.toLowerCase();
  let bestPos = -1;
  for (const tok of queryTokens) {
    const idx = lower.indexOf(tok);
    if (idx !== -1 && (bestPos === -1 || idx < bestPos)) bestPos = idx;
  }
  if (bestPos === -1) return clean.slice(0, maxChars).trimEnd() + '…';
  const start = Math.max(0, bestPos - 80);
  const end = Math.min(clean.length, start + maxChars);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return prefix + clean.slice(start, end).trim() + suffix;
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=3600');

  if (req.method !== 'GET' && req.method !== 'OPTIONS') {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const reqUrl = new URL(req.url || '/', 'http://localhost');
  const q = (reqUrl.searchParams.get('q') || '').trim().slice(0, 300);
  const rabbiFilter = (reqUrl.searchParams.get('rabbi') || '').trim().toLowerCase();
  const categoryFilter = (reqUrl.searchParams.get('category') || '').trim().toLowerCase();

  if (!q) {
    res.statusCode = 200;
    res.end(JSON.stringify({ results: [], query: '', totalChunks: 0 }));
    return;
  }

  let index;
  try {
    index = loadIndex();
  } catch (err) {
    res.statusCode = 503;
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Search index unavailable' }));
    return;
  }

  const { chunks, vectors, tokenSets } = index;
  const candidateIndices = [];
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (rabbiFilter && !c.rabbi.toLowerCase().includes(rabbiFilter)) continue;
    if (categoryFilter && !c.category.toLowerCase().includes(categoryFilter)) continue;
    candidateIndices.push(i);
  }

  if (!candidateIndices.length) {
    res.statusCode = 200;
    res.end(JSON.stringify({ results: [], query: q, totalChunks: chunks.length }));
    return;
  }

  const queryTokens = [...new Set(tokenize(q))];
  const apiKey = process.env.GEMINI_API_KEY;
  let queryVec = null;
  let usedVectors = false;

  if (apiKey) {
    try {
      queryVec = await embedQuery(q, apiKey);
      usedVectors = true;
    } catch (err) {
      console.warn('Semantic embed failed, falling back to keyword-only:', err instanceof Error ? err.message : err);
    }
  }

  // Vector scoring (dot product on normalized 512-dim vectors)
  const vecScores = new Map();
  let vecRanked = [];
  if (queryVec) {
    const scored = new Array(candidateIndices.length);
    for (let k = 0; k < candidateIndices.length; k++) {
      const idx = candidateIndices[k];
      const offset = idx * DIMENSIONS;
      let dot = 0;
      for (let d = 0; d < DIMENSIONS; d++) dot += vectors[offset + d] * queryVec[d];
      vecScores.set(idx, dot);
      scored[k] = { idx, score: dot };
    }
    scored.sort((a, b) => b.score - a.score);
    vecRanked = scored;
  }

  // Keyword scoring (case-insensitive token overlap)
  const kwScores = new Map();
  const kwScored = [];
  if (queryTokens.length > 0) {
    const qLower = q.toLowerCase();
    for (const idx of candidateIndices) {
      const tokens = tokenSets[idx];
      let overlap = 0;
      for (const tok of queryTokens) {
        if (tokens.has(tok)) overlap += 1;
      }
      // Small bonus for exact phrase substring match
      if (overlap > 0 && chunks[idx].text.toLowerCase().includes(qLower)) {
        overlap += 0.5;
      }
      if (overlap > 0) {
        kwScores.set(idx, overlap);
        kwScored.push({ idx, score: overlap });
      }
    }
    kwScored.sort((a, b) => b.score - a.score);
  }

  // Reciprocal Rank Fusion: 1/(60 + vecRank) + 1/(60 + kwRank)
  const rrfScores = new Map();
  for (let r = 0; r < vecRanked.length; r++) {
    const idx = vecRanked[r].idx;
    rrfScores.set(idx, (rrfScores.get(idx) || 0) + 1 / (RRF_K + r + 1));
  }
  for (let r = 0; r < kwScored.length; r++) {
    const idx = kwScored[r].idx;
    rrfScores.set(idx, (rrfScores.get(idx) || 0) + 1 / (RRF_K + r + 1));
  }

  const fused = [...rrfScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, TOP_K);

  const results = fused.map(([idx, rrfScore]) => {
    const c = chunks[idx];
    return {
      recordingId: c.recordingId,
      title: c.title,
      rabbi: c.rabbi,
      category: c.category,
      startSec: c.startSec,
      snippet: makeSnippet(c.text, queryTokens),
      score: Number(rrfScore.toFixed(6)),
      vecScore: vecScores.has(idx) ? Number(vecScores.get(idx).toFixed(4)) : null,
      kwScore: kwScores.get(idx) || 0,
    };
  });

  res.statusCode = 200;
  res.end(JSON.stringify({
    results,
    query: q,
    mode: usedVectors ? 'hybrid' : 'keyword',
    totalChunks: chunks.length,
  }));
}
