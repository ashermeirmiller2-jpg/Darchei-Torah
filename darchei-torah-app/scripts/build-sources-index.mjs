import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const TRANSCRIPTS_DIR = path.join(ROOT, 'public', 'shivti-transcripts');
const CATALOG_PATH = path.join(ROOT, 'public', 'shivti-catalog.json');
const CHAZARA_PATH = path.join(ROOT, 'public', 'shivti-chazara.json');
const OUT_PATH = path.join(ROOT, 'public', 'shivti-sources.json');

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

function buildExcerptForSources(data, maxChars = 14000) {
  const paras = Array.isArray(data.paragraphs) ? data.paragraphs : [];
  const full = paras.join('\n');
  if (full.length <= maxChars) return full;
  const head = full.slice(0, 6000);
  const mid = full.slice(Math.floor(full.length / 2) - 2000, Math.floor(full.length / 2) + 2000);
  const tail = full.slice(full.length - 4000);
  return `${head}\n\n[...]\n\n${mid}\n\n[...]\n\n${tail}`;
}

function findApproxTimestamp(words, matchPhrase) {
  if (!Array.isArray(words) || !words.length || !matchPhrase) return 0;
  const norm = (s) => String(s || '').replace(/[\u0591-\u05C7]/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const toks = norm(matchPhrase).split(' ').filter((t) => t.length >= 2).slice(0, 4);
  if (!toks.length) return 0;
  const first = toks[0];
  for (let i = 0; i < words.length; i++) {
    if (norm(words[i]?.word).includes(first)) {
      if (toks.length === 1) return Math.round(Number(words[i].start) || 0);
      const windowStr = words.slice(i, i + 6).map((w) => norm(w?.word)).join(' ');
      if (toks.every((t) => windowStr.includes(t))) {
        return Math.round(Number(words[i].start) || 0);
      }
    }
  }
  return 0;
}

async function extractSourcesForFile(apiKey, job) {
  const excerpt = buildExcerptForSources(job.data);
  const chazaraHint = job.chazaraSources?.length
    ? `\nAlready noted Mareh Mekomos:\n${job.chazaraSources.join(', ')}\n`
    : '';
  const body = {
    model: 'gpt-4o-mini',
    temperature: 0,
    max_tokens: 800,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content:
          'You extract explicitly cited Jewish primary sources from a Torah shiur transcript and map them to valid Sefaria.org English reference strings.\n' +
          'Return ONLY valid JSON: {"sources":[{"label":"Display label (e.g. Ramban on Bereishis 45:1 or Kiddushin 41a)","sefariaRef":"Canonical Sefaria ref (e.g. Ramban on Genesis 45:1, Rashi on Exodus 3:14, Kiddushin 41a, Mishneh Torah, Torah Study 1:2, Psalms 109:1)","category":"Tanach|Gemara|Rishonim|Halacha|Mussar|Midrash","quoteHint":"1-3 exact words near where the Rabbi mentions it"}]}\n' +
          'Rules:\n' +
          '- ONLY include specific primary sources actually mentioned in the transcript (up to 12 most central citations).\n' +
          '- Use exact standard Sefaria book names (Genesis/Exodus/Leviticus/Numbers/Deuteronomy, Psalms, Proverbs, Berakhot, Shabbat, Kiddushin, Bava Metzia, etc.; "Rashi on Genesis 1:1", "Ramban on Genesis 45:1", "Mishneh Torah, ...", "Shulchan Aruch, Orach Chayim ...", "Pirkei Avot 2:1").\n' +
          '- Skip vague references without a specific book/ref (e.g. skip bare "the Gemara" if no tractate or topic ref is clear).',
      },
      {
        role: 'user',
        content: `Rabbi: ${job.rabbi}\nTitle: ${job.title}${chazaraHint}\nTranscript:\n${excerpt}`,
      },
    ],
  };

  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const json = await res.json();
      const parsed = JSON.parse(json?.choices?.[0]?.message?.content || '{}');
      return Array.isArray(parsed?.sources) ? parsed.sources : [];
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 1500 * attempt));
      continue;
    }
    return [];
  }
  return [];
}

async function verifySefariaRef(rawRef) {
  const ref = String(rawRef || '').trim();
  if (!ref || ref.length > 120) return null;
  const encoded = encodeURIComponent(ref);
  // Use lightweight /api/name/ endpoint first (far fewer bytes & less likely to rate-limit).
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const nameRes = await fetch(`https://www.sefaria.org/api/name/${encoded}`, {
        signal: AbortSignal.timeout(10000),
      });
      if (nameRes.status === 429 && attempt < 3) {
        await new Promise((r) => setTimeout(r, 2000 * attempt));
        continue;
      }
      if (!nameRes.ok) return null;
      const nd = await nameRes.json();
      if (!nd?.is_ref || !nd?.url) return null;
      return {
        canonicalRef: String(nd.ref || ref),
        url: `https://www.sefaria.org/${nd.url}`,
        heRef: String(nd.he || ''),
      };
    } catch {
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1000));
    }
  }
  return null;
}

async function main() {
  loadEnvLocal();
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('Missing OPENAI_API_KEY in .env.local');

  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const recMap = new Map((catalog.home?.recordings || []).map((r) => [r.id, r]));
  const chazaraMap = fs.existsSync(CHAZARA_PATH)
    ? JSON.parse(fs.readFileSync(CHAZARA_PATH, 'utf8'))
    : {};

  const files = fs.readdirSync(TRANSCRIPTS_DIR)
    .filter((f) => f.endsWith('.json') && f !== 'index.json')
    .sort();

  const jobs = [];
  for (const file of files) {
    const rid = file.replace(/\.json$/i, '');
    const data = JSON.parse(fs.readFileSync(path.join(TRANSCRIPTS_DIR, file), 'utf8'));
    if (data.status === 'excerpt') continue;
    const paras = Array.isArray(data.paragraphs) ? data.paragraphs : [];
    if (paras.join(' ').trim().split(/\s+/).length < 100) continue;
    const rec = recMap.get(rid) || {};
    jobs.push({
      rid,
      rabbi: rec.rabbiName || 'Shivti',
      title: rec.title || rec.name || rid,
      data,
      chazaraSources: chazaraMap[rid]?.marehMekomos || [],
    });
  }

  console.log(`Extracting sources from ${jobs.length} transcripts...`);
  const rawByRec = new Map();
  const uniqueRefs = new Set();

  await mapLimit(jobs, 10, async (job, i) => {
    const items = await extractSourcesForFile(apiKey, job);
    const cleaned = [];
    for (const item of items) {
      const ref = String(item?.sefariaRef || '').trim();
      const label = String(item?.label || ref).trim();
      if (!ref || !label) continue;
      uniqueRefs.add(ref);
      const startSec = findApproxTimestamp(job.data.words, item.quoteHint || label);
      cleaned.push({
        label,
        sefariaRef: ref,
        category: String(item?.category || 'Other').trim(),
        startSec,
      });
    }
    rawByRec.set(job.rid, cleaned);
    if ((i + 1) % 20 === 0 || i + 1 === jobs.length) {
      console.log(`  Extracted: ${i + 1}/${jobs.length} (${uniqueRefs.size} unique candidate refs)`);
    }
  });

  console.log(`Verifying ${uniqueRefs.size} unique refs live against Sefaria.org...`);
  const refList = [...uniqueRefs];
  const verifiedMap = new Map();
  let okCount = 0;

  await mapLimit(refList, 3, async (ref, i) => {
    const v = await verifySefariaRef(ref);
    await new Promise((r) => setTimeout(r, 120));
    if (v) {
      verifiedMap.set(ref, v);
      okCount += 1;
    }
    if ((i + 1) % 50 === 0 || i + 1 === refList.length) {
      console.log(`  Verified: ${i + 1}/${refList.length} (${okCount} live on Sefaria)`);
    }
  });

  // Build byRecording (deduped by canonicalRef) & reverse sourceIndex
  const byRecording = {};
  const reverseMap = new Map();

  for (const job of jobs) {
    const items = rawByRec.get(job.rid) || [];
    const seen = new Set();
    const out = [];
    for (const item of items) {
      const v = verifiedMap.get(item.sefariaRef);
      if (!v) continue;
      if (seen.has(v.canonicalRef)) continue;
      seen.add(v.canonicalRef);
      const entry = {
        label: item.label,
        ref: v.canonicalRef,
        heRef: v.heRef || undefined,
        url: v.url,
        category: item.category,
        startSec: item.startSec,
      };
      out.push(entry);

      if (!reverseMap.has(v.canonicalRef)) {
        reverseMap.set(v.canonicalRef, {
          ref: v.canonicalRef,
          label: item.label,
          heRef: v.heRef || undefined,
          url: v.url,
          category: item.category,
          shiurim: [],
        });
      }
      reverseMap.get(v.canonicalRef).shiurim.push({
        id: job.rid,
        rabbi: job.rabbi,
        title: job.title,
        startSec: item.startSec,
      });
    }
    if (out.length) byRecording[job.rid] = out;
  }

  const index = [...reverseMap.values()]
    .sort((a, b) => b.shiurim.length - a.shiurim.length || a.ref.localeCompare(b.ref));

  const payload = {
    generatedAt: new Date().toISOString(),
    stats: {
      transcriptsWithSources: Object.keys(byRecording).length,
      verifiedUniqueSources: index.length,
      totalCitations: index.reduce((s, e) => s + e.shiurim.length, 0),
    },
    byRecording,
    index,
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(payload));
  const kb = (fs.statSync(OUT_PATH).size / 1024).toFixed(1);
  console.log(`Wrote ${OUT_PATH} (${kb} KB):`, payload.stats);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
