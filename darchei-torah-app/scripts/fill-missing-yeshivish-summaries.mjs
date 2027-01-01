#!/usr/bin/env node
/**
 * Generate Yeshivish titles & subtitles for live recordings that are missing
 * from public/shivti-summaries.json. Preserves all existing entries untouched.
 *
 * Usage:
 *   node scripts/fill-missing-yeshivish-summaries.mjs [path-to-home-json]
 */
import fs from 'node:fs';
import path from 'node:path';

const APP_DIR = path.resolve(import.meta.dirname, '..');
const ENV_PATH = path.join(APP_DIR, '.env.local');
const SUMMARIES_PATH = path.join(APP_DIR, 'public', 'shivti-summaries.json');

function loadEnvKey(name) {
  if (process.env[name]) return process.env[name];
  if (!fs.existsSync(ENV_PATH)) return null;
  for (const line of fs.readFileSync(ENV_PATH, 'utf8').split(/\r?\n/)) {
    const m = line.match(new RegExp(`^${name}=(.*)$`));
    if (m) return m[1].trim().replace(/^["']|["']$/g, '');
  }
  return null;
}

const OPENAI_API_KEY = loadEnvKey('OPENAI_API_KEY');
if (!OPENAI_API_KEY) {
  console.error('Missing OPENAI_API_KEY');
  process.exit(1);
}

const homePath = process.argv[2];
let home;
if (homePath && fs.existsSync(homePath)) {
  home = JSON.parse(fs.readFileSync(homePath, 'utf8'));
} else {
  const res = await fetch('https://shivti3.vercel.app/api/home?summary=1');
  if (!res.ok) throw new Error(`Failed to fetch /api/home: ${res.status}`);
  home = await res.json();
}

const summaries = fs.existsSync(SUMMARIES_PATH)
  ? JSON.parse(fs.readFileSync(SUMMARIES_PATH, 'utf8'))
  : {};

const recs = home.recordings || [];
const missing = recs.filter((r) => r?.id && !summaries[r.id]);
console.log(`Live recordings: ${recs.length} | Existing summaries: ${Object.keys(summaries).length} | Missing: ${missing.length}`);

if (missing.length === 0) {
  console.log('Nothing to fill.');
  process.exit(0);
}

function summarizeInput(r) {
  const cp = (r.categoryPath || []).map((x) => x.name).filter(Boolean).join(' / ');
  const fp = (r.folderPath || []).slice(1).map((x) => x.name).filter(Boolean).join(' / ');
  const mins = r.durationSeconds > 0 ? Math.round(r.durationSeconds / 60) : null;
  return {
    id: r.id,
    title: String(r.title || r.name || '').trim(),
    rabbi: r.rabbiName || undefined,
    category: r.category || undefined,
    categoryPath: cp || undefined,
    folderPath: fp || undefined,
    description: r.description ? String(r.description).slice(0, 140) : undefined,
    mins: mins || undefined,
  };
}

const SYSTEM_PROMPT = `You are a sharp yeshiva editor writing authentic, natural Yeshivish titles and subtitles for a Torah shiurim archive (Shivti).

For EVERY item in the input array, return a JSON object mapping id -> { "title": "...", "subtitle": "..." }.

Rules:
1. Plain English / transliterated Yeshivish ONLY. NO Hebrew characters.
2. Natural Yeshivish tone (like a classic Lakewood/Mir/yeshiva shiur listing): words like Shmuess, Sugya, Iyun, Bekius, Chizuk, Inyanim, Maseches, Parshas, Halacha, Emunah, Bitachon, Middos, Chazal, HKB"H, Avodas Hashem, Sefer, Daf, Chabura, Yesod, Mahalach, Kasha, Teirutz are welcome when they fit naturally.
3. Title: 3 to 7 words, punchy and clean. NEVER include full weekday/month/clock timestamps (like "Tuesday, December 22, 2026, 12:36 PM" or "5801"). NEVER leave a bare parsha name alone like "Parshas Vayechi".
   - If the raw title only has a date/parsha, build a real Yeshivish title from the categoryPath/folderPath/parsha (for example, if Kiddushin / Iyun + Parshas Vayechi -> "Iyun Sugya in Kiddushin — Vayechi" or "Maseches Kiddushin B'iyun"; if Moadim -> "Inyanim of the Moadim — Mikeitz"; if Shmuzin -> "Parshas Vayechi Shmuess").
   - If the raw title already describes a real topic (like "Q&A: College, Animal Cruelty & Neuroscience" or "Yehuda & Yosef"), sharpen it into natural Yeshivish style while keeping the real subject accurate!
4. Subtitle: 7 to 15 words, one crisp sentence or rhetorical question in Yeshivish style describing what the listener will gain. DO NOT invent specific stories, daf numbers, or claims that aren't supported by the metadata. Ground it honestly in the title/category/masechta/parsha.
5. Avoid generic filler like "In this shiur", "Explore the power of", "Learn about", "Deep dive into".
6. Output STRICT JSON: { "items": { "<id>": { "title": "...", "subtitle": "..." }, ... } } with every input id included.`;

const BATCH_SIZE = 35;
const CONCURRENCY = 6;
const batches = [];
for (let i = 0; i < missing.length; i += BATCH_SIZE) {
  batches.push(missing.slice(i, i + BATCH_SIZE).map(summarizeInput));
}

let completed = 0;
let added = 0;

async function processBatch(batch, idx) {
  const body = {
    model: 'gpt-4o-mini',
    temperature: 0.45,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: JSON.stringify(batch) },
    ],
  };

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${OPENAI_API_KEY}`,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`HTTP ${res.status}: ${text.slice(0, 180)}`);
      }
      const data = await res.json();
      const parsed = JSON.parse(data.choices?.[0]?.message?.content || '{}');
      const items = parsed.items || parsed;
      let batchAdded = 0;
      for (const inp of batch) {
        const entry = items[inp.id];
        if (entry?.title && entry?.subtitle) {
          summaries[inp.id] = {
            title: String(entry.title).trim(),
            subtitle: String(entry.subtitle).trim(),
          };
          batchAdded++;
        }
      }
      added += batchAdded;
      completed++;
      if (completed % 5 === 0 || completed === batches.length) {
        console.log(`Batch ${completed}/${batches.length} done (+${batchAdded}, total added ${added})`);
      }
      return;
    } catch (err) {
      if (attempt === 3) {
        console.error(`Batch ${idx + 1} FAILED after 3 attempts:`, err.message);
        return;
      }
      await new Promise((r) => setTimeout(r, 1200 * attempt));
    }
  }
}

let cursor = 0;
async function worker() {
  while (cursor < batches.length) {
    const i = cursor++;
    await processBatch(batches[i], i);
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

fs.writeFileSync(SUMMARIES_PATH, JSON.stringify(summaries, null, 2) + '\n', 'utf8');
const stillMissing = recs.filter((r) => r?.id && !summaries[r.id]).length;
console.log(`\nSaved ${SUMMARIES_PATH}`);
console.log(`Total entries: ${Object.keys(summaries).length} | Added: ${added} | Still missing from live: ${stillMissing}`);
