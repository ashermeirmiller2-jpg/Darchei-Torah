import fs from 'node:fs';
import path from 'node:path';

const MODEL = 'text-embedding-3-small';
const NVIDIA_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
const DIMENSIONS = 512;
const RRF_K = 60;
const TOP_K = 10;
// Calibrated on live 512d index: noise queries <= 0.258, real/niche Torah queries >= 0.352.
const MIN_VEC_SCORE = 0.30;
const MIN_VEC_WITH_PHRASE = 0.22;
const RELATIVE_VEC_DROP = 0.14;

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'near', 'me', 'my', 'you', 'your', 'from', 'that', 'this',
  'are', 'was', 'were', 'been', 'have', 'has', 'had', 'about', 'into', 'after', 'before',
  'when', 'what', 'where', 'why', 'how', 'who', 'all', 'any', 'but', 'not', 'can', 'will',
  'just', 'more', 'some', 'very', 'also', 'like', 'over', 'than', 'then', 'them', 'they',
  'their', 'our', 'out', 'one', 'two', 'did', 'does', 'doing', 'off', 'down', 'back',
  'only', 'here', 'there', 'its', 'such', 'much', 'many', 'still', 'even', 'made', 'make',
  'get', 'got', 'going', 'way', 'time', 'day', 'life', 'good', 'best', 'his', 'her', 'him',
  'she', 'its', 'who', 'whom', 'whose', 'which', 'would', 'could', 'should', 'shall',
]);

// Module-scope cache so warm Vercel invocations never re-read disk.
let cachedChunks = null;
let cachedVectors = null;
let cachedTokenSets = null;

function tokenize(text, stripStopWords = true) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'"]+/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && (!stripStopWords || !STOP_WORDS.has(t)));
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
  const res = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: MODEL,
      input: query,
      dimensions: DIMENSIONS,
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Embedding API error (${res.status}): ${err.slice(0, 200)}`);
  }
  const data = await res.json();
  const values = data?.data?.[0]?.embedding;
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

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function summarizeHits(query, hits, apiKey) {
  const top = hits.slice(0, TOP_K);
  const context = top
    .map((h, i) => `[${i + 1}] ${h.rabbi} — "${h.title}" (${h.category}):\n${String(h.snippet || '').slice(0, 420)}`)
    .join('\n\n');

  const res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: NVIDIA_MODEL,
      chat_template_kwargs: { enable_thinking: false },
      temperature: 0.2,
      max_tokens: 900,
      messages: [
        {
          role: 'system',
          content:
            'You are a careful Torah library assistant. For EACH numbered shiur transcript excerpt below, write a concise 1-to-2 sentence summary ' +
            'describing ONLY what THAT specific excerpt says (what the listener is about to jump to). ' +
            'Do NOT mix details across excerpts and do NOT invent sources or quotes. Preserve Hebrew/Yeshivish terms naturally. ' +
            'Respond with ONLY valid JSON in this exact shape: {"summaries":["summary for [1]","summary for [2]",...]} with one entry per excerpt in exact order.',
        },
        {
          role: 'user',
          content: `Search topic: ${query}\n\nExcerpts (${top.length} total):\n${context}`,
        },
      ],
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Summary API error (${res.status}): ${err.slice(0, 200)}`);
  }
  const data = await res.json();
  const raw = String(data?.choices?.[0]?.message?.content || '').trim();
  const jsonText = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const parsed = JSON.parse(jsonText);
  const arr = Array.isArray(parsed?.summaries) ? parsed.summaries : Array.isArray(parsed) ? parsed : [];
  return top.map((_, i) => (typeof arr[i] === 'string' ? arr[i].trim() : ''));
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method === 'POST') {
    res.setHeader('Cache-Control', 'no-store');
    const nvidiaKey = process.env.NVIDIA_API_KEY;
    if (!nvidiaKey) {
      res.statusCode = 503;
      res.end(JSON.stringify({ error: 'Summary service not configured' }));
      return;
    }
    try {
      const body = await readJsonBody(req);
      const query = String(body?.query || '').trim().slice(0, 300);
      const hits = Array.isArray(body?.hits) ? body.hits : [];
      if (!query || !hits.length) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Missing query or hits' }));
        return;
      }
      const summaries = await summarizeHits(query, hits, nvidiaKey);
      res.statusCode = 200;
      res.end(JSON.stringify({ summaries, model: NVIDIA_MODEL }));
    } catch (err) {
      res.statusCode = 502;
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Summary failed' }));
    }
    return;
  }

  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=3600');
  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'Method not allowed' }));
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
  const apiKey = process.env.OPENAI_API_KEY;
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
  let bestVec = 0;
  if (queryVec) {
    const scored = [];
    for (let k = 0; k < candidateIndices.length; k++) {
      const idx = candidateIndices[k];
      const offset = idx * DIMENSIONS;
      let dot = 0;
      for (let d = 0; d < DIMENSIONS; d++) dot += vectors[offset + d] * queryVec[d];
      vecScores.set(idx, dot);
      if (dot > bestVec) bestVec = dot;
      if (dot >= MIN_VEC_WITH_PHRASE) {
        scored.push({ idx, score: dot });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    vecRanked = scored;
  }

  // Keyword scoring (case-insensitive stop-word-stripped token overlap + exact phrase check)
  const kwScores = new Map();
  const phraseMatches = new Set();
  const kwScored = [];
  if (queryTokens.length > 0) {
    const qLower = q.toLowerCase();
    for (const idx of candidateIndices) {
      const tokens = tokenSets[idx];
      let overlap = 0;
      for (const tok of queryTokens) {
        if (tokens.has(tok)) overlap += 1;
      }
      const isPhrase = overlap > 0 && chunks[idx].text.toLowerCase().includes(qLower);
      if (isPhrase) {
        phraseMatches.add(idx);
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
  // Only fuse candidates that clear the relevance floor so random queries return 0 hits.
  const vecCutoff = Math.max(MIN_VEC_SCORE, bestVec - RELATIVE_VEC_DROP);
  const rrfScores = new Map();
  for (let r = 0; r < vecRanked.length; r++) {
    const idx = vecRanked[r].idx;
    const vs = vecScores.get(idx) ?? 0;
    const isPhrase = phraseMatches.has(idx);
    if (vs < vecCutoff && !isPhrase) continue;
    rrfScores.set(idx, (rrfScores.get(idx) || 0) + 1 / (RRF_K + r + 1));
  }
  for (let r = 0; r < kwScored.length; r++) {
    const idx = kwScored[r].idx;
    const vs = vecScores.get(idx) ?? 0;
    const isPhrase = phraseMatches.has(idx);
    if (usedVectors) {
      if (!(vs >= vecCutoff || (isPhrase && vs >= MIN_VEC_WITH_PHRASE))) continue;
    } else {
      // Keyword-only fallback: require exact phrase or all stripped tokens (at least 1).
      if (!isPhrase && (kwScores.get(idx) || 0) < queryTokens.length) continue;
    }
    rrfScores.set(idx, (rrfScores.get(idx) || 0) + 1 / (RRF_K + r + 1));
  }

  // Deduplicate by recordingId so one shiur doesn't dominate the top 10.
  const rankedAll = [...rrfScores.entries()].sort((a, b) => b[1] - a[1]);
  const seenRecordings = new Set();
  const fused = [];
  for (const entry of rankedAll) {
    const recId = chunks[entry[0]].recordingId;
    if (seenRecordings.has(recId)) continue;
    seenRecordings.add(recId);
    fused.push(entry);
    if (fused.length >= TOP_K) break;
  }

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
