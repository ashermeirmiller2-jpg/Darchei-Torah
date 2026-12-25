import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const TRANSCRIPTS_DIR = path.join(ROOT, 'public', 'shivti-transcripts');
const CATALOG_PATH = path.join(ROOT, 'public', 'shivti-catalog.json');
const SUMMARIES_OUT = path.join(ROOT, 'public', 'shivti-summaries.json');
const CHAZARA_OUT = path.join(ROOT, 'public', 'shivti-chazara.json');

// Exact 26 deep-analysis / Gemara / multi-step Chumash-b'iyun shiurim from the Chazara audit
// (23 Reb Sruly Bornstein Chumash b'iyun + 3 multi-step Feldstein/Kielson/Rosenberg shiurim).
const EXTRA_CHAZARA_IDS = new Set([
  '116mcZdyGiy74ySHBDvjJK6nBNxfmxGpg', // Rabbi Y Feldstein — Ki Teitzay (shaliach/ramai sugya)
  '1EM60bWc_0EMOSzfI7WyAW9cmc5MMU-9y', // Rabbi Dov Kielson — Nasso (Rambam Hilchos Talmud Torah)
  '11wyrYhRursQaKm_AMx4I5wAUY3nfk7mm', // R' Yehoshua Rosenberg — Eliezer at the Well / Asuch Shemen
]);

function loadEnvLocal() {
  const envPath = path.join(ROOT, '.env.local');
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

async function callOpenAiJson(apiKey, system, user, maxTokens = 700) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.2,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });
    if (res.ok) {
      const json = await res.json();
      const content = json?.choices?.[0]?.message?.content || '{}';
      return JSON.parse(content);
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 1500 * attempt));
      continue;
    }
    throw new Error(`OpenAI HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
}

function buildCompactText(data, maxChars = 14000) {
  const paras = Array.isArray(data.paragraphs) ? data.paragraphs : [];
  const full = paras.join('\n');
  if (full.length <= maxChars) return full;
  // Take opening + middle + closing to capture full kasha/mehalech/conclusion
  const head = full.slice(0, 6000);
  const midStart = Math.floor(full.length / 2) - 2000;
  const mid = full.slice(Math.max(0, midStart), Math.max(0, midStart) + 4000);
  const tail = full.slice(full.length - 4000);
  return `${head}\n\n[...middle...]\n\n${mid}\n\n[...end...]\n\n${tail}`;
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

async function main() {
  loadEnvLocal();
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('Missing OPENAI_API_KEY in .env.local');

  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const recMap = new Map((catalog.home?.recordings || []).map((r) => [r.id, r]));

  const files = fs.readdirSync(TRANSCRIPTS_DIR)
    .filter((f) => f.endsWith('.json') && f !== 'index.json')
    .sort();

  const existingSummaries = fs.existsSync(SUMMARIES_OUT)
    ? JSON.parse(fs.readFileSync(SUMMARIES_OUT, 'utf8'))
    : {};
  const existingChazara = fs.existsSync(CHAZARA_OUT)
    ? JSON.parse(fs.readFileSync(CHAZARA_OUT, 'utf8'))
    : {};

  const summaryJobs = [];
  const chazaraJobs = [];

  for (const file of files) {
    const rid = file.replace(/\.json$/i, '');
    const data = JSON.parse(fs.readFileSync(path.join(TRANSCRIPTS_DIR, file), 'utf8'));
    if (data.status === 'excerpt') continue;
    const paras = Array.isArray(data.paragraphs) ? data.paragraphs : [];
    const wordCount = paras.join(' ').trim().split(/\s+/).filter(Boolean).length;
    if (wordCount < 120) continue;

    const rec = recMap.get(rid) || {};
    const rabbi = rec.rabbiName || 'Shivti';
    const rawTitle = rec.title || rec.name || rid;

    if (!existingSummaries[rid]) {
      summaryJobs.push({ rid, rabbi, rawTitle, data });
    }
    const isEligibleChazara = EXTRA_CHAZARA_IDS.has(rid) || (rabbi === 'Reb Sruly Bornstein' && wordCount >= 2000);
    if (isEligibleChazara && !existingChazara[rid]) {
      chazaraJobs.push({ rid, rabbi, rawTitle, data, wordCount });
    }
  }

  console.log(`Generating ${summaryJobs.length} Title+Subtitle summaries and ${chazaraJobs.length} Chazara sheets...`);

  await mapLimit(summaryJobs, 8, async (job, i) => {
    const excerpt = buildCompactText(job.data, 7000);
    const out = await callOpenAiJson(
      apiKey,
      'You are an editorial Torah library writer. Given a shiur transcript, return ONLY valid JSON: ' +
        '{"title":"Short clean 4-8 word editorial title (no dates or filenames)","subtitle":"One crisp 12-22 word sentence capturing the core question or takeaway so a listener can decide whether to listen."}. ' +
        'Stay strictly faithful to what the Rabbi actually says; preserve Hebrew/Yeshivish terms naturally.',
      `Rabbi: ${job.rabbi}\nCatalog title: ${job.rawTitle}\n\nTranscript:\n${excerpt}`,
      220,
    );
    if (out?.title && out?.subtitle) {
      existingSummaries[job.rid] = {
        title: String(out.title).trim(),
        subtitle: String(out.subtitle).trim(),
      };
    }
    if ((i + 1) % 15 === 0 || i + 1 === summaryJobs.length) {
      console.log(`  Summaries: ${i + 1}/${summaryJobs.length}`);
    }
  });
  fs.writeFileSync(SUMMARIES_OUT, JSON.stringify(existingSummaries, null, 2));

  await mapLimit(chazaraJobs, 6, async (job, i) => {
    const excerpt = buildCompactText(job.data, 15000);
    const out = await callOpenAiJson(
      apiKey,
      'You are a careful Beis Medrash study-sheet editor creating a 1-page printable Chazara (review) sheet for a deep analysis shiur. ' +
        'Return ONLY valid JSON with these exact keys:\n' +
        '{\n' +
        '  "kasha": "1-2 sentences stating the core question / difficulty raised in the shiur",\n' +
        '  "marehMekomos": ["3 to 8 concise primary sources actually cited in the shiur, e.g. Rashi Bereishis 45:1, Ramban, Gemara Kiddushin 41a"],\n' +
        '  "mehalech": ["3 to 5 concise bullets tracing the logical progression / answer"],\n' +
        '  "nafkaMina": "1-2 sentences stating the practical, halachic, or conceptual takeaway"\n' +
        '}\n' +
        'Use ONLY facts and sources actually present in the transcript. Never invent citations.',
      `Rabbi: ${job.rabbi}\nTitle: ${job.rawTitle}\n\nTranscript:\n${excerpt}`,
      750,
    );
    if (out?.kasha && Array.isArray(out?.mehalech) && out.mehalech.length > 0) {
      existingChazara[job.rid] = {
        title: existingSummaries[job.rid]?.title || job.rawTitle,
        kasha: String(out.kasha).trim(),
        marehMekomos: Array.isArray(out.marehMekomos) ? out.marehMekomos.map((s) => String(s).trim()).filter(Boolean).slice(0, 10) : [],
        mehalech: out.mehalech.map((s) => String(s).trim()).filter(Boolean).slice(0, 6),
        nafkaMina: String(out.nafkaMina || '').trim(),
      };
    }
    if ((i + 1) % 6 === 0 || i + 1 === chazaraJobs.length) {
      console.log(`  Chazara: ${i + 1}/${chazaraJobs.length}`);
    }
  });
  fs.writeFileSync(CHAZARA_OUT, JSON.stringify(existingChazara, null, 2));

  console.log(`Done! Summaries: ${Object.keys(existingSummaries).length}, Chazara: ${Object.keys(existingChazara).length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
