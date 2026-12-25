import fs from 'node:fs';
import path from 'node:path';

const APP_DIR = path.resolve(import.meta.dirname, '..');
const TRANSCRIPTS_DIR = path.join(APP_DIR, 'public', 'shivti-transcripts');
const STORIES_PATH = path.join(APP_DIR, 'public', 'shivti-stories.json');

function loadEnvLocal() {
  const envPath = path.join(APP_DIR, '.env.local');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    if (!process.env[key]) process.env[key] = val;
  }
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

function normalizeTok(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/**
 * Group transcript words into compact timestamped sentence-like chunks.
 */
function buildChunks(words, unitDiv, windowStart, windowEnd) {
  const chunks = [];
  let cur = null;
  for (const w of words) {
    const s = (Number(w.start) || 0) / unitDiv;
    const e = (Number(w.end) || s) / unitDiv;
    if (e < windowStart || s > windowEnd) continue;
    const text = String(w.word || '').trim();
    if (!text) continue;
    if (!cur) {
      cur = { start: s, end: e, words: [text], wordObjs: [{ word: text, start: s, end: e }], pIdx: w.paragraphIndex ?? 0 };
    } else {
      const prevP = cur.pIdx;
      const curP = w.paragraphIndex ?? prevP;
      const prevWord = cur.words[cur.words.length - 1] || '';
      const endsSent = /[.!?]["'״׳]?$/.test(prevWord);
      const longEnough = cur.words.length >= 20 || (e - cur.start) >= 8;
      if (curP !== prevP || (endsSent && cur.words.length >= 5) || (longEnough && /[,;:—–]$/.test(prevWord)) || cur.words.length >= 30) {
        chunks.push({ start: cur.start, end: cur.end, text: cur.words.join(' '), wordObjs: cur.wordObjs, pIdx: prevP });
        cur = { start: s, end: e, words: [text], wordObjs: [{ word: text, start: s, end: e }], pIdx: curP };
      } else {
        cur.words.push(text);
        cur.wordObjs.push({ word: text, start: s, end: e });
        cur.end = e;
      }
    }
  }
  if (cur && cur.words.length) {
    chunks.push({ start: cur.start, end: cur.end, text: cur.words.join(' '), wordObjs: cur.wordObjs, pIdx: cur.pIdx });
  }
  return chunks;
}

/**
 * Find exact word start time inside the chunks matching a phrase verbatim (fuzzy token match).
 */
function findPhraseStartSec(chunks, phrase, fallbackStart) {
  const toks = String(phrase || '')
    .split(/\s+/)
    .map(normalizeTok)
    .filter(Boolean);
  if (toks.length < 3) return fallbackStart;

  const flat = [];
  for (const c of chunks) {
    for (const wo of c.wordObjs) {
      const nt = normalizeTok(wo.word);
      if (nt) flat.push({ tok: nt, start: wo.start });
    }
  }

  let bestScore = 0;
  let bestStart = null;
  for (let i = 0; i <= flat.length - 3; i++) {
    if (flat[i].tok !== toks[0]) continue;
    let matches = 0;
    const len = Math.min(toks.length, flat.length - i);
    for (let j = 0; j < len; j++) {
      if (flat[i + j].tok === toks[j]) matches++;
    }
    const score = matches / toks.length;
    if (score >= 0.7 && score > bestScore) {
      bestScore = score;
      bestStart = flat[i].start;
    }
  }
  return bestStart !== null ? bestStart : fallbackStart;
}

async function refineStory(apiKey, story, chunks) {
  const numbered = chunks
    .map((c, i) => `LINE ${i}: ${c.text}`)
    .join('\n');

  const systemPrompt = `You pinpoint the exact opening and closing line of a specific story (maaseh) inside a Torah shiur transcript.

Given the story's gadol, headline, and summary, plus numbered lines (LINE 0, LINE 1, ...):
- Return the exact integer line number "startLine" where the speaker FIRST begins telling this specific story (include a brief lead-in like "One time the Chazon Ish...", "I saw a story about...", "There's a maaseh...", etc.).
- Do NOT start in the middle of the story! Look at earlier lines to find where the story truly begins.
- Do NOT include unrelated discussion from before the story starts.
- Return the exact integer line number "endLine" where the story finishes (before the speaker moves to another topic).
- Copy the exact first 6-10 words where the story begins into "startPhrase" verbatim from the transcript.

Return ONLY valid JSON:
{
  "startLine": <integer 0..N>,
  "endLine": <integer 0..N>,
  "startPhrase": "<verbatim first 6-10 words of the story>",
  "confidence": "high" | "medium" | "low"
}`;

  const userPrompt = `Gadol: ${story.gadol}
Headline: ${story.headline || ''}
Summary: ${story.snippet || ''}

Transcript (valid line numbers: 0 to ${chunks.length - 1}):
${numbered}`;

  const body = {
    model: 'gpt-4o-mini',
    temperature: 0,
    max_tokens: 200,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  };

  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(25000),
      });
      if (res.ok) {
        const json = await res.json();
        return JSON.parse(json?.choices?.[0]?.message?.content || '{}');
      }
      if ((res.status === 429 || res.status >= 500) && attempt < 4) {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
        continue;
      }
      return null;
    } catch {
      if (attempt < 4) await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  return null;
}

async function main() {
  loadEnvLocal();
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('Missing OPENAI_API_KEY in .env.local');

  const payload = JSON.parse(fs.readFileSync(STORIES_PATH, 'utf8'));
  const stories = payload.stories || [];
  console.log(`Refining exact boundaries for ${stories.length} stories...`);

  let updated = 0;
  let skipped = 0;
  const shifts = [];

  await mapLimit(stories, 8, async (s, idx) => {
    const tp = path.join(TRANSCRIPTS_DIR, `${s.recordingId}.json`);
    if (!fs.existsSync(tp)) { skipped++; return; }
    const t = JSON.parse(fs.readFileSync(tp, 'utf8'));
    const words = Array.isArray(t.words) ? t.words : [];
    if (!words.length) { skipped++; return; }
    const unitDiv = t.timeUnit === 'ms' ? 1000 : 1;
    const oldStart = s.startSec;
    const oldEnd = s.endSec || (s.startSec + s.durationSec);
    const winStart = Math.max(0, oldStart - 120);
    const winEnd = oldEnd + 150;
    const chunks = buildChunks(words, unitDiv, winStart, winEnd);
    if (chunks.length < 2) { skipped++; return; }

    const res = await refineStory(apiKey, s, chunks);
    if (!res) { skipped++; console.log(`  SKIP (no res): ${s.gadol} | ${s.headline}`); return; }

    const lineStart = Number.isInteger(res.startLine) && res.startLine >= 0 && res.startLine < chunks.length
      ? chunks[res.startLine].start
      : null;
    const phraseStart = findPhraseStartSec(chunks, res.startPhrase, lineStart);
    const bestStart = phraseStart !== null ? phraseStart : lineStart;

    if (bestStart === null) {
      skipped++;
      console.log(`  SKIP (bad start): ${s.gadol} | ${s.headline}`, JSON.stringify(res));
      return;
    }

    let rawEnd = Number.isInteger(res.endLine) && res.endLine >= 0 && res.endLine < chunks.length
      ? chunks[res.endLine].end
      : oldEnd;
    if (rawEnd <= bestStart + 10) rawEnd = Math.max(oldEnd, bestStart + 45);

    const newStart = Math.max(0, Math.floor(bestStart));
    const newEnd = Math.max(newStart + 15, Math.ceil(rawEnd));
    const newDur = Math.max(15, newEnd - newStart);

    const deltaStart = newStart - oldStart;
    s.startSec = newStart;
    s.endSec = newEnd;
    s.durationSec = newDur;
    s.isEstimatedTime = false;
    updated++;
    shifts.push({
      gadol: s.gadol,
      headline: s.headline,
      oldStart,
      newStart,
      deltaStart,
      oldDur: oldEnd - oldStart,
      newDur,
      confidence: res.confidence,
      startPhrase: res.startPhrase || chunks[Math.max(0, res.startLine || 0)].text.slice(0, 60),
    });

    if ((idx + 1) % 20 === 0 || idx + 1 === stories.length) {
      console.log(`  Processed ${idx + 1}/${stories.length}`);
    }
  });

  payload.generatedAt = new Date().toISOString();
  fs.writeFileSync(STORIES_PATH, JSON.stringify(payload, null, 0));

  console.log(`\nDONE: updated=${updated}, skipped=${skipped}`);
  const bigShifts = [...shifts].sort((a, b) => Math.abs(b.deltaStart) - Math.abs(a.deltaStart)).slice(0, 20);
  console.log('\nLargest start-time corrections:');
  for (const sh of bigShifts) {
    const sign = sh.deltaStart >= 0 ? '+' : '';
    console.log(`  ${sh.gadol} | ${sh.headline}: ${sh.oldStart}s -> ${sh.newStart}s (${sign}${sh.deltaStart}s, dur ${sh.oldDur}s->${sh.newDur}s, ${sh.confidence}) | "${sh.startPhrase}"`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
