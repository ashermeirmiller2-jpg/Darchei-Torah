import fs from 'node:fs';
import path from 'node:path';

const APP_DIR = path.resolve(import.meta.dirname, '..');
const TRANSCRIPTS_DIR = path.join(APP_DIR, 'public', 'shivti-transcripts');
const CATALOG_PATH = path.join(APP_DIR, 'public', 'shivti-catalog.json');
const SUMMARIES_PATH = path.join(APP_DIR, 'public', 'shivti-summaries.json');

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

function buildExcerpt(data, maxChars = 7500) {
  const paras = Array.isArray(data.paragraphs) ? data.paragraphs : [];
  const full = paras.join('\n').trim();
  if (!full) return '';
  if (full.length <= maxChars) return full;
  const head = full.slice(0, 3500);
  const midStart = Math.max(0, Math.floor(full.length / 2) - 1000);
  const mid = full.slice(midStart, midStart + 2000);
  const tail = full.slice(-2000);
  return `${head}\n[...]\n${mid}\n[...]\n${tail}`;
}

const SYSTEM_PROMPT = `You write titles and subtitles for a Yeshiva / frum Torah listening library (Shivti).
Every title and subtitle must sound naturally, authentically YESHIVISH — like a Rosh Yeshiva, Mashgiach, or sharp yeshiva bochur summarizing the shmuess or shiur — NOT academic, NOT corporate, NOT generic inspirational English.

Return ONLY valid JSON:
{
  "title": "Short punchy Yeshivish title (3-7 words)",
  "subtitle": "One sharp Yeshivish sentence (12-24 words) capturing the actual kasha, yesod, or main nekudah of the shiur."
}

STYLE RULES:
- Use natural Yeshivish/Ashkenazi transliteration consistently:
  - Shabbos (not Shabbat), Brochos (not Berakhot), Tefillah / davening, Yetzer Hara, Teshuvah, Emunah, Bitachon, Chesed, Middos, Chazal, Chumash, Gemara, Halacha, Mussar, Hashkafa, Shmuess, Sugya, Pshat, Kasha, Teirutz, Yesod, Chiddush, Nekudah, Avodah, Limud HaTorah, Geshmak, Chavrusa, Beis Medrash, Siyata D'Shmaya, HKB"H / Hashem, Parshas, Bereishis, Shemos, Vayikra, Bamidbar, Devarim, Yomim Noraim, Rosh Hashanah, Yom Kippur, Sukkos, Chanukah, Purim, Pesach, Shavuos, Tisha B'Av.
- NEVER use these academic/fluffy words or patterns:
  - "Understanding ...", "Exploring ...", "Navigating ...", "The Significance of ...", "The Importance of ...", "The Power of ...", "Embracing ..."
  - "spiritual journey", "transformative power", "amidst life's distractions", "enhances our connection", "personal growth", "mindfulness", "delve into".
- Ground EVERY word in the actual transcript excerpt. Never invent a source or story that isn't there.
- Keep titles crisp, memorable, and varied (don't start every title the same way).
- Subtitles can be a sharp statement or a real *kasha* that makes a listener want to click play.`;

async function generateYeshivishSummary(apiKey, job) {
  const userContent = `Original filename/title: ${job.rawTitle}
Rabbi: ${job.rabbi}
Category: ${job.category}
${job.existing ? `Previous generic title (replace this): ${job.existing.title}\nPrevious generic subtitle (replace this): ${job.existing.subtitle}\n` : ''}
Transcript excerpt:
${job.excerpt}`;

  const body = {
    model: 'gpt-4o-mini',
    temperature: 0.4,
    max_tokens: 180,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: userContent },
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
        const parsed = JSON.parse(json?.choices?.[0]?.message?.content || '{}');
        const title = String(parsed?.title || '').trim();
        const subtitle = String(parsed?.subtitle || '').trim();
        if (title && subtitle) return { title, subtitle };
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

  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const recMap = new Map((catalog?.home?.recordings || []).map((r) => [r.id, r]));
  const existing = fs.existsSync(SUMMARIES_PATH)
    ? JSON.parse(fs.readFileSync(SUMMARIES_PATH, 'utf8'))
    : {};

  const files = fs.readdirSync(TRANSCRIPTS_DIR)
    .filter((f) => f.endsWith('.json') && f !== 'index.json')
    .sort();

  const jobs = [];
  for (const fn of files) {
    const rid = fn.replace(/\.json$/i, '');
    const data = JSON.parse(fs.readFileSync(path.join(TRANSCRIPTS_DIR, fn), 'utf8'));
    const excerpt = buildExcerpt(data);
    if (!excerpt) continue;
    const rec = recMap.get(rid) || {};
    jobs.push({
      rid,
      rawTitle: rec.title || rec.name || data.title || rid,
      rabbi: rec.rabbiName || 'Shivti',
      category: rec.category || '',
      existing: existing[rid] || null,
      excerpt,
    });
  }

  console.log(`Generating Yeshivish titles & subtitles for ${jobs.length} transcripts (replacing ${Object.keys(existing).length} existing + adding ${jobs.length - jobs.filter((j) => j.existing).length} missing)...`);

  const out = {};
  let ok = 0;
  let failed = 0;

  await mapLimit(jobs, 12, async (job, i) => {
    const res = await generateYeshivishSummary(apiKey, job);
    if (res) {
      out[job.rid] = res;
      ok++;
    } else if (job.existing?.title && job.existing?.subtitle) {
      out[job.rid] = job.existing;
      failed++;
    } else {
      failed++;
    }
    if ((i + 1) % 25 === 0 || i + 1 === jobs.length) {
      console.log(`  Processed ${i + 1}/${jobs.length} (ok=${ok}, fallback/fail=${failed})`);
    }
  });

  // Preserve any extra IDs that were in existing but didn't have a transcript file
  for (const [k, v] of Object.entries(existing)) {
    if (!out[k] && v?.title) {
      out[k] = { title: v.title, subtitle: v.subtitle || '' };
    }
  }

  fs.writeFileSync(SUMMARIES_PATH, JSON.stringify(out, null, 2));
  console.log(`\nWrote ${SUMMARIES_PATH}: ${Object.keys(out).length} entries`);
  const missingSub = Object.values(out).filter((v) => !v?.subtitle?.trim()).length;
  console.log(`Missing subtitles: ${missingSub}`);

  console.log('\nSample 12 rewritten entries:');
  for (const k of Object.keys(out).slice(0, 12)) {
    console.log(`- ${out[k].title}\n  ${out[k].subtitle}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
