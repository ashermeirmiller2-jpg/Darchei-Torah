import fs from 'node:fs';
import path from 'node:path';

const APP_DIR = process.cwd();
const TRANSCRIPTS_DIR = path.join(APP_DIR, 'public', 'shivti-transcripts');
const CATALOG_PATH = path.join(APP_DIR, 'public', 'shivti-catalog.json');
const OUT_PATH = path.join(APP_DIR, 'public', 'shivti-daf-index.json');

const MASECHTOT = [
  { name: 'Kiddushin', re: /(kiddushin|kidushin|קידושין|קדושין)/i, defaultMax: 82 },
  { name: 'Berakhot', re: /(berakhot|berachos|brachos|ברכות)/i, defaultMax: 64 },
  { name: 'Shabbat', re: /(shabbat|shabbos|שבת)/i, defaultMax: 157 },
  { name: 'Pesachim', re: /(pesachim|פסחים)/i, defaultMax: 121 },
  { name: 'Yoma', re: /(yoma|יומא)/i, defaultMax: 88 },
  { name: 'Rosh Hashanah', re: /(rosh hashana|rosh hashanah|ראש השנה)/i, defaultMax: 35 },
  { name: 'Megillah', re: /(megillah|megila|מגילה)/i, defaultMax: 32 },
  { name: 'Gittin', re: /(gittin|gitin|גיטין)/i, defaultMax: 90 },
  { name: 'Ketubot', re: /(ketubot|kesubos|כתובות)/i, defaultMax: 112 },
  { name: 'Bava Kamma', re: /(bava kamma|bava kama|בבא קמא)/i, defaultMax: 119 },
  { name: 'Bava Metzia', re: /(bava metzia|בבא מציעא)/i, defaultMax: 119 },
  { name: 'Bava Batra', re: /(bava batra|בבא בתרא)/i, defaultMax: 176 },
  { name: 'Sanhedrin', re: /(sanhedrin|סנהדרין)/i, defaultMax: 113 },
  { name: 'Chullin', re: /(chullin|chulin|חולין)/i, defaultMax: 142 },
];

// Match English daf/amud like "3b", "daf 14a", "29 b", or "3 b"
const EN_DAF_RE = /\b(?:daf\s+)?(\d{1,3})\s*([ab])\b/gi;
const HE_AMUD_MAP = { 'א': 'a', 'ב': 'b', 'ע״א': 'a', 'ע״ב': 'b', 'ע"א': 'a', 'ע"ב': 'b' };
const HE_NUMS = {
  'ב': 2, 'ג': 3, 'ד': 4, 'ה': 5, 'ו': 6, 'ז': 7, 'ח': 8, 'ט': 9,
  'י': 10, 'יא': 11, 'יב': 12, 'יג': 13, 'יד': 14, 'טו': 15, 'טז': 16, 'יז': 17, 'יח': 18, 'יט': 19,
  'כ': 20, 'כא': 21, 'כב': 22, 'כג': 23, 'כד': 24, 'כה': 25, 'כו': 26, 'כז': 27, 'כח': 28, 'כט': 29,
  'ל': 30, 'לא': 31, 'לב': 32, 'לג': 33, 'לד': 34, 'לה': 35, 'לו': 36, 'לז': 37, 'לח': 38, 'לט': 39,
  'מ': 40, 'מא': 41, 'מב': 42, 'מג': 43, 'מד': 44, 'מה': 45, 'מו': 46, 'מז': 47, 'מח': 48, 'מט': 49,
  'נ': 50, 'נא': 51, 'נב': 52, 'נג': 53, 'נד': 54, 'נה': 55, 'נו': 56, 'נז': 57, 'נח': 58, 'נט': 59,
  'ס': 60, 'סא': 61, 'סב': 62, 'סג': 63, 'סד': 64, 'סה': 65, 'סו': 66, 'סז': 67, 'סח': 68, 'סט': 69,
  'ע': 70, 'עא': 71, 'עב': 72, 'עג': 73, 'עד': 74, 'עה': 75, 'עו': 76, 'עז': 77, 'עח': 78, 'עט': 79,
  'פ': 80, 'פא': 81, 'פב': 82,
};

function dafSortKey(daf) {
  const m = String(daf).match(/^(\d+)([ab])$/);
  if (!m) return 99999;
  return Number(m[1]) * 2 + (m[2] === 'b' ? 1 : 0);
}

function paragraphStartSec(words, pIdx, totalParas, durationTotal) {
  if (Array.isArray(words) && words.length > 0) {
    for (const w of words) {
      if (w.paragraphIndex === pIdx && Number.isFinite(w.start)) {
        return Math.round(w.start);
      }
    }
  }
  if (durationTotal > 0 && totalParas > 0) {
    return Math.round((pIdx / totalParas) * durationTotal);
  }
  return 0;
}

const catalogRaw = fs.existsSync(CATALOG_PATH) ? JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8')) : {};
const catalogRecs = catalogRaw?.home?.recordings || catalogRaw?.recordings || [];
const catalogMap = new Map(catalogRecs.map((r) => [r.id, r]));

// masechta -> daf -> Map<recordingId, entry>
const indexMap = new Map();
function addHit(masechta, daf, entry) {
  if (!indexMap.has(masechta)) indexMap.set(masechta, new Map());
  const dMap = indexMap.get(masechta);
  if (!dMap.has(daf)) dMap.set(daf, new Map());
  const rMap = dMap.get(daf);
  const existing = rMap.get(entry.recordingId);
  if (!existing || (existing.source === 'title' && entry.source === 'transcript')) {
    rMap.set(entry.recordingId, entry);
  }
}

// 1. Scan catalog recording titles & categories (captures all 325+ Kiddushin shiurim!)
for (const r of catalogRecs) {
  const dur = Number(r?.durationSeconds || 0);
  if (dur > 0 && dur < 15) continue;
  const hay = `${r.title || ''} ${r.category || ''} ${(r.categoryPath || []).map((c) => c?.name || '').join(' ')}`;
  for (const mas of MASECHTOT) {
    if (!mas.re.test(hay)) continue;
    const titleStr = String(r.title || '');
    for (const m of titleStr.matchAll(EN_DAF_RE)) {
      const num = Number(m[1]);
      if (num < 2 || num > mas.defaultMax) continue;
      const daf = `${num}${m[2].toLowerCase()}`;
      addHit(mas.name, daf, {
        recordingId: r.id,
        title: r.title || r.id,
        rabbi: r.rabbiName || 'Shivti',
        category: r.category || '',
        startSec: 0,
        source: 'title',
        snippet: '',
      });
    }
    // Check Hebrew daf pattern e.g. "דף י״ד ע״א" or "קידושין ג׳ ב"
    const heMatch = titleStr.match(/דף\s+([א-פ][א-ט״׳"]?)\s*(ע["״]?[אב]|[אב])?/);
    if (heMatch) {
      const cleaned = heMatch[1].replace(/[״׳"]/g, '');
      const num = HE_NUMS[cleaned];
      if (num && num >= 2 && num <= mas.defaultMax) {
        const amud = heMatch[2] ? HE_AMUD_MAP[heMatch[2].replace(/["״]/g, '״')] || 'a' : 'a';
        addHit(mas.name, `${num}${amud}`, {
          recordingId: r.id,
          title: r.title || r.id,
          rabbi: r.rabbiName || 'Shivti',
          category: r.category || '',
          startSec: 0,
          source: 'title',
          snippet: '',
        });
      }
    }
  }
}

// 2. Scan all 135 transcripts for timestamped Daf / Amud mentions
const files = fs.readdirSync(TRANSCRIPTS_DIR).filter((f) => f.endsWith('.json')).sort();
for (const fn of files) {
  const data = JSON.parse(fs.readFileSync(path.join(TRANSCRIPTS_DIR, fn), 'utf8'));
  const rid = data.recordingId || fn.replace(/\.json$/, '');
  if (data.status === 'excerpt') continue;
  const paras = Array.isArray(data.paragraphs) ? data.paragraphs : [];
  const rec = catalogMap.get(rid) || {};
  const title = rec.title || data.title || rid;
  const rabbi = rec.rabbiName || 'Shivti';
  const category = rec.category || '';
  const words = Array.isArray(data.words) ? data.words : null;
  const durTotal = Number(data.durationSeconds || rec.durationSeconds || 0);

  for (let i = 0; i < paras.length; i++) {
    const p = String(paras[i] || '');
    for (const mas of MASECHTOT) {
      if (!mas.re.test(p)) continue;
      for (const m of p.matchAll(EN_DAF_RE)) {
        const num = Number(m[1]);
        if (num < 2 || num > mas.defaultMax) continue;
        // Only treat as this masechta's daf if mentioned near the masechta name
        const idx = m.index ?? 0;
        const windowStr = p.slice(Math.max(0, idx - 80), Math.min(p.length, idx + 80));
        if (!mas.re.test(windowStr)) continue;
        const daf = `${num}${m[2].toLowerCase()}`;
        const startSec = paragraphStartSec(words, i, paras.length, durTotal);
        addHit(mas.name, daf, {
          recordingId: rid,
          title,
          rabbi,
          category,
          startSec,
          source: 'transcript',
          snippet: p.slice(Math.max(0, idx - 70), Math.min(p.length, idx + 150)).replace(/\s+/g, ' ').trim(),
        });
      }
    }
  }
}

// 3. Import all live-verified Gemara Daf/Amud refs from public/shivti-sources.json (exact timestamps!)
const SOURCES_PATH = path.join(APP_DIR, 'public', 'shivti-sources.json');
if (fs.existsSync(SOURCES_PATH)) {
  const sJson = JSON.parse(fs.readFileSync(SOURCES_PATH, 'utf8'));
  const byRec = sJson?.byRecording || {};
  for (const [rid, items] of Object.entries(byRec)) {
    if (!Array.isArray(items)) continue;
    const rec = catalogMap.get(rid) || {};
    const title = rec.title || rid;
    const rabbi = rec.rabbiName || 'Shivti';
    const category = rec.category || '';
    for (const it of items) {
      const refStr = String(it?.ref || '');
      const m = refStr.match(/^([A-Za-z ]+?)\s+(\d{1,3}[ab])$/);
      if (!m) continue;
      const masName = m[1].trim();
      const daf = m[2].toLowerCase();
      if (!MASECHTOT.some((x) => x.name.toLowerCase() === masName.toLowerCase())) continue;
      const canonicalMas = MASECHTOT.find((x) => x.name.toLowerCase() === masName.toLowerCase()).name;
      addHit(canonicalMas, daf, {
        recordingId: rid,
        title,
        rabbi,
        category,
        startSec: Number(it.startSec || 0),
        source: 'transcript',
        snippet: `Verified Sefaria citation: ${refStr}`,
      });
    }
  }
}

const byMasechta = {};
const masechtaCounts = {};
let totalDafs = 0;
let totalLinks = 0;

for (const mas of MASECHTOT) {
  const dMap = indexMap.get(mas.name);
  if (!dMap || !dMap.size) continue;
  const sortedDafs = [...dMap.keys()].sort((a, b) => dafSortKey(a) - dafSortKey(b));
  const out = {};
  let masLinks = 0;
  for (const daf of sortedDafs) {
    const list = [...dMap.get(daf).values()].sort((a, b) =>
      Number(b.source === 'transcript') - Number(a.source === 'transcript') ||
      a.rabbi.localeCompare(b.rabbi) ||
      a.title.localeCompare(b.title)
    );
    out[daf] = list;
    masLinks += list.length;
  }
  byMasechta[mas.name] = out;
  masechtaCounts[mas.name] = { dafs: sortedDafs.length, shiurLinks: masLinks };
  totalDafs += sortedDafs.length;
  totalLinks += masLinks;
}

fs.writeFileSync(OUT_PATH, JSON.stringify({
  generatedAt: new Date().toISOString(),
  totalDafs,
  totalLinks,
  masechtaCounts,
  byMasechta,
}));

console.log(`Wrote ${OUT_PATH}: ${totalDafs} daf/amud pages, ${totalLinks} shiur links`);
console.log('By masechta:', masechtaCounts);
