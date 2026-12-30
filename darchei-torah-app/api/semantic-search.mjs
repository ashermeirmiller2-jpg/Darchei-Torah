import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const MODEL = 'text-embedding-3-small';
const NVIDIA_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
const DIMENSIONS = 512;
const RRF_K = 60;
const TOP_K = 10;
const MAX_PER_SHIUR = 1;

// Calibrated from live 512d index (Dec 19 benchmark):
// noise max ~0.258, real/niche Torah queries >= 0.352.
const MIN_VEC_SCORE = 0.36;
const MIN_VEC_HIGH_SEMANTIC = 0.44;
const MIN_VEC_WITH_PHRASE = 0.22;
const RELATIVE_VEC_DROP = 0.12;
const HIGH_DF_RATIO = 0.30; // Terms in >30% of chunks get IDF weight ~0

let cachedSummariesByRec = null;
let cachedStructured = null;
const summaryResultCache = new Map();
const MAX_SUMMARY_CACHE = 500;
const CATALOG_TOTAL = 1446; // live catalog recordings, Dec 29 2026

const TITLE_TYPO_FIXES = new Map([
  ['הקדה לזמן חריף', 'הקדמה לזמן חורף'],
]);

const EDITORIAL_BRACKET_RE = /\[\s*[^\]\n]{2,90}\b(?:omitted|redacted|inaudible|unclear|crosstalk|unintelligible|aside|exchange|laughter|applause|silence|music|pause|personal details)\b[^\]\n]*\]/gi;

const SOURCE_CANON_REPLACEMENTS = [
  [/\brambam\b|\bרמב"?ם\b/gi, 'mishneh torah'],
  [/\bhilchos\b|\bhilchot\b|\bhilkhot\b|\blaws of\b|\bהלכות\b/gi, ''],
  [/\btalmud torah\b|\bתלמוד תורה\b/gi, 'torah study'],
  [/\bteshuvah\b|\bteshuva\b|\btshuva\b|\bתשובה\b/gi, 'repentance'],
  [/\bberachos\b|\bberachot\b|\bbrachos\b|\bbrachot\b|\bברכות\b/gi, 'berakhot'],
  [/\bshabbos\b|\bshabos\b|\bshabes\b|\bshabbes\b|\bshabbas\b|\bשבת\b/gi, 'shabbat'],
  [/\bbikiyus\b|\bbekius\b|\bbikius\b|\bbekiyos\b|\bבקיאות\b/gi, 'bekiyus'],
  [/\biyyun\b|\bb'?iyun\b|\bעיון\b/gi, 'iyun'],
  [/\bchazakah\b|\bחזקה\b/gi, 'chazaka'],
  [/\bקניין\b|\bקנין\b/gi, 'kinyan'],
  [/\bkidushin\b|\bקידושין\b|\bקדושין\b/gi, 'kiddushin'],
  [/\bkesuvos\b|\bketuvos\b|\bכתובות\b/gi, 'ketubot'],
  [/\byevamos\b|\bיבמות\b/gi, 'yevamot'],
  [/\bmakkos\b|\bמכות\b/gi, 'makkot'],
  [/\bbava kama\b|\bבבא קמא\b/gi, 'bava kamma'],
  [/\bbava basra\b|\bבבא בתרא\b/gi, 'bava batra'],
  [/\bbava metzi'?a\b|\bבבא מציעא\b/gi, 'bava metzia'],
  [/\bבבא\b/gi, 'bava'],
  [/\brosh hashana\b|\bראש השנה\b/gi, 'rosh hashanah'],
  [/\bsukkos\b|\bsuccos\b|\bsuccot\b|\bסוכות\b/gi, 'sukkot'],
  [/\bshavuos\b|\bשבועות\b/gi, 'shavuot'],
  [/\bmegila\b|\bמגילה\b/gi, 'megillah'],
  [/\bgitin\b|\bגיטין\b/gi, 'gittin'],
  [/\btaanis\b|\bתענית\b/gi, 'taanit'],
  [/\bbeitza\b|\bביצה\b/gi, 'beitzah'],
  [/\bchagiga\b|\bחגיגה\b/gi, 'chagigah'],
  [/\bavoda zara\b|\bעבודה זרה\b/gi, 'avodah zarah'],
  [/\bbereishis\b|\bbereshit\b|\bבראשית\b/gi, 'genesis'],
  [/\bshemos\b|\bshemot\b|\bשמות\b/gi, 'exodus'],
  [/\bvayikra\b|\bויקרא\b/gi, 'leviticus'],
  [/\bbamidbar\b|\bבמדבר\b/gi, 'numbers'],
  [/\bdevarim\b|\bדברים\b/gi, 'deuteronomy'],
  [/\bgemara\b|\bgemora\b|\bגמרא\b/gi, ''],
  [/\bchumash\b|\bחומש\b/gi, ''],
  [/\bsefer\b|\bספר\b/gi, ''],
];

const GADOL_PHRASES = [
  { canonical: 'Chofetz Chaim', aliases: ['chofetz chaim', 'chafetz chaim', 'חפץ חיים'] },
  { canonical: 'Baal Shem Tov', aliases: ['baal shem tov', 'בעל שם טוב'] },
  { canonical: 'Chazon Ish', aliases: ['chazon ish', 'חזון איש'] },
  { canonical: 'Rav Chaim', aliases: ['rav chaim', 'rabbi chaim', 'reb chaim', 'ר חיים', 'רב חיים'] },
  { canonical: 'Vilna Gaon', aliases: ['vilna gaon', 'the gra', 'גר"א', 'גרא'] },
  { canonical: 'Steipler', aliases: ['steipler', 'סטייפלר'] },
  { canonical: 'Rav Moshe', aliases: ['rav moshe feinstein', 'rav moshe'] },
  { canonical: 'Alter of Slabodka', aliases: ['alter of slabodka', 'alter of novardok', 'alter of kelm'] },
];

const MASECHTOT_NAMES = [
  'berakhot', 'shabbat', 'eruvin', 'pesachim', 'shekalim', 'yoma', 'sukkot', 'sukkah', 'beitzah',
  'rosh hashanah', 'taanit', 'megillah', 'moed katan', 'chagigah', 'yevamot', 'ketubot', 'nedarim',
  'nazir', 'sotah', 'gittin', 'kiddushin', 'bava kamma', 'bava metzia', 'bava batra', 'sanhedrin',
  'makkot', 'shavuot', 'shevuot', 'avodah zarah', 'horayot', 'zevachim', 'menachot', 'chullin',
  'bechorot', 'arachin', 'temurah', 'keritot', 'meilah', 'niddah', 'avot', 'pirkei avot',
];

function canonicalizeSourceText(str) {
  let s = normalizeHebrew(String(str || '')).toLowerCase();
  for (const [re, rep] of SOURCE_CANON_REPLACEMENTS) {
    s = s.replace(re, ` ${rep} `);
  }
  return s.replace(/[:.,;'"()[\]-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function loadStructuredLayers() {
  if (cachedStructured) return cachedStructured;
  const base = path.join(process.cwd(), 'public');
  const readJson = (name) => {
    try {
      const p = path.join(base, name);
      if (!fs.existsSync(p)) return null;
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {
      return null;
    }
  };
  const sourcesRaw = readJson('shivti-sources.json');
  const dafRaw = readJson('shivti-daf-index.json');
  const storiesRaw = readJson('shivti-stories.json');
  const chazaraRaw = readJson('shivti-chazara.json') || {};
  const lightRaw = readJson('shivti-light.json');

  const metaByRec = new Map();
  for (const item of lightRaw?.items || []) {
    if (item?.id) metaByRec.set(item.id, { rabbi: item.rabbi || '', category: item.category || 'Shmuzin', title: item.title || '' });
  }

  const sources = (sourcesRaw?.index || []).map((entry) => ({
    ref: entry.ref || '',
    label: entry.label || entry.ref || '',
    category: entry.category || 'Source',
    canon: canonicalizeSourceText(entry.ref || entry.label || ''),
    canonLabel: canonicalizeSourceText(entry.label || ''),
    shiurim: Array.isArray(entry.shiurim) ? entry.shiurim : [],
  }));

  const dafs = [];
  for (const [masechta, entries] of Object.entries(dafRaw?.byMasechta || {})) {
    const canonM = canonicalizeSourceText(masechta);
    const list = Array.isArray(entries) ? entries : Object.entries(entries || {});
    for (const pair of list) {
      const dafStr = String(pair?.[0] || '').toLowerCase();
      const links = Array.isArray(pair?.[1]) ? pair[1] : [];
      dafs.push({ masechta, canonM, daf: dafStr, links });
    }
  }

  const chazaraCitations = [];
  for (const [recId, cz] of Object.entries(chazaraRaw)) {
    const meta = metaByRec.get(recId) || { rabbi: '', category: 'Shmuzin', title: '' };
    const refs = Array.isArray(cz?.marehMekomos) ? cz.marehMekomos : [];
    for (const r of refs) {
      chazaraCitations.push({
        recordingId: recId,
        ref: r,
        canon: canonicalizeSourceText(r),
        rabbi: meta.rabbi,
        category: meta.category,
        title: cz?.title || meta.title,
        snippet: cz?.kasha ? `${r} — ${cz.kasha}` : `Cited in Chazara: ${r}`,
      });
    }
  }

  const stories = (storiesRaw?.stories || []).map((s) => ({
    ...s,
    normGadol: normalizeForMatch(s.gadol || ''),
    normMiddah: normalizeForMatch(s.middah || ''),
    normSnippet: normalizeForMatch(s.snippet || ''),
  }));

  cachedStructured = { sources, dafs, chazaraCitations, stories, metaByRec };
  return cachedStructured;
}

function detectGadolPhrases(rawQuery) {
  const normQ = ` ${normalizeForMatch(rawQuery)} `;
  const found = [];
  const stripTokens = new Set();
  for (const g of GADOL_PHRASES) {
    for (const a of g.aliases) {
      const na = normalizeForMatch(a);
      if (na && normQ.includes(` ${na} `)) {
        found.push(g);
        for (const t of na.split(' ')) {
          if (t.length > 1) stripTokens.add(t);
        }
        break;
      }
    }
  }
  return { found, stripTokens };
}

function findStructuredHits(rawQuery, topicQuery, explicitRabbiFilter, categoryFilter, seriesFilter, displayTitleMap) {
  const { sources, dafs, chazaraCitations } = loadStructuredLayers();
  const { stories } = loadStructuredLayers();
  const canonQ = canonicalizeSourceText(topicQuery || rawQuery);
  const normQ = normalizeForMatch(topicQuery || rawQuery);
  const hasRefNumbers = /\b\d+\s*[ab]?\b|\b\d+\s+\d+\b/.test(canonQ);
  const isStoryQuery = /\b(story|stories|maaseh|maiseh|anecdote|tale|מעשה|סיפור)\b/i.test(rawQuery);
  const { found: gadols } = detectGadolPhrases(rawQuery);

  const hits = [];
  const seenKey = new Set();

  const passesFilters = (rabbi, category, title) => {
    if (explicitRabbiFilter && !String(rabbi || '').toLowerCase().includes(explicitRabbiFilter)) return false;
    if (categoryFilter && !String(category || '').toLowerCase().includes(categoryFilter)) return false;
    if (seriesFilter) {
      const hay = `${category || ''} ${title || ''}`.toLowerCase();
      if (!hay.includes(seriesFilter)) return false;
    }
    return true;
  };

  const pushHit = (h) => {
    const key = h.recordingId;
    if (!key || seenKey.has(key)) return;
    if (!passesFilters(h.rabbi, h.category, h.title)) return;
    seenKey.add(key);
    hits.push(h);
  };

  // 1a. Exact Sefaria source matches (e.g. "Rambam Hilchos Talmud Torah 1:1")
  if (canonQ.length >= 4 && hasRefNumbers) {
    for (const s of sources) {
      const exact = s.canon === canonQ || s.canonLabel === canonQ || (canonQ.length >= 7 && (s.canon.includes(canonQ) || s.canonLabel.includes(canonQ)));
      if (!exact) continue;
      for (const sh of s.shiurim) {
        const cleanTitle = cleanDisplayTitle(displayTitleMap.get(sh.id) || sh.title, sh.rabbi);
        pushHit({
          recordingId: sh.id,
          title: cleanTitle,
          rabbi: sh.rabbi || '',
          category: 'Shmuzin',
          startSec: Number(sh.startSec) || 0,
          approxTime: false,
          snippet: `Verified Sefaria citation: ${s.label || s.ref}.`,
          score: 1.5,
          vecScore: null,
          kwScore: 100,
          phraseMatch: true,
          confidence: 'Strong',
          matchedTerms: [s.ref],
          matchReason: 'source',
          sourceBadge: 'Verified Citation',
        });
      }
    }
  }

  // 1b. Exact Masechta + Daf/Amud matches (e.g. "Berachos 10a", "Kiddushin 29b")
  const dafMatch = canonQ.match(/\b([a-z]+(?:\s+[a-z]+)?)\s+(\d{1,3})\s*([ab])\b/);
  if (dafMatch) {
    const qMasechta = dafMatch[1].trim();
    const qDaf = `${dafMatch[2]}${dafMatch[3]}`;
    const isKnownMasechta = MASECHTOT_NAMES.some((m) => m === qMasechta || qMasechta.endsWith(m));
    if (isKnownMasechta) {
      const targetCanon = `${qMasechta.replace(/^.*\b(berakhot|shabbat|eruvin|pesachim|shekalim|yoma|sukkot|sukkah|beitzah|rosh hashanah|taanit|megillah|moed katan|chagigah|yevamot|ketubot|nedarim|nazir|sotah|gittin|kiddushin|bava kamma|bava metzia|bava batra|sanhedrin|makkot|shavuot|shevuot|avodah zarah|horayot|zevachim|menachot|chullin|bechorot|arachin|temurah|keritot|meilah|niddah|avot)\b/, '$1')} ${qDaf}`;
      for (const d of dafs) {
        if ((d.canonM === qMasechta || qMasechta.endsWith(d.canonM)) && d.daf === qDaf) {
          for (const lk of d.links) {
            const cleanTitle = cleanDisplayTitle(displayTitleMap.get(lk.recordingId) || lk.title, lk.rabbi);
            pushHit({
              recordingId: lk.recordingId,
              title: cleanTitle,
              rabbi: lk.rabbi || '',
              category: lk.category || 'Shmuzin',
              startSec: Number(lk.startSec) || 0,
              approxTime: false,
              snippet: stripEditorialNotes(lk.snippet || `Daf Index match: ${d.masechta} ${d.daf}.`),
              score: 1.45,
              vecScore: null,
              kwScore: 95,
              phraseMatch: true,
              confidence: 'Strong',
              matchedTerms: [`${d.masechta} ${d.daf}`],
              matchReason: 'daf',
              sourceBadge: 'Daf Index',
            });
          }
        }
      }
      for (const cz of chazaraCitations) {
        if (cz.canon === targetCanon || cz.canon.includes(targetCanon)) {
          const cleanTitle = cleanDisplayTitle(displayTitleMap.get(cz.recordingId) || cz.title, cz.rabbi);
          pushHit({
            recordingId: cz.recordingId,
            title: cleanTitle,
            rabbi: cz.rabbi || '',
            category: cz.category || 'Shmuzin',
            startSec: 0,
            approxTime: false,
            snippet: stripEditorialNotes(cz.snippet),
            score: 1.4,
            vecScore: null,
            kwScore: 90,
            phraseMatch: true,
            confidence: 'Strong',
            matchedTerms: [cz.ref],
            matchReason: 'source',
            sourceBadge: 'Chazara Citation',
          });
        }
      }
    }
  }

  // 2. Federated verified stories (e.g. "story about the Chofetz Chaim")
  if (gadols.length > 0 || isStoryQuery) {
    const gadolNorms = new Set(gadols.map((g) => normalizeForMatch(g.canonical)));
    const qTokens = tokenizeNormalized(normQ, true).filter((t) => !['story', 'stories', 'maaseh', 'anecdote', 'tale'].includes(t));
    for (const s of stories) {
      let matched = false;
      if (gadolNorms.size > 0 && gadolNorms.has(s.normGadol)) {
        matched = true;
      } else if (isStoryQuery && qTokens.length > 0) {
        matched = qTokens.some((t) => s.normMiddah.includes(t) || s.normGadol.includes(t));
      }
      if (!matched) continue;
      const cleanTitle = cleanDisplayTitle(displayTitleMap.get(s.recordingId) || s.title, s.rabbi);
      pushHit({
        recordingId: s.recordingId,
        title: cleanTitle,
        rabbi: s.rabbi || '',
        category: 'Shmuzin',
        startSec: Number(s.startSec) || 0,
        approxTime: Boolean(s.isEstimatedTime),
        snippet: stripEditorialNotes(s.snippet || `${s.gadol} story (${s.middah}).`),
        score: 1.35,
        vecScore: null,
        kwScore: 85,
        phraseMatch: true,
        confidence: 'Strong',
        matchedTerms: [s.gadol, s.middah].filter(Boolean),
        matchReason: 'story',
        sourceBadge: `Verified Story · ${s.gadol}`,
      });
      if (hits.length >= 12) break;
    }
  }

  return hits;
}

function stripEditorialNotes(str) {
  return String(str || '')
    .replace(EDITORIAL_BRACKET_RE, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function loadSummaryLayer() {
  if (cachedSummariesByRec) return cachedSummariesByRec;
  const map = new Map();
  const base = path.join(process.cwd(), 'public');
  const readJson = (name) => {
    try {
      const p = path.join(base, name);
      if (!fs.existsSync(p)) return {};
      return JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch {
      return {};
    }
  };
  const summaries = readJson('shivti-summaries.json');
  const chazara = readJson('shivti-chazara.json');
  const chapters = readJson('shivti-chapters.json');
  const allIds = new Set([...Object.keys(summaries || {}), ...Object.keys(chazara || {}), ...Object.keys(chapters || {})]);
  for (const id of allIds) {
    const s = summaries?.[id] || {};
    const cz = chazara?.[id] || {};
    const chList = Array.isArray(chapters?.[id]) ? chapters[id] : [];
    const parts = [
      s.title || '',
      s.subtitle || '',
      cz.kasha || '',
      Array.isArray(cz.mehalech) ? cz.mehalech.join(' ') : '',
      cz.nafkaMina || '',
      chList.map((c) => c?.label || '').join(' '),
    ];
    map.set(id, {
      title: s.title || '',
      subtitle: s.subtitle || '',
      normText: normalizeForMatch(parts.join(' ')),
      chapters: chList,
    });
  }
  cachedSummariesByRec = map;
  return map;
}

const EN_STOP_WORDS = new Set([
  'the', 'a', 'an', 'of', 'to', 'in', 'is', 'are', 'was', 'were', 'been', 'being',
  'with', 'for', 'and', 'or', 'not', 'that', 'this', 'it', 'as', 'at', 'by', 'on',
  'from', 'he', 'she', 'we', 'you', 'they', 'what', 'when', 'where', 'why', 'how',
  'who', 'whom', 'whose', 'which', 'do', 'does', 'did', 'doing', 'can', 'could',
  'would', 'should', 'shall', 'will', 'about', 'into', 'after', 'before', 'near',
  'me', 'my', 'your', 'our', 'his', 'her', 'him', 'them', 'their', 'its', 'there',
  'here', 'out', 'off', 'down', 'back', 'up', 'just', 'more', 'some', 'very', 'also',
  'like', 'over', 'than', 'then', 'only', 'such', 'much', 'many', 'still', 'even',
  'have', 'has', 'had', 'all', 'any', 'but', 'no', 'yes', 'so', 'if', 'way', 'time',
  'get', 'got', 'going', 'make', 'made', 'good', 'best', 'one', 'two', 'say', 'says',
  'said', 'really', 'now', 'know', 'think', 'thing', 'things', 'because', 'very',
]);

// Raw Hebrew stop-words normalized via normalizeHebrew() at load time.
const HE_STOP_WORDS_RAW = [
  'אין', 'אלא', 'של', 'את', 'על', 'לא', 'הוא', 'זה', 'מה', 'כי', 'גם', 'רק', 'אם',
  'או', 'מן', 'בין', 'אחר', 'לפני', 'היא', 'הם', 'הן', 'אני', 'אתה', 'אנחנו', 'כל',
  'עוד', 'כבר', 'אז', 'שם', 'פה', 'זאת', 'אלה', 'אלו', 'כמו', 'אבל', 'עם', 'אל',
  'עד', 'בו', 'בה', 'לו', 'לה', 'יש', 'היה', 'להיות', 'יותר', 'מאד', 'פה',
];

function normalizeHebrew(str) {
  return String(str || '')
    // Strip nikud / cantillation marks
    .replace(/[\u0591-\u05C7]/gu, '')
    // Unify geresh / gershayim / curly quotes
    .replace(/[״”‟]/gu, '"')
    .replace(/[׳’‘]/gu, "'")
    // Unify final letters for matching (display text stays untouched)
    .replace(/ך/gu, 'כ')
    .replace(/ם/gu, 'מ')
    .replace(/ן/gu, 'נ')
    .replace(/ף/gu, 'פ')
    .replace(/ץ/gu, 'צ');
}

function normalizeForMatch(str) {
  return normalizeHebrew(str)
    .toLowerCase()
    .replace(/['"]/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
}

function isHebrewWord(word) {
  return /[\u0590-\u05FF]/u.test(word);
}

function phoneticNormalize(word) {
  if (!word || isHebrewWord(word)) return word;
  return word
    .toLowerCase()
    .replace(/sch/gu, 'sh')
    .replace(/ch|kh/gu, 'h')
    .replace(/tz|ts/gu, 's')
    .replace(/ei|ey|ai/gu, 'e')
    .replace(/([a-z])\1+/gu, '$1')
    .replace(/h$/u, '');
}

const HE_STOP_WORDS = new Set(HE_STOP_WORDS_RAW.map((w) => normalizeForMatch(w)));

function isStopWord(tok) {
  return !tok || tok.length <= 1 || EN_STOP_WORDS.has(tok) || HE_STOP_WORDS.has(tok);
}

function tokenizeNormalized(text, stripStops = true) {
  const norm = normalizeForMatch(text);
  if (!norm) return [];
  const raw = norm.split(' ');
  return stripStops ? raw.filter((t) => !isStopWord(t)) : raw.filter((t) => t.length > 1);
}

function levenshtein(a, b, maxDist) {
  if (Math.abs(a.length - b.length) > maxDist) return maxDist + 1;
  const m = a.length;
  const n = b.length;
  let prev = new Array(n + 1);
  let curr = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    let rowMin = curr[0];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < rowMin) rowMin = curr[j];
    }
    if (rowMin > maxDist) return maxDist + 1;
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

function cleanDisplayTitle(rawTitle, rabbi, category = '') {
  const orig = String(rawTitle || '').trim();
  const cat = String(category || '').trim();
  let t = orig;
  t = t.replace(/\.mp3$/i, '');
  if (TITLE_TYPO_FIXES.has(t)) t = TITLE_TYPO_FIXES.get(t);
  t = t.replace(/^Copy of\s+[A-Za-z0-9_-]*\s*/i, '');
  t = t.replace(/^R['’]?\s*Feldst(?:ei|ie)n\s*(?:Shmuz)?\s*[—–-]\s*/i, '');

  // Capture an explicit Parsha label from the raw title or category so it is never lost.
  const parshaMatch = orig.match(/\b(Par(?:shas|ashas|shat|ashat|sha)\s+[A-Za-z'’-]+(?:\s+[A-Za-z'’-]+)?)\b/i)
    || orig.match(/(פרשת\s+[\u0590-\u05FF"'׳״]+(?:\s+[\u0590-\u05FF"'׳״]+)?)/u);
  const catParsha = /^par(?:shas|ashas|shat|ashat|sha)\s+/i.test(cat) || /^פרשת\s+/u.test(cat) ? cat : '';
  const detectedPrefix = catParsha || (parshaMatch ? parshaMatch[1].trim() : '') || (cat && !/^shmuzin$/i.test(cat) ? cat : '');

  if (/^\d{4,}$/.test(t)) {
    const base = rabbi ? `${rabbi} Shiur` : 'Shivti Shiur';
    return detectedPrefix ? `${detectedPrefix} — ${base}` : base;
  }
  // Turn pure date/time/parsha header filenames into clean Parsha titles when possible.
  const dateHeader = t.match(/^(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Shabbos),\s+[A-Za-z]+\s+\d{1,2},\s+\d{4}(?:,\s*\d{1,2}:\d{2}\s*(?:AM|PM))?(?:\s*[—–-]\s*(.+))?$/i);
  if (dateHeader) {
    const rest = (dateHeader[1] || '').trim();
    const parshaPart = rest.split(/\s*[—–-]\s*/)[0]?.trim();
    if (parshaPart && !/^\d{1,2}\s+[A-Za-z']+\s+5\d{3}$/.test(parshaPart)) {
      return parshaPart;
    }
    const base = rabbi ? `${rabbi} Shiur` : 'Shivti Shiur';
    return detectedPrefix ? `${detectedPrefix} — ${base}` : base;
  }
  // Remove leading duplicate hyphen after Copy of strip
  t = t.replace(/^[-–—]\s*/, '').trim();
  // Strip trailing year/hebrew-date clutter if preceded by a clear title
  if (t.length > 90) t = t.slice(0, 88).trimEnd() + '…';
  if (!t) {
    const base = rabbi ? `${rabbi} Shiur` : 'Shivti Shiur';
    return detectedPrefix ? `${detectedPrefix} — ${base}` : base;
  }
  // Prefix with detected Parsha / specific category if the title doesn't already mention it.
  if (detectedPrefix) {
    const normT = normalizeForMatch(t);
    const normP = normalizeForMatch(detectedPrefix);
    const coreP = normP.replace(/^(?:parshas|parashas|parshat|parashat|parsha|פרשת)\s+/, '');
    if (coreP && coreP.length >= 2 && !normT.includes(coreP)) {
      t = `${detectedPrefix} — ${t}`;
    }
  }
  return t;
}

// Module-scope cache so warm Vercel invocations never re-read disk.
let cachedIndex = null;

function loadIndex() {
  if (cachedIndex) return cachedIndex;
  const cwd = process.cwd();
  const candidates = [
    path.join(cwd, 'data'),
    path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'data'),
  ];
  // Index v2 (993 transcripts, Dec 29 2026): brotli-compressed chunks +
  // int8 vectors, base64 text parts under data/search-index-parts/ (the
  // GitHub push path is UTF-8 only). Legacy index remains as fallback.
  const readParts = (dir, name) => {
    const partsDir = path.join(dir, 'search-index-parts');
    if (!fs.existsSync(partsDir)) return null;
    const parts = fs.readdirSync(partsDir).filter((f) => f.startsWith(name + '.part')).sort();
    if (!parts.length) return null;
    return Buffer.from(parts.map((f) => fs.readFileSync(path.join(partsDir, f), 'utf8')).join(''), 'base64');
  };
  const dataDir = candidates.find((dir) =>
    readParts(dir, 'search-chunks.json.br.b64') ||
    (fs.existsSync(path.join(dir, 'search-chunks.json')) && fs.existsSync(path.join(dir, 'search-vectors.bin')))
  );
  if (!dataDir) throw new Error('Search index files not found in data/.');
  let chunks; let vectors;
  const chunksBr = readParts(dataDir, 'search-chunks.json.br.b64');
  if (chunksBr) {
    chunks = JSON.parse(zlib.brotliDecompressSync(chunksBr).toString('utf8'));
    const i8 = zlib.brotliDecompressSync(readParts(dataDir, 'search-vectors.i8.br.b64'));
    vectors = new Float32Array(i8.length);
    for (let i = 0; i < i8.length; i++) vectors[i] = (i8[i] > 127 ? i8[i] - 256 : i8[i]) / 256;
  } else {
    chunks = JSON.parse(fs.readFileSync(path.join(dataDir, 'search-chunks.json'), 'utf8'));
    const rawBuf = fs.readFileSync(path.join(dataDir, 'search-vectors.bin'));
    const copy = rawBuf.buffer.slice(rawBuf.byteOffset, rawBuf.byteOffset + rawBuf.byteLength);
    vectors = new Float32Array(copy);
  }
  if (vectors.length !== chunks.length * DIMENSIONS) {
    throw new Error(`Vector size mismatch: got ${vectors.length}, expected ${chunks.length * DIMENSIONS}`);
  }

  const aliasesPath = path.join(dataDir, 'search-aliases.json');
  const aliasData = fs.existsSync(aliasesPath)
    ? JSON.parse(fs.readFileSync(aliasesPath, 'utf8'))
    : { rabbis: [], terms: {} };

  // Precompute normalized chunk text, token sets, document frequencies & corpus vocabulary.
  const normTexts = new Array(chunks.length);
  const tokenSets = new Array(chunks.length);
  const displayTitles = new Array(chunks.length);
  const displayTitleMap = new Map();
  const dfMap = new Map();
  const indexedRabbis = new Set();

  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    indexedRabbis.add(c.rabbi);
    displayTitles[i] = cleanDisplayTitle(c.title, c.rabbi, c.category);
    if (!displayTitleMap.has(c.recordingId)) displayTitleMap.set(c.recordingId, displayTitles[i]);
    const fullStr = `${c.rabbi} ${displayTitles[i]} ${c.category} ${c.text}`;
    normTexts[i] = normalizeForMatch(c.text);
    const toks = new Set(tokenizeNormalized(fullStr, true));
    tokenSets[i] = toks;
    for (const t of toks) {
      dfMap.set(t, (dfMap.get(t) || 0) + 1);
    }
  }

  // IDF map (terms appearing in >30% of chunks contribute 0).
  const N = chunks.length;
  const idfMap = new Map();
  const vocab = [];
  for (const [term, df] of dfMap.entries()) {
    const ratio = df / N;
    if (ratio > HIGH_DF_RATIO) {
      idfMap.set(term, 0);
    } else {
      idfMap.set(term, Math.log((N + 1) / (df + 1)) + 0.25);
    }
    if (term.length >= 4 && df >= 1) vocab.push(term);
  }

  // Build rabbi alias lookup (longest alias first so multi-word names match cleanly).
  const rabbiAliases = [];
  for (const r of aliasData.rabbis || []) {
    for (const a of r.aliases || []) {
      const norm = normalizeForMatch(a);
      if (norm) rabbiAliases.push({ rabbi: r.name, alias: norm, isIndexed: indexedRabbis.has(r.name) });
    }
  }
  rabbiAliases.sort((a, b) => b.alias.length - a.alias.length);

  // Build normalized term alias lookup (both direct and phonetic keys).
  const termAliases = new Map();
  const phoneticAliases = new Map();
  for (const [k, vals] of Object.entries(aliasData.terms || {})) {
    const nk = normalizeForMatch(k);
    const nVals = [...new Set([nk, ...(vals || []).map((v) => normalizeForMatch(v))].filter(Boolean))];
    termAliases.set(nk, nVals);
    const pk = phoneticNormalize(nk);
    if (pk) {
      const existing = phoneticAliases.get(pk) || [];
      phoneticAliases.set(pk, [...new Set([...existing, ...nVals])]);
    }
  }

  cachedIndex = {
    chunks,
    vectors,
    normTexts,
    tokenSets,
    displayTitles,
    displayTitleMap,
    transcribedCount: displayTitleMap.size,
    dfMap,
    idfMap,
    vocab,
    indexedRabbis: [...indexedRabbis].sort(),
    rabbiAliases,
    termAliases,
    phoneticAliases,
  };
  return cachedIndex;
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
    body: JSON.stringify({ model: MODEL, input: query, dimensions: DIMENSIONS }),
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

/** Detect an explicit rabbi name in the query using exact normalized alias matching (NEVER fuzzy). */
function detectRabbi(rawQuery, rabbiAliases) {
  const normQ = ` ${normalizeForMatch(rawQuery)} `;
  for (const entry of rabbiAliases) {
    const needle = ` ${entry.alias} `;
    if (normQ.includes(needle)) {
      const remaining = normQ.replace(needle, ' ').replace(/\s+/gu, ' ').trim();
      return { rabbi: entry.rabbi, isIndexed: entry.isIndexed, topicQuery: remaining };
    }
  }
  return null;
}

function shortLastNames(rabbis) {
  return rabbis.map((n) => n.split(/\s+/).at(-1) || n).join(', ');
}

function expandTerms(topicQuery, index) {
  const { found: gadols, stripTokens } = detectGadolPhrases(topicQuery);
  const rawTokens = tokenizeNormalized(topicQuery, true).filter((t) => !stripTokens.has(t));
  const groups = [];
  const didYouMeanSuggestions = [];
  const normTopic = normalizeForMatch(topicQuery);

  // Treat multi-word Gadol names as atomic phrase groups (never match bare "chaim").
  for (const g of gadols) {
    const forms = [...new Set(g.aliases.map((a) => normalizeForMatch(a)).filter(Boolean))];
    groups.push({ primary: normalizeForMatch(g.canonical), exact: forms, fuzzy: [] });
  }

  // Check multi-word phrase aliases (e.g. "mena lan" -> "מנלן")
  if (index.termAliases.has(normTopic) && !gadols.length) {
    const forms = index.termAliases.get(normTopic);
    groups.push({ primary: normTopic, exact: forms, fuzzy: [] });
  }

  for (const tok of rawTokens) {
    const exactSet = new Set([tok]);
    const direct = index.termAliases.get(tok);
    if (direct) direct.forEach((v) => exactSet.add(v));

    const pKey = phoneticNormalize(tok);
    const pHit = index.phoneticAliases.get(pKey);
    if (pHit) pHit.forEach((v) => exactSet.add(v));

    const exact = [...exactSet];
    const hasCorpusHit = exact.some((e) => (index.dfMap.get(e) || 0) > 0);
    const fuzzy = [];

    if (!hasCorpusHit) {
      // Problem 8: skip fuzzy matching for short Hebrew words (<4 letters)
      const isHeb = isHebrewWord(tok);
      // Never fuzzy-match Hebrew/Aramaic words under 5 letters (avoids מנלן->מנין, מיגו->מינו).
      const maxDist = isHeb ? (tok.length >= 5 ? 1 : 0) : tok.length >= 8 ? 2 : tok.length >= 5 ? 1 : 0;
      if (maxDist > 0) {
        let best = null;
        let bestDist = maxDist + 1;
        for (const cand of index.vocab) {
          if (isHebrewWord(cand) !== isHeb) continue;
          const d = levenshtein(tok, cand, maxDist);
          if (d <= maxDist) {
            fuzzy.push(cand);
            if (d < bestDist || (d === bestDist && (index.dfMap.get(cand) || 0) > (index.dfMap.get(best) || 0))) {
              bestDist = d;
              best = cand;
            }
          }
        }
        if (best) didYouMeanSuggestions.push({ from: tok, to: best });
      }
    }

    groups.push({ primary: tok, exact, fuzzy });
  }

  return { groups, didYouMeanSuggestions };
}

/** Build a snippet centered on the matched terms with ~1 sentence context on each side. */
function makeContextSnippet(text, matchTerms, maxChars = 320) {
  const clean = stripEditorialNotes(text);
  if (clean.length <= maxChars) return clean;
  const normClean = normalizeForMatch(clean);
  const ratio = clean.length / Math.max(1, normClean.length);

  let bestNormPos = -1;
  for (const term of matchTerms) {
    const nt = normalizeForMatch(term);
    if (!nt || nt.length < 2) continue;
    const idx = normClean.indexOf(nt);
    if (idx !== -1 && (bestNormPos === -1 || idx < bestNormPos)) {
      bestNormPos = idx;
    }
  }
  if (bestNormPos === -1) return clean.slice(0, maxChars).trimEnd() + '…';

  const approxPos = Math.floor(bestNormPos * ratio);
  let start = Math.max(0, approxPos - 110);
  if (start > 0) {
    const prevSent = clean.lastIndexOf('. ', approxPos - 1);
    if (prevSent !== -1 && approxPos - prevSent < 160) start = prevSent + 2;
    else {
      const prevSpace = clean.indexOf(' ', start);
      if (prevSpace !== -1 && prevSpace < approxPos) start = prevSpace + 1;
    }
  }
  let end = Math.min(clean.length, start + maxChars);
  if (end < clean.length) {
    const nextSent = clean.indexOf('. ', Math.max(approxPos, start + 140));
    if (nextSent !== -1 && nextSent - start <= maxChars + 60) end = nextSent + 1;
    else {
      const nextSpace = clean.lastIndexOf(' ', end);
      if (nextSpace > approxPos + 20) end = nextSpace;
    }
  }
  return `${start > 0 ? '…' : ''}${clean.slice(start, end).trim()}${end < clean.length ? '…' : ''}`;
}

function classifyConfidence(vecScore, idfScore, isPhrase) {
  if (isPhrase || vecScore >= 0.48 || (vecScore >= 0.40 && idfScore >= 2.5)) return 'Strong';
  if (vecScore >= 0.36 || idfScore >= 1.8) return 'Related';
  return 'Weak';
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const searchEvalLog = [];
const irrelevantAuditLog = [];
const MAX_EVAL_LOG = 200;
const MAX_IRRELEVANT_LOG = 500;

function recordSearchEval(query, hits, relevance, strength = []) {
  const graded = relevance.filter((v) => typeof v === 'boolean');
  const relevantCount = graded.filter(Boolean).length;
  const irrelevantCount = graded.length - relevantCount;
  const accuracyPct = graded.length ? Math.round((relevantCount / graded.length) * 100) : null;
  const items = hits.map((h, i) => ({
    recordingId: h.recordingId || '',
    title: String(h.title || '').slice(0, 80),
    rabbi: String(h.rabbi || '').slice(0, 50),
    startSec: Number(h.startSec) || 0,
    score: typeof h.score === 'number' ? h.score : null,
    relevant: typeof relevance[i] === 'boolean' ? relevance[i] : null,
    strength: typeof strength[i] === 'number' ? strength[i] : null,
    snippet: String(h.snippet || '').slice(0, 180),
  }));
  const entry = {
    ts: new Date().toISOString(),
    query,
    total: hits.length,
    relevantCount,
    irrelevantCount,
    accuracyPct,
    items,
  };
  searchEvalLog.push(entry);
  if (searchEvalLog.length > MAX_EVAL_LOG) searchEvalLog.shift();
  // Structured backend log captured automatically by Vercel Runtime Logs for accuracy analysis.
  console.log('[search-eval]', JSON.stringify(entry));

  // Explicitly mark down every hit rated NOT relevant so searches can be audited in bulk later.
  const flagged = items.filter((it) => it.relevant === false);
  if (flagged.length > 0) {
    const irrEntry = {
      ts: entry.ts,
      query,
      irrelevantCount: flagged.length,
      total: hits.length,
      irrelevantHits: flagged,
    };
    irrelevantAuditLog.push(irrEntry);
    if (irrelevantAuditLog.length > MAX_IRRELEVANT_LOG) irrelevantAuditLog.shift();
    console.log('[search-irrelevant]', JSON.stringify(irrEntry));
  }
  return { relevantCount, irrelevantCount, gradedCount: graded.length, accuracyPct };
}

async function summarizeHits(query, hits, apiKey) {
  const top = hits.slice(0, 12);
  const normQ = String(query || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const cacheKey = `${normQ}::${top.map((h) => `${h.recordingId}:${h.startSec}`).join(',')}`;
  if (summaryResultCache.has(cacheKey)) {
    return { ...summaryResultCache.get(cacheKey), cached: true };
  }
  const summaryLayer = loadSummaryLayer();
  const context = top
    .map((h, i) => {
      const sl = summaryLayer.get(h.recordingId);
      const metaHint = sl?.subtitle ? `\nShiur focus: ${sl.subtitle}` : '';
      return `[${i + 1}] ${h.rabbi} — "${h.title}" (${h.category}):${metaHint}\n${String(h.snippet || '').slice(0, 700)}`;
    })
    .join('\n\n');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  let res;
  try {
    res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: NVIDIA_MODEL,
        chat_template_kwargs: { enable_thinking: false },
        temperature: 0.2,
        max_tokens: 1700,
        messages: [
          {
            role: 'system',
            content:
              'You are a careful Torah library assistant. The user searched the shiur transcripts for a specific query. ' +
              'For EACH numbered transcript excerpt below:\n' +
              '1. Write a concise 1-to-2 sentence summary explaining HOW that excerpt connects to the user\'s search query and what the Rabbi says right at that moment.\n' +
              '2. Mark "relevant": true if this excerpt genuinely relates to or answers the user\'s search query, or false if it is only loosely/tangentially related.\n' +
              '3. Rate "strength" as an integer from 1 to 10 indicating how strongly this excerpt matches the query (10 = direct exact answer/discussion, 1 = unrelated/irrelevant).\n' +
              'Be direct and specific — never start with filler like "This excerpt discusses". ' +
              'Do NOT mix details across excerpts in the per-excerpt summaries and do NOT invent sources or quotes. Preserve Hebrew/Yeshivish terms naturally. ' +
              'ALSO write "overallSummary": one full, coherent summary (4-8 sentences) that puts ALL the relevant excerpts together and answers the user\'s search as one connected whole — e.g. for a story search, tell how it unfolds from beginning to end using what the excerpts say, in logical order, so everything makes sense together. ' +
              'Attribute differing views to their rabbi when excerpts disagree; skip irrelevant excerpts; do not invent anything not in the excerpts. Start directly with the substance — never with meta filler like "The search query", "These excerpts" or "Multiple shiurim discuss". ' +
              'Write the overallSummary in natural Yeshivish — the way a rebbe gives over a shiur in America: MOSTLY ENGLISH sentences (at least 70% English words), woven with Hebrew/Yiddish terms in Hebrew script where they belong. NEVER write full Hebrew sentences (e.g. ממש, בעצם, שווער, תירוץ, שטיקל, סוגיא, פשט, חידוש, ממילא, אדרבה), Torah names and concepts in Hebrew script, and shiur-style turns of phrase ("the shver is...", "the teretz is...", "mamash a gevaldige shtickel"). Sound like a real Yeshivish speaker, not a caricature, but lean in: most sentences should carry at least one Hebrew/Yiddish term or shiur-style turn, names of people/places/parshiyos in Hebrew script (יוסף, יעקב, מצרים, ויגש), and words like ממש, בעצם, ממילא, שווער, תירוץ, שטיקל, געוואלדיג woven in naturally. Keep it clear and readable. ' +
              'Respond with ONLY valid JSON in this exact shape: {"overallSummary":"...","items":[{"summary":"...","relevant":true,"strength":9},{"summary":"...","relevant":false,"strength":2}]} with one entry per excerpt in exact order.',
          },
          {
            role: 'user',
            content: `User's search query: "${query}"\n\nExcerpts (${top.length} total):\n${context}`,
          },
        ],
      }),
    });
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Summary API error (${res.status}): ${err.slice(0, 200)}`);
  }
  const data = await res.json();
  const raw = String(data?.choices?.[0]?.message?.content || '').trim();
  const jsonText = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    // Model sometimes breaks JSON with unescaped quotes in Hebrew/Yeshivish text.
    const grab = (re) => { const m = jsonText.match(re); return m ? m[1].replace(/\\"/g, '"').replace(/\\n/g, ' ') : ''; };
    const overall = grab(/"overallSummary"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    const sums = [...jsonText.matchAll(/"summary"\s*:\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\"/g, '"'));
    const rels = [...jsonText.matchAll(/"relevant"\s*:\s*(true|false)/g)].map((m) => m[1] === 'true');
    const strs = [...jsonText.matchAll(/"strength"\s*:\s*(\d+)/g)].map((m) => Number(m[1]));
    parsed = { overallSummary: overall, items: top.map((_, i) => ({ summary: sums[i] || '', relevant: rels[i] ?? null, strength: strs[i] ?? null })) };
  }

  let summaries;
  let relevance;
  let strength;
  if (Array.isArray(parsed?.items)) {
    summaries = top.map((_, i) => (typeof parsed.items[i]?.summary === 'string' ? parsed.items[i].summary.trim() : ''));
    relevance = top.map((_, i) => (typeof parsed.items[i]?.relevant === 'boolean' ? parsed.items[i].relevant : null));
    strength = top.map((_, i) => {
      const n = Number(parsed.items[i]?.strength);
      return Number.isFinite(n) ? Math.max(1, Math.min(10, Math.round(n))) : (relevance[i] === true ? 7 : relevance[i] === false ? 2 : null);
    });
  } else {
    const arr = Array.isArray(parsed?.summaries) ? parsed.summaries : Array.isArray(parsed) ? parsed : [];
    summaries = top.map((_, i) => (typeof arr[i] === 'string' ? arr[i].trim() : ''));
    relevance = top.map(() => null);
    strength = top.map(() => null);
  }

  const overallSummary = typeof parsed?.overallSummary === 'string' ? parsed.overallSummary.trim().replace(/[},\s]+$/, '') : '';
  const out = { summaries, relevance, strength, overallSummary, cached: false };
  if (summaryResultCache.size >= MAX_SUMMARY_CACHE) {
    const firstKey = summaryResultCache.keys().next().value;
    if (firstKey !== undefined) summaryResultCache.delete(firstKey);
  }
  summaryResultCache.set(cacheKey, { summaries, relevance, strength, overallSummary });
  return out;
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
      const { summaries, relevance, strength, overallSummary, cached } = await summarizeHits(query, hits, nvidiaKey);
      const stats = cached ? null : recordSearchEval(query, hits.slice(0, 12), relevance, strength);
      res.statusCode = 200;
      res.end(JSON.stringify({
        summaries,
        relevance,
        strength,
        overallSummary: overallSummary || '',
        cached: Boolean(cached),
        relevantCount: stats?.relevantCount,
        irrelevantCount: stats?.irrelevantCount,
        accuracyPct: stats?.accuracyPct,
        model: NVIDIA_MODEL,
      }));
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
  if (reqUrl.searchParams.get('stats') === '1') {
    res.setHeader('Cache-Control', 'no-store');
    const totalGraded = searchEvalLog.reduce((sum, e) => sum + e.total, 0);
    const totalRelevant = searchEvalLog.reduce((sum, e) => sum + e.relevantCount, 0);
    res.statusCode = 200;
    res.end(JSON.stringify({
      evaluations: searchEvalLog.length,
      totalGraded,
      totalRelevant,
      overallAccuracyPct: totalGraded ? Math.round((totalRelevant / totalGraded) * 100) : null,
      recent: searchEvalLog.slice(-25).reverse(),
    }));
    return;
  }
  const q = (reqUrl.searchParams.get('q') || '').trim().slice(0, 300);
  const explicitRabbiFilter = (reqUrl.searchParams.get('rabbi') || '').trim().toLowerCase();
  const categoryFilter = (reqUrl.searchParams.get('category') || '').trim().toLowerCase();
  const seriesFilter = (reqUrl.searchParams.get('series') || '').trim().toLowerCase();
  const offset = Math.max(0, Math.min(200, Number.parseInt(reqUrl.searchParams.get('offset') || '0', 10) || 0));
  const limit = Math.max(1, Math.min(25, Number.parseInt(reqUrl.searchParams.get('limit') || String(TOP_K), 10) || TOP_K));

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

  const { chunks, vectors, normTexts, tokenSets, displayTitles, displayTitleMap, transcribedCount, idfMap, indexedRabbis, rabbiAliases } = index;

  // Problem 7: Detect explicit rabbi in the query (exact normalized alias match, NEVER fuzzy).
  const detectedRabbi = detectRabbi(q, rabbiAliases);
  if (detectedRabbi && !detectedRabbi.isIndexed) {
    res.statusCode = 200;
    res.end(JSON.stringify({
      results: [],
      query: q,
      mode: 'rabbi-filter',
      notice: `No transcribed shiurim by ${detectedRabbi.rabbi} yet — transcript search currently covers ${shortLastNames(indexedRabbis)}.`,
      totalChunks: chunks.length,
    }));
    return;
  }

  const activeRabbi = detectedRabbi?.rabbi || '';
  const topicQuery = detectedRabbi ? detectedRabbi.topicQuery : q;

  // Federated structured intent router: exact Sefaria citations, Daf/Amud index, Chazara mareh mekomos, and verified Gadol stories.
  const structuredHits = findStructuredHits(
    q,
    topicQuery,
    explicitRabbiFilter || (activeRabbi ? activeRabbi.toLowerCase() : ''),
    categoryFilter,
    seriesFilter,
    displayTitleMap
  );
  const structuredRecIds = new Set(structuredHits.map((h) => h.recordingId));

  // Filter candidate chunks strictly on metadata (never snippet mentions).
  const candidateIndices = [];
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    if (activeRabbi && c.rabbi !== activeRabbi) continue;
    if (explicitRabbiFilter && !c.rabbi.toLowerCase().includes(explicitRabbiFilter)) continue;
    if (categoryFilter && !c.category.toLowerCase().includes(categoryFilter)) continue;
    if (seriesFilter) {
      const hay = `${c.category || ''} ${displayTitles[i] || ''} ${c.title || ''}`.toLowerCase();
      if (!hay.includes(seriesFilter)) continue;
    }
    candidateIndices.push(i);
  }

  if (!candidateIndices.length && !structuredHits.length) {
    res.statusCode = 200;
    res.end(JSON.stringify({ results: [], query: q, totalChunks: chunks.length, transcribedCount, catalogTotal: CATALOG_TOTAL, structuredCount: 0 }));
    return;
  }

  // Case: Rabbi-only query (e.g. "Kielson", "Rosenberg") -> return top distinct shiurim by that rabbi!
  if (activeRabbi && !topicQuery) {
    const seen = new Set();
    const results = [];
    for (const idx of candidateIndices) {
      const c = chunks[idx];
      if (seen.has(c.recordingId)) continue;
      seen.add(c.recordingId);
      results.push({
        recordingId: c.recordingId,
        title: displayTitles[idx],
        rabbi: c.rabbi,
        category: c.category,
        startSec: c.startSec,
        snippet: makeContextSnippet(c.text, []),
        score: 1,
        vecScore: null,
        kwScore: 0,
        phraseMatch: false,
        confidence: 'Related',
        matchedTerms: [],
        matchReason: 'rabbi',
      });
      if (results.length >= TOP_K) break;
    }
    res.statusCode = 200;
    res.end(JSON.stringify({
      results,
      query: q,
      mode: 'rabbi-filter',
      activeRabbi,
      transcribedCount,
      catalogTotal: CATALOG_TOTAL,
      structuredCount: 0,
      totalMatches: results.length,
      totalChunks: chunks.length,
    }));
    return;
  }

  // Problem 6 & 8: Normalize Hebrew/English, strip stop-words, expand transliteration aliases, fuzzy match non-rabbi terms.
  const { groups, didYouMeanSuggestions } = expandTerms(topicQuery, index);
  const normPhrase = normalizeForMatch(topicQuery);
  const strippedPhrase = tokenizeNormalized(topicQuery, true).join(' ');
  const isMultiWord = groups.length >= 2;
  const didYouMean = didYouMeanSuggestions.length
    ? topicQuery.replace(
        new RegExp(didYouMeanSuggestions.map((d) => d.from).join('|'), 'gi'),
        (m) => didYouMeanSuggestions.find((d) => d.from === normalizeForMatch(m))?.to || m,
      )
    : null;

  // Embed the topicQuery (without rabbi tokens so vector focuses strictly on topic!).
  const apiKey = process.env.OPENAI_API_KEY;
  let queryVec = null;
  let usedVectors = false;
  if (apiKey && topicQuery) {
    try {
      // Transliterated terms (menalan, migo) embed far from Hebrew chunks and
      // get vector-gated out; embed their Hebrew alias form instead.
      const embedText = groups.map((g) => g.exact.find((e) => /[\u0590-\u05FF]/.test(e)) || g.primary).join(' ') || topicQuery;
      queryVec = await embedQuery(embedText, apiKey);
      usedVectors = true;
    } catch (err) {
      console.warn('Semantic embed failed, falling back to keyword-only:', err instanceof Error ? err.message : err);
    }
  }

  // Vector scoring (cosine dot product)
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
      if (dot >= MIN_VEC_WITH_PHRASE) scored.push({ idx, score: dot });
    }
    scored.sort((a, b) => b.score - a.score || chunks[a.idx].recordingId.localeCompare(chunks[b.idx].recordingId) || chunks[a.idx].startSec - chunks[b.idx].startSec);
    vecRanked = scored;
  }

  // IDF-weighted keyword + phrase scoring
  const kwScores = new Map();
  const phraseMatches = new Set();
  const matchedTermsMap = new Map();
  const distinctiveHitSet = new Set();
  const kwScored = [];

  for (const idx of candidateIndices) {
    const tokens = tokenSets[idx];
    const nText = normTexts[idx];
    let idfSum = 0;
    const matched = [];
    let hasDistinctive = false;

    const isExactPhrase =
      (normPhrase.length >= 4 && nText.includes(normPhrase)) ||
      (strippedPhrase.length >= 5 && isMultiWord && nText.includes(strippedPhrase));

    if (isExactPhrase) {
      phraseMatches.add(idx);
      const phraseWords = normPhrase.split(' ').filter(Boolean).length;
      idfSum += phraseWords >= 3 ? 11 : 5.5;
      hasDistinctive = true;
    }

    for (const g of groups) {
      let groupMatched = false;
      let bestGroupIdf = 0;
      let hitForm = '';
      for (const form of g.exact) {
        if (tokens.has(form) || (form.includes(' ') && nText.includes(form))) {
          const w = idfMap.get(form) ?? 2.2;
          if (w > bestGroupIdf || !groupMatched) {
            bestGroupIdf = w;
            hitForm = form;
          }
          groupMatched = true;
        }
      }
      if (!groupMatched && g.fuzzy.length > 0) {
        for (const form of g.fuzzy) {
          if (tokens.has(form)) {
            const w = (idfMap.get(form) ?? 1.8) * 0.72; // Fuzzy ranked below exact
            if (w > bestGroupIdf) {
              bestGroupIdf = w;
              hitForm = form;
            }
            groupMatched = true;
          }
        }
      }
      if (groupMatched) {
        idfSum += bestGroupIdf;
        if (bestGroupIdf >= 2.6) {
          hasDistinctive = true;
          matched.push(hitForm);
        }
      }
    }

    if (hasDistinctive) distinctiveHitSet.add(idx);
    if (idfSum > 0) {
      kwScores.set(idx, idfSum);
      matchedTermsMap.set(idx, [...new Set(matched)]);
      kwScored.push({ idx, score: idfSum });
    }
  }
  kwScored.sort((a, b) => b.score - a.score || chunks[a.idx].recordingId.localeCompare(chunks[b.idx].recordingId) || chunks[a.idx].startSec - chunks[b.idx].startSec);

  // Reciprocal Rank Fusion + Problem 6 distinctive-term coverage gate
  const vecCutoff = Math.max(MIN_VEC_SCORE, bestVec - RELATIVE_VEC_DROP);
  const rrfScores = new Map();

  for (let r = 0; r < vecRanked.length; r++) {
    const idx = vecRanked[r].idx;
    const vs = vecScores.get(idx) ?? 0;
    const isPhrase = phraseMatches.has(idx);
    const hasDistinctive = distinctiveHitSet.has(idx);

    // Require either a distinctive term/phrase match OR strong semantic similarity (>= 0.50).
    // This eliminates Weak off-topic padding for nonsense/missing queries like xyzzy, מנלן, מיגו.
    if (!hasDistinctive && !isPhrase && vs < 0.40) continue;
    if (isMultiWord && groups.length > 0 && !hasDistinctive && vs < MIN_VEC_HIGH_SEMANTIC) continue;
    if (vs < vecCutoff && !isPhrase && !hasDistinctive) continue;

    let bonus = isPhrase ? (normPhrase.split(' ').filter(Boolean).length >= 3 ? 0.055 : 0.025) : 0;
    const normTitle = normalizeForMatch(displayTitles[idx]);
    const sl = loadSummaryLayer().get(chunks[idx].recordingId);
    const titleExact = (strippedPhrase.length >= 4 && normTitle.includes(strippedPhrase)) || (normPhrase.length >= 4 && normTitle.includes(normPhrase));
    if (titleExact) bonus += 0.032;
    else if (sl && strippedPhrase.length >= 4 && sl.normText.includes(strippedPhrase)) bonus += 0.016;
    if (hasDistinctive) bonus += Math.min(0.014, (kwScores.get(idx) || 0) * 0.0018);
    rrfScores.set(idx, (rrfScores.get(idx) || 0) + 1.6 / (RRF_K + r + 1) + bonus);
  }

  for (let r = 0; r < kwScored.length; r++) {
    const idx = kwScored[r].idx;
    const vs = vecScores.get(idx) ?? 0;
    const isPhrase = phraseMatches.has(idx);
    const hasDistinctive = distinctiveHitSet.has(idx);
    if (!hasDistinctive) continue;
    if (usedVectors && !isPhrase && vs < MIN_VEC_WITH_PHRASE) continue;
    rrfScores.set(idx, (rrfScores.get(idx) || 0) + 0.7 / (RRF_K + r + 1));
  }

  // Sort deterministically by final fused score & deduplicate (max MAX_PER_SHIUR per recordingId).
  const rankedAll = [...rrfScores.entries()].sort((a, b) =>
    b[1] - a[1] ||
    chunks[a[0]].recordingId.localeCompare(chunks[b[0]].recordingId) ||
    chunks[a[0]].startSec - chunks[b[0]].startSec
  );
  const topFusedScore = rankedAll[0]?.[1] || 0;
  const perShiur = new Map();
  const allDeduped = [];
  for (const entry of rankedAll) {
    const idx = entry[0];
    const score = entry[1];
    // Cut off weak padding below strong matches (unless exact phrase match).
    if (allDeduped.length >= 3 && topFusedScore >= 0.038 && score < topFusedScore * 0.42 && !phraseMatches.has(idx)) {
      continue;
    }
    const recId = chunks[idx].recordingId;
    if (structuredRecIds.has(recId)) continue;
    const count = perShiur.get(recId) || 0;
    if (count >= MAX_PER_SHIUR) continue;
    perShiur.set(recId, count + 1);
    allDeduped.push(entry);
    if (allDeduped.length + structuredHits.length >= 50) break;
  }

  const mappedVecResults = allDeduped.map(([idx, rrfScore]) => {
    const c = chunks[idx];
    const vs = vecScores.get(idx) ?? 0;
    const kw = kwScores.get(idx) ?? 0;
    const isPhrase = phraseMatches.has(idx);
    const matchedTerms = matchedTermsMap.get(idx) || [];
    const snippetTerms = isPhrase ? [topicQuery, ...matchedTerms] : matchedTerms;
    const matchReason = isPhrase ? 'phrase' : matchedTerms.length > 0 ? 'terms' : 'semantic';
    const normTitle = normalizeForMatch(displayTitles[idx]);
    const isTitleHit = (strippedPhrase.length >= 4 && normTitle.includes(strippedPhrase)) || (normPhrase.length >= 4 && normTitle.includes(normPhrase));
    const confidence = isTitleHit ? 'Strong' : classifyConfidence(vs, kw, isPhrase);
    return {
      recordingId: c.recordingId,
      title: displayTitles[idx],
      rabbi: c.rabbi,
      category: c.category,
      startSec: c.startSec,
      approxTime: Boolean(c.approxTime),
      snippet: makeContextSnippet(c.text, snippetTerms),
      score: Number(rrfScore.toFixed(6)),
      vecScore: usedVectors ? Number(vs.toFixed(4)) : null,
      kwScore: Number(kw.toFixed(2)),
      phraseMatch: isPhrase,
      confidence,
      matchedTerms,
      matchReason,
    };
  });

  const combinedAll = [...structuredHits, ...mappedVecResults];
  const totalMatches = combinedAll.length;
  const results = combinedAll.slice(offset, offset + limit);
  const hasMore = offset + results.length < totalMatches;

  // Server-side calibration log (Problem 9)
  if (results.length > 0) {
    console.log(
      `[semantic-search] q=${JSON.stringify(q)} rabbi=${activeRabbi || '-'} hits=${results.length} ` +
      `top_vec=${results[0].vecScore} top_kw=${results[0].kwScore} top_conf=${results[0].confidence}`
    );
  }

  let notice = '';
  if (!results.length && activeRabbi && topicQuery) {
    notice = `No passage about "${topicQuery}" in transcribed ${activeRabbi} shiurim.`;
  }

  res.statusCode = 200;
  res.end(JSON.stringify({
    results,
    query: q,
    topicQuery,
    offset,
    limit,
    totalMatches,
    hasMore,
    structuredCount: structuredHits.length,
    transcribedCount,
    catalogTotal: CATALOG_TOTAL,
    activeRabbi: activeRabbi || undefined,
    didYouMean: didYouMean && didYouMean.toLowerCase() !== topicQuery.toLowerCase() ? didYouMean : undefined,
    notice: notice || undefined,
    mode: usedVectors ? 'hybrid' : 'keyword',
    totalChunks: chunks.length,
  }));
}
