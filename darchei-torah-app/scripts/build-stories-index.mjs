import fs from 'node:fs';
import path from 'node:path';

const APP_DIR = process.cwd();
const TRANSCRIPTS_DIR = path.join(APP_DIR, 'public', 'shivti-transcripts');
const CATALOG_PATH = path.join(APP_DIR, 'public', 'shivti-catalog.json');
const OUT_PATH = path.join(APP_DIR, 'public', 'shivti-stories.json');

const GEDOLIM = [
  { name: 'Chofetz Chaim', re: /(chofetz chaim|chafetz chaim|חפץ חיים)/i },
  { name: 'Rav Chaim', re: /(reb chaim|rav chaim|r\.?\s*chaim|ר['׳]?\s*חיים|רב חיים|רבי חיים)/i },
  { name: 'Chazon Ish', re: /(chazon ish|חזון איש|חזו['״]?א)/i },
  { name: 'Rav Moshe Feinstein', re: /(rav moshe|reb moshe|משה פיינשטיין)/i },
  { name: 'Rav Shach', re: /(rav shach|reb shach|הרב שך)/i },
  { name: 'Steipler', re: /(steipler|סטייפלר)/i },
  { name: 'Rav Aharon Kotler', re: /(rav aharon|reb aharon|אהרן קוטלר)/i },
  { name: 'Rav Elya Lopian', re: /(elya lopian|אלי['׳]?\s*לופיאן|אליהו לופיאן)/i },
  { name: 'Vilna Gaon', re: /(vilna gaon|\bthe gra\b|הגר['״]?א|הגרא|גר['״]?א)/i },
  { name: 'Baal Shem Tov', re: /(baal shem tov|בעל שם טוב|בעש['״]?ט)/i },
  { name: 'Rabbi Akiva', re: /(rabbi akiva|rebbi akiva|רבי עקיבא|ר['׳]?\s*עקיבא)/i },
  { name: 'Hillel', re: /(\bhillel\b|הלל הזקן)/i },
];

const STORY_CUE_RE =
  /(story|maaseh|מעשה|once|one time|walked|came to|asked|told|said to|happened|remember|heard|saw|student|talmid|bochur|rebbe|wife|daughter|son|neighbor|poor man|rich man|years ago|used to|when he was|passed away|funeral|levaya|letter|answered)/i;

const MIDDOS = [
  { name: 'Emunah & Bitachon', re: /(emunah|emuna|bitachon|bitochon|trust|faith|hashem|hashgacha|gam zu|everything is for|worried|afraid|אמונה|בטחון|ביטחון|השגחה)/i },
  { name: 'Shmiras Halashon', re: /(lashon hara|loshon hora|gossip|speak|speech|words|silence|insult|embarrass|לשון הרע|דיבור|שמירת הלשון)/i },
  { name: 'Chesed & Giving', re: /(chesed|chessed|tzedaka|charity|money|poor|help|kindness|hospitality|guest|hungry|חסד|צדקה|לעזור|הכנסת אורחים)/i },
  { name: 'Torah Learning', re: /(learn|learning|torah|gemara|sugya|daf|seder|chavrusa|hasmadah|yeshiva|sefer|talmud|לימוד|תורה|גמרא|ישיבה|שס)/i },
  { name: 'Tefillah', re: /(daven|tefillah|tefila|prayer|pray|shemoneh esrei|tehillim|kavanah|shul|תפילה|תפלה|להתפלל)/i },
  { name: 'Middos & Humility', re: /(humble|humility|anavah|anger|angry|calm|patience|arrogant|ego|jealous|forgive|middos|ענוה|ענווה|כעס|מידות|סבלנות)/i },
  { name: 'Kavod & Respect', re: /(kavod|respect|honor|dignity|derech eretz|parents|kibbud|כבוד|כיבוד)/i },
  { name: 'Teshuvah', re: /(teshuva|teshuvah|repent|forgive|change|regret|viduy|elul|yom kippur|תשובה|סליחה)/i },
  { name: 'Simcha', re: /(simcha|happy|joy|smile|cheerful|glad|שמחה|שמח)/i },
  { name: 'Chinuch & Family', re: /(child|children|kid|kids|son|daughter|father|mother|wife|husband|marriage|chinuch|school|חינוך|ילדים|אבא|אמא|שלום בית)/i },
  { name: 'Truth & Integrity', re: /(truth|emes|honest|lie|steal|return|lost|check|pay|debt|אמת|שקר|גזל|יושר)/i },
  { name: 'Leadership', re: /(leader|responsibility|achrayus|community|klal|rosh yeshiva|mashgiach|rabbi|מנהיג|אחריות|כלל)/i },
];

function classifyMiddah(text) {
  let best = 'Avodas Hashem';
  let bestScore = 0;
  for (const m of MIDDOS) {
    const matches = text.match(new RegExp(m.re.source, 'gi'));
    const count = matches ? matches.length : 0;
    if (count > bestScore) {
      bestScore = count;
      best = m.name;
    }
  }
  return best;
}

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

function makeSnippet(text, matchRe, maxLen = 360) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const m = clean.match(matchRe);
  if (!m || m.index === undefined) return clean.slice(0, maxLen).trimEnd() + '…';
  const start = Math.max(0, m.index - 80);
  const end = Math.min(clean.length, start + maxLen);
  return (start > 0 ? '…' : '') + clean.slice(start, end).trim() + (end < clean.length ? '…' : '');
}

const catalogMap = loadCatalogMap();
const files = fs.readdirSync(TRANSCRIPTS_DIR).filter((f) => f.endsWith('.json')).sort();
const stories = [];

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
    const p = String(paras[i] || '').trim();
    const wordCount = p.split(/\s+/).filter(Boolean).length;
    if (wordCount < 25) continue;

    for (const g of GEDOLIM) {
      if (!g.re.test(p)) continue;
      const isNarrative = STORY_CUE_RE.test(p) || wordCount >= 75;
      if (!isNarrative) continue;

      // Avoid repeating the same gadol story in adjacent paragraphs unless it's clearly separated
      const bucket = Math.floor(i / 2);
      const dedupeKey = `${g.name}:${bucket}`;
      if (seenKey.has(dedupeKey)) continue;
      seenKey.add(dedupeKey);

      const { startSec, endSec, estimated } = paragraphBounds(words, i, paras.length, durationTotal);
      // Estimate story clip duration conservatively from word count when paragraph span is huge
      const rawSpan = Math.max(0, endSec - startSec);
      const wordEst = Math.round(wordCount / 2.35);
      const storyDurationSec = Math.max(25, Math.min(rawSpan > 0 && rawSpan <= 600 ? rawSpan : wordEst, 600));

      stories.push({
        id: `${rid}-${i}-${g.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        recordingId: rid,
        title,
        rabbi,
        gadol: g.name,
        middah: classifyMiddah(p),
        startSec,
        durationSec: storyDurationSec,
        isEstimatedTime: estimated,
        snippet: makeSnippet(p, g.re, 340),
      });
    }
  }
}

stories.sort((a, b) => a.gadol.localeCompare(b.gadol) || a.durationSec - b.durationSec || a.recordingId.localeCompare(b.recordingId));

const gadolCounts = {};
const middahCounts = {};
for (const s of stories) {
  gadolCounts[s.gadol] = (gadolCounts[s.gadol] || 0) + 1;
  middahCounts[s.middah] = (middahCounts[s.middah] || 0) + 1;
}

const payload = {
  generatedAt: new Date().toISOString(),
  totalStories: stories.length,
  gadolCounts,
  middahCounts,
  stories,
};

fs.writeFileSync(OUT_PATH, JSON.stringify(payload, null, 0));
console.log(`Wrote ${OUT_PATH}: ${stories.length} stories across ${new Set(stories.map((s) => s.recordingId)).size} shiurim`);
console.log('By gadol:', gadolCounts);
console.log('By middah:', middahCounts);
