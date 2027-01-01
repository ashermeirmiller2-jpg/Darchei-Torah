import fs from 'node:fs';
import path from 'node:path';

const APP_DIR = path.resolve(import.meta.dirname, '..');
const TRANSCRIPTS_DIR = path.join(APP_DIR, 'public', 'shivti-transcripts');
const CATALOG_PATH = path.join(APP_DIR, 'public', 'shivti-catalog.json');
const OUT_PATH = path.join(APP_DIR, 'public', 'shivti-stories.json');
const AUDIT_OUT_PATH = path.join(APP_DIR, 'data', 'stories-audit-report.json');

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

// Broad regex to cast a wide net; the LLM strictly filters out non-stories
// and disambiguates generic names like "Rav Chaim" or "Rav Aharon".
const GEDOLIM_CANDIDATES = [
  { key: 'Chofetz Chaim', re: /(chofetz chaim|chafetz chaim|חפץ חיים|ח"ח|ח״ח)/i },
  { key: 'Chazon Ish', re: /(chazon ish|חזון איש|חזו['״]?א)/i },
  { key: 'Rav Moshe Feinstein', re: /(rav moshe|reb moshe|משה פיינשטיין|ר['׳]?\s*משה\b|רב משה\b)/i },
  { key: 'Rav Chaim', re: /(reb chaim|rav chaim|r\.?\s*chaim|ר['׳]?\s*חיים|רב חיים|רבי חיים|חיים קנייבסקי|חיים שמואלביץ|חיים עוזר|חיים וולוז)/i },
  { key: 'Brisker Rav', re: /(brisker rav|בריסקער רב|בריסקר רב|ר['׳]?\s*וועלוועל|ר['׳]?\s*וולוול)/i },
  { key: 'Rav Shach', re: /(rav shach|reb shach|הרב שך|ר['׳]?\s*שך|רב שך)/i },
  { key: 'Steipler', re: /(steipler|סטייפלר|סטייפלער)/i },
  { key: 'Rav Aharon', re: /(rav aharon|reb aharon|אהרן קוטלר|ר['׳]?\s*אהרן|רב אהרן|אהרן לייב|שטיינמן|שטינמן)/i },
  { key: 'Rav Elya Lopian', re: /(elya lopian|אלי['׳]?\s*לופיאן|אליהו לופיאן)/i },
  { key: 'Rav Elyashiv', re: /(elyashiv|אלישיב)/i },
  { key: 'Rav Yisrael Salanter', re: /(yisrael salanter|ישראל סלנטר|ישראל מסלנט|ר['׳]?\s*ישראל סלנטר)/i },
  { key: 'Rav Dessler', re: /(rav dessler|reb dessler|דסלר|דעסלער)/i },
  { key: 'Rav Pam', re: /(rav pam|reb pam|רב פאם|ר['׳]?\s*פאם)/i },
  { key: 'Rav Hutner', re: /(rav hutner|הוטנר|פחד יצחק)/i },
  { key: 'Rav Yaakov Kamenetsky', re: /(yaakov kamenetsky|יעקב קמנצקי|ר['׳]?\s*יעקב\b)/i },
  { key: 'Vilna Gaon', re: /(vilna gaon|\bthe gra\b|הגר['״]?א|הגרא|גר['״]?א|וילנאי גאון|הגאון מוילנא)/i },
  { key: 'Baal Shem Tov', re: /(baal shem tov|בעל שם טוב|בעש['״]?ט)/i },
  { key: 'Rabbi Akiva', re: /(rabbi akiva|rebbi akiva|רבי עקיבא|ר['׳]?\s*עקיבא)/i },
  { key: 'Hillel', re: /(\bhillel\b|הלל הזקן)/i },
  { key: 'Rambam', re: /(rambam|maimonides|רמב["״]?ם)/i },
  { key: 'Rav Wolbe', re: /(rav wolbe|reb wolbe|רב וולבה|ר['׳]?\s*וולבה|וולבא)/i },
  { key: 'Rav Miller', re: /(avigdor miller|אביגדור מילר)/i },
  { key: 'Rav Shlomo Zalman', re: /(shlomo zalman|שלמה זלמן|אוירבך|אויערבך)/i },
  { key: 'Alter of Slabodka', re: /(alter of slabodka|סלבודקה|סלבודקא|אלטער)/i },
  { key: 'Alter of Kelm', re: /(alter of kelm|קעלם|כלם)/i },
  { key: 'Kotzker Rebbe', re: /(kotzker|קאצקער|קוצק)/i },
  { key: 'Reb Elchonon', re: /(elchonon|אלחנן וסרמן|אלחנן ווסרמן)/i },
  { key: 'Reb Yerucham', re: /(reb yerucham|rav yerucham|ר['׳]?\s*ירוחם|רב ירוחם)/i },
  { key: 'Rav Schwab', re: /(rav schwab|רב שוואב|שוואב)/i },
];

const STORY_CUE_RE =
  /(story|maaseh|מעשה|once|one time|walked|came to|came over|went to|went over|asked|told|said to|happened|remember|saw the|saw him|used to|when he was|passed away|levaya|funeral|letter|answered|replied|peeking|peeked|sitting|holding|ran back|cried|smiled|laughed|knocked|door|bus|boat|train|doctor|hospital|wedding|bar mitzvah|br[iy]s|shiva|fainted|slept|ate|drank|gave him|handed|paid|borrowed|lent|caught|met)/i;

const ALLOWED_MIDDOS = [
  'Emunah & Bitachon',
  'Shmiras Halashon',
  'Chesed & Giving',
  'Torah Learning',
  'Tefillah',
  'Middos & Humility',
  'Kavod & Respect',
  'Teshuvah',
  'Simcha',
  'Chinuch & Family',
  'Truth & Integrity',
  'Leadership',
  'Avodas Hashem',
];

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

function paragraphBounds(words, pIdx, totalParas, durationSec) {
  if (Array.isArray(words) && words.length > 0) {
    let start = Infinity;
    let end = 0;
    for (const w of words) {
      if (w.paragraphIndex === pIdx) {
        if (w.start < start) start = w.start;
        if (w.end > end) end = w.end;
      }
    }
    if (Number.isFinite(start) && end > start) {
      return { startSec: Math.round(start), endSec: Math.round(end), estimated: false };
    }
  }
  const estTotal = durationSec > 0 ? durationSec : totalParas * 40;
  const perPara = estTotal / Math.max(1, totalParas);
  return {
    startSec: Math.round(pIdx * perPara),
    endSec: Math.round((pIdx + 1) * perPara),
    estimated: true,
  };
}

function cleanText(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

async function auditCandidate(apiKey, cand) {
  const systemPrompt = `You are a strict auditor for a Torah audio library's "Gedolim & Stories" index.
Your job is to decide whether a transcript excerpt contains an ACTUAL STORY (maaseh, real-life incident, personal anecdote, or specific historical episode) about a Gadol — NOT merely mentioning the rabbi, quoting a vort/Torah thought/halacha/psak from them, listing them among other gedolim, or giving a bare biographical fact with no incident.

Return ONLY valid JSON:
{
  "isStory": true | false,
  "gadol": "Canonical unambiguous name of the Gadol the story is actually about",
  "headline": "Short crisp story title (4-9 words, English, e.g. 'Chazon Ish runs back for Kaddish')",
  "middah": "One of: ${ALLOWED_MIDDOS.join(' | ')}",
  "snippet": "Clean readable 1-3 sentence excerpt or concise summary of the actual story (start on a full word/sentence, max 280 chars, preserve exact facts — never invent details)",
  "reason": "Brief 1-sentence reason why this IS or IS NOT an actual story"
}

STRICT RULES for isStory:
- isStory = TRUE only when a specific event/incident/action/dialogue happens involving the Gadol (e.g., "One time the Chazon Ish was leaving...", "A man came to the Chofetz Chaim and asked...", "They once saw Rav Aharon...", "Rav Moshe walked into...").
- A famous Talmudic/classic maaseh told specifically about Rabbi Akiva or Hillel (e.g., Rabbi Akiva and the water wearing down the rock, Hillel and the convert on one foot, Rabbi Akiva's 40-year-old start) IS TRUE.
- isStory = FALSE if it only quotes a teaching/vort/sefer/halacha/psak ("The Chofetz Chaim writes...", "Rav Chaim says...", "The Baal Shem Tov explains b'o el hateiva...").
- isStory = FALSE if it only name-drops or praises gedolim in general ("like the Brisker Rav, Chazon Ish, Rav Shach...").
- isStory = FALSE if it is a bare biographical fact with no incident ("The Chazon Ish didn't have children", "Rav Chaim Ozer had one daughter who passed away").
- isStory = FALSE if the rabbi is only mentioned as the source who told a story about SOMEONE ELSE ("Rav X told a story about a butcher...") UNLESS the story is genuinely about a Gadol listed.
- isStory = FALSE if the transcript is too garbled/incomplete to tell what actually happened.

DISAMBIGUATION rules for "gadol":
- NEVER use bare "Rav Chaim"! Identify specifically from context: "Rav Chaim Kanievsky", "Rav Chaim Brisker", "Rav Chaim Shmuelevitz", "Rav Chaim Volozhiner", "Rav Chaim Ozer", "Rav Chaim Pinchas Scheinberg", etc. If genuinely ambiguous from context, pick the most likely ONLY if clearly indicated; otherwise set isStory=false if unclear.
- NEVER use bare "Rav Aharon"! Distinguish "Rav Aharon Kotler" vs "Rav Aharon Leib Shteinman" vs "Rav Aharon Feldman" etc.
- Use clean standard names: "Chofetz Chaim", "Chazon Ish", "Steipler", "Rav Moshe Feinstein", "Rav Shach", "Rav Elyashiv", "Rav Elya Lopian", "Brisker Rav", "Vilna Gaon", "Baal Shem Tov", "Rabbi Akiva", "Hillel", "Rambam", "Rav Yisrael Salanter", "Rav Dessler", "Rav Pam", "Rav Hutner", "Rav Wolbe", "Rav Yaakov Kamenetsky", "Rav Shlomo Zalman Auerbach", "Reb Elchonon Wasserman", "Reb Yerucham Levovitz", "Rav Schwab", "Rav Avigdor Miller", etc.`;

  const userPrompt = `Shiur: ${cand.title}
Rabbi: ${cand.rabbi}
Matched cue: ${cand.matchedKey}

[Previous paragraph context]
${cand.prevText || '(none)'}

[TARGET paragraph]
${cand.targetText}

[Next paragraph context]
${cand.nextText || '(none)'}`;

  const body = {
    model: 'gpt-4o-mini',
    temperature: 0,
    max_tokens: 350,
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
        const content = json?.choices?.[0]?.message?.content || '{}';
        return JSON.parse(content);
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

  const catalogMap = loadCatalogMap();
  const files = fs.readdirSync(TRANSCRIPTS_DIR)
    .filter((f) => f.endsWith('.json') && f !== 'index.json')
    .sort();

  const candidates = [];
  for (const fn of files) {
    const data = JSON.parse(fs.readFileSync(path.join(TRANSCRIPTS_DIR, fn), 'utf8'));
    const rid = data.recordingId || fn.replace(/\.json$/, '');
    if (data.status === 'excerpt') continue;
    const paras = Array.isArray(data.paragraphs) ? data.paragraphs : [];
    if (!paras.length) continue;

    const rec = catalogMap.get(rid) || {};
    const title = rec.title || data.title || rid;
    const rabbi = rec.rabbiName || 'Shivti';
    const durationTotal = Number(data.durationSeconds || rec.durationSeconds || 0);
    const words = Array.isArray(data.words) ? data.words : null;

    const seenKey = new Set();

    for (let i = 0; i < paras.length; i++) {
      const p = cleanText(paras[i]);
      const wordCount = p.split(/\s+/).filter(Boolean).length;
      if (wordCount < 22) continue;

      const matched = GEDOLIM_CANDIDATES.filter((g) => g.re.test(p));
      if (!matched.length) continue;

      // Require at least some story cue in target or neighboring paragraph
      const prevText = i > 0 ? cleanText(paras[i - 1]).slice(-500) : '';
      const nextText = i + 1 < paras.length ? cleanText(paras[i + 1]).slice(0, 500) : '';
      const hasCue = STORY_CUE_RE.test(p) || STORY_CUE_RE.test(prevText.slice(-200)) || STORY_CUE_RE.test(nextText.slice(0, 200));
      if (!hasCue && wordCount < 60) continue;

      // Dedupe same recording+paragraph bucket per matched gadol key
      const bucket = Math.floor(i / 2);
      const firstKey = matched[0].key;
      const dedupeKey = `${firstKey}:${bucket}`;
      if (seenKey.has(dedupeKey)) continue;
      seenKey.add(dedupeKey);

      const { startSec, endSec, estimated } = paragraphBounds(words, i, paras.length, durationTotal);
      const rawSpan = Math.max(0, endSec - startSec);
      const wordEst = Math.round(wordCount / 2.35);
      const storyDurationSec = Math.max(25, Math.min(rawSpan > 0 && rawSpan <= 600 ? rawSpan : wordEst, 600));

      candidates.push({
        rid,
        pIdx: i,
        title,
        rabbi,
        matchedKey: matched.map((m) => m.key).join(', '),
        prevText,
        targetText: p.slice(0, 1400),
        nextText,
        startSec,
        durationSec: storyDurationSec,
        isEstimatedTime: estimated,
      });
    }
  }

  console.log(`Found ${candidates.length} candidate paragraphs across ${files.length} transcripts. Auditing with gpt-4o-mini...`);

  const audited = await mapLimit(candidates, 12, async (cand, idx) => {
    const verdict = await auditCandidate(apiKey, cand);
    if ((idx + 1) % 30 === 0 || idx + 1 === candidates.length) {
      console.log(`  Audited ${idx + 1}/${candidates.length}`);
    }
    return { cand, verdict };
  });

  const accepted = [];
  const rejected = [];
  const seenStory = new Set();

  for (const { cand, verdict } of audited) {
    if (!verdict) continue;
    const isStory = verdict.isStory === true;
    const gadol = cleanText(verdict.gadol);
    const headline = cleanText(verdict.headline);
    const snippet = cleanText(verdict.snippet);
    const reason = cleanText(verdict.reason);
    const middah = ALLOWED_MIDDOS.includes(verdict.middah) ? verdict.middah : 'Avodas Hashem';

    if (!isStory || !gadol || !snippet || gadol === 'Rav Chaim' || gadol === 'Rav Aharon') {
      rejected.push({
        recordingId: cand.rid,
        title: cand.title,
        matchedKey: cand.matchedKey,
        gadol: gadol || cand.matchedKey,
        reason: reason || (gadol === 'Rav Chaim' || gadol === 'Rav Aharon' ? 'Ambiguous gadol identity' : 'Not an actual story'),
        excerpt: cand.targetText.slice(0, 180),
      });
      continue;
    }

    // Dedupe same gadol within 3 paragraphs in the same recording (same story continuing)
    const storyKey = `${cand.rid}:${gadol.toLowerCase()}:${Math.floor(cand.pIdx / 3)}`;
    if (seenStory.has(storyKey)) {
      rejected.push({
        recordingId: cand.rid,
        title: cand.title,
        matchedKey: cand.matchedKey,
        gadol,
        reason: 'Duplicate / continuation of adjacent story',
        excerpt: cand.targetText.slice(0, 140),
      });
      continue;
    }
    seenStory.add(storyKey);

    accepted.push({
      id: `${cand.rid}-${cand.pIdx}-${gadol.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      recordingId: cand.rid,
      title: cand.title,
      headline: headline || `${gadol} story`,
      rabbi: cand.rabbi,
      gadol,
      middah,
      startSec: cand.startSec,
      durationSec: cand.durationSec,
      isEstimatedTime: cand.isEstimatedTime,
      snippet,
    });
  }

  accepted.sort((a, b) => a.gadol.localeCompare(b.gadol) || a.durationSec - b.durationSec || a.recordingId.localeCompare(b.recordingId));

  const gadolCounts = {};
  const middahCounts = {};
  for (const s of accepted) {
    gadolCounts[s.gadol] = (gadolCounts[s.gadol] || 0) + 1;
    middahCounts[s.middah] = (middahCounts[s.middah] || 0) + 1;
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    totalStories: accepted.length,
    gadolCounts,
    middahCounts,
    stories: accepted,
  };

  fs.writeFileSync(OUT_PATH, JSON.stringify(payload, null, 0));
  fs.mkdirSync(path.dirname(AUDIT_OUT_PATH), { recursive: true });
  fs.writeFileSync(AUDIT_OUT_PATH, JSON.stringify({
    generatedAt: payload.generatedAt,
    totalCandidatesAudited: candidates.length,
    acceptedCount: accepted.length,
    rejectedCount: rejected.length,
    gadolCounts,
    middahCounts,
    sampleRejected: rejected.slice(0, 40),
  }, null, 2));

  console.log(`\nAUDIT COMPLETE:`);
  console.log(`  Candidates audited: ${candidates.length}`);
  console.log(`  Verified actual stories kept: ${accepted.length}`);
  console.log(`  Non-stories / ambiguous / dupes removed: ${rejected.length}`);
  console.log(`  Unique shiurim: ${new Set(accepted.map((s) => s.recordingId)).size}`);
  console.log('By gadol:', gadolCounts);
  console.log('By middah:', middahCounts);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
