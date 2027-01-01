import type { ShiurSourceRef } from '@/lib/shiur-insights';

const AUTHOR_ALIASES: Array<[string, string[]]> = [
  ['rashi', ['rashi', 'רשי']],
  ['ramban', ['ramban', 'nachmanides', 'רמבן']],
  ['rambam', ['rambam', 'maimonides', 'mishneh torah', 'רמבם', 'משנה תורה']],
  ['shulchan arukh', ['shulchan arukh', 'shulchan aruch', 'שולחן ערוך', 'שוע']],
  ['tosafot', ['tosafot', 'tosafos', 'תוספות']],
  ['tur', ['tur', 'טור']],
  ['aruch hashulchan', ['aruch hashulchan', 'ערוך השולחן']],
  ['mishnah berurah', ['mishnah berurah', 'mishna berura', 'משנה ברורה']],
  ['ibn ezra', ['ibn ezra', 'אבן עזרא']],
  ['sforno', ['sforno', 'ספורנו']],
  ['ohr hachaim', ['ohr hachaim', 'or hachaim', 'אור החיים']],
  ['kli yakar', ['kli yakar', 'כלי יקר']],
  ['maharsha', ['maharsha', 'מהרשא']],
  ['maharal', ['maharal', 'מהרל']],
  ['ritva', ['ritva', 'ריטבא']],
  ['ran', ['ran', 'רן']],
  ['rashba', ['rashba', 'רשבא']],
  ['rosh', ['rosh', 'ראש']],
  ['rif', ['rif', 'ריף']],
  ['rabbeinu bachya', ['rabbeinu bachya', 'rabbenu bachya', 'רבנו בחיי', 'רבינו בחיי']],
  ['rabbeinu yonah', ['rabbeinu yonah', 'rabbenu yonah', 'רבנו יונה', 'רבינו יונה']],
  ['netivot', ['netivot', 'nesivos', 'נתיבות']],
  ['ketzot', ['ketzot', 'ketzos', 'קצות']],
  ['chatam sofer', ['chatam sofer', 'chasam sofer', 'חתם סופר']],
  ['avot', ['pirkei avot', 'avot', 'avos', 'אבות', 'פרקי אבות']],
  ['midrash', ['midrash', 'מדרש']],
  ['zohar', ['zohar', 'זהר', 'זוהר']],
];

const WORK_ALIASES: Array<[string, string[]]> = [
  ['genesis', ['genesis', 'bereishit', 'bereishis', 'bereshit', 'בראשית']],
  ['exodus', ['exodus', 'shemot', 'shemos', 'shmot', 'שמות']],
  ['leviticus', ['leviticus', 'vayikra', 'ויקרא']],
  ['numbers', ['numbers', 'bamidbar', 'במדבר']],
  ['deuteronomy', ['deuteronomy', 'devarim', 'dvarim', 'דברים']],
  ['joshua', ['joshua', 'yehoshua', 'יהושע']],
  ['judges', ['judges', 'shoftim', 'שופטים']],
  ['samuel', ['samuel', 'shmuel', 'שמואל']],
  ['kings', ['kings', 'melachim', 'מלכים']],
  ['isaiah', ['isaiah', 'yeshayahu', 'ישעיה', 'ישעיהו']],
  ['jeremiah', ['jeremiah', 'yirmiyahu', 'ירמיה', 'ירמיהו']],
  ['ezekiel', ['ezekiel', 'yechezkel', 'יחזקאל']],
  ['psalms', ['psalms', 'tehillim', 'tehilim', 'תהלים', 'תהילים']],
  ['proverbs', ['proverbs', 'mishlei', 'משלי']],
  ['job', ['job', 'iyov', 'איוב']],
  ['song of songs', ['song of songs', 'shir hashirim', 'שיר השירים']],
  ['ecclesiastes', ['ecclesiastes', 'kohelet', 'koheles', 'קהלת']],
  ['esther', ['esther', 'esther', 'אסתר']],
  ['daniel', ['daniel', 'דניאל']],
  ['berakhot', ['berakhot', 'berachos', 'brachos', 'ברכות']],
  ['shabbat', ['shabbat', 'shabbos', 'שבת']],
  ['eruvin', ['eruvin', 'עירובין']],
  ['pesachim', ['pesachim', 'פסחים']],
  ['yoma', ['yoma', 'יומא']],
  ['sukkah', ['sukkah', 'succah', 'סוכה']],
  ['beitzah', ['beitzah', 'beitza', 'ביצה']],
  ['rosh hashanah', ['rosh hashanah', 'rosh hashana', 'ראש השנה']],
  ['taanit', ['taanit', 'taanis', 'תענית']],
  ['megillah', ['megillah', 'megilla', 'מגילה']],
  ['chagigah', ['chagigah', 'chagiga', 'חגיגה']],
  ['yevamot', ['yevamot', 'yevamos', 'יבמות']],
  ['ketubot', ['ketubot', 'kesubos', 'כתובות']],
  ['nedarim', ['nedarim', 'נדרים']],
  ['sotah', ['sotah', 'sota', 'סוטה']],
  ['gittin', ['gittin', 'gitin', 'גיטין']],
  ['kiddushin', ['kiddushin', 'kidushin', 'קידושין']],
  ['bava kamma', ['bava kamma', 'bava kama', 'בבא קמא']],
  ['bava metzia', ['bava metzia', 'בבא מציעא']],
  ['bava batra', ['bava batra', 'בבא בתרא']],
  ['sanhedrin', ['sanhedrin', 'סנהדרין']],
  ['makkot', ['makkot', 'makkos', 'מכות']],
  ['shevuot', ['shevuot', 'shevuos', 'שבועות']],
  ['avodah zarah', ['avodah zarah', 'avoda zara', 'עבודה זרה']],
  ['menachot', ['menachot', 'menachos', 'מנחות']],
  ['chullin', ['chullin', 'chulin', 'חולין']],
  ['niddah', ['niddah', 'nidda', 'נדה']],
  ['repentance', ['repentance', 'teshuvah', 'teshuva', 'תשובה']],
  ['human dispositions', ['human dispositions', 'deot', 'deos', 'דעות']],
  ['forbidden intercourse', ['forbidden intercourse', 'issurei biah', 'איסורי ביאה']],
  ['foundations of the torah', ['foundations of the torah', 'yesodei hatorah', 'יסודי התורה']],
  ['torah study', ['torah study', 'talmud torah', 'תלמוד תורה']],
  ['prayer', ['prayer', 'tefillah', 'tefila', 'תפילה', 'תפלה']],
  ['orach chayim', ['orach chayim', 'orach chaim', 'אורח חיים']],
  ['yoreh deah', ['yoreh deah', 'יורה דעה']],
  ['choshen mishpat', ['choshen mishpat', 'חושן משפט']],
  ['even haezer', ['even haezer', 'אבן העזר']],
];

function normText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u0591-\u05c7]/g, '') // strip niqqud
    .replace(/[\u05f3\u05f4'"״׳`’]/g, '') // strip gershayim/quotes
    .replace(/[^a-z0-9\u05d0-\u05ea:\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function includesTerm(haystack: string, term: string): boolean {
  if (!term) return false;
  if (/[\u05d0-\u05ea]/.test(term)) {
    return haystack.includes(term);
  }
  const padded = ` ${haystack} `;
  return padded.includes(` ${term} `);
}

function extractNumbers(text: string): string[] {
  const matches = text.match(/\b\d+[ab]?(?::\d+)?\b/g);
  return matches ? Array.from(new Set(matches)) : [];
}

function buildSourceMatchers(src: ShiurSourceRef) {
  const combined = normText(`${src.label} ${src.ref} ${src.heRef ?? ''}`);
  const authors: string[] = [];
  for (const [, aliases] of AUTHOR_ALIASES) {
    if (aliases.some((a) => includesTerm(combined, normText(a)))) {
      authors.push(...aliases.map(normText));
    }
  }
  const works: string[] = [];
  for (const [, aliases] of WORK_ALIASES) {
    if (aliases.some((a) => includesTerm(combined, normText(a)))) {
      works.push(...aliases.map(normText));
    }
  }
  const nums = extractNumbers(`${src.ref} ${src.label}`);
  const refsToTry = Array.from(
    new Set(
      [src.ref, src.label, src.heRef]
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .map(normText),
    ),
  );
  return {
    authors: Array.from(new Set(authors)),
    works: Array.from(new Set(works)),
    nums,
    refsToTry,
  };
}

function scoreParagraph(normPara: string, m: ReturnType<typeof buildSourceMatchers>): number {
  let score = 0;

  for (const full of m.refsToTry) {
    if (full.length >= 6 && normPara.includes(full)) {
      score += 20;
    }
  }

  const authorHit = m.authors.some((a) => includesTerm(normPara, a));
  const workHit = m.works.some((w) => includesTerm(normPara, w));
  if (authorHit) score += 5;
  if (workHit) score += 5;
  if (authorHit && workHit) score += 6;

  for (const num of m.nums) {
    if (num.includes(':')) {
      if (includesTerm(normPara, num)) score += 9;
      const [chap] = num.split(':');
      if (chap && includesTerm(normPara, chap)) score += 1;
    } else if (/[ab]$/.test(num)) {
      if (includesTerm(normPara, num)) score += 7;
      else if (includesTerm(normPara, num.slice(0, -1))) score += 2;
    } else if (num.length >= 2 || authorHit || workHit) {
      if (includesTerm(normPara, num)) score += 3;
    }
  }

  return score;
}

/**
 * Matches each source to the single best paragraph index in a list of paragraphs
 * (used for Written Shiur and untimed transcripts). Returns a Map from paragraph index
 * to the sources mentioned there.
 */
export function mapSourcesToParagraphs(
  sources: ShiurSourceRef[],
  paragraphs: string[],
): Map<number, ShiurSourceRef[]> {
  const map = new Map<number, ShiurSourceRef[]>();
  if (!sources.length || !paragraphs.length) return map;

  const normParas = paragraphs.map(normText);

  for (const src of sources) {
    const matcher = buildSourceMatchers(src);
    let bestIdx = -1;
    let bestScore = 0;

    for (let i = 0; i < normParas.length; i++) {
      const s = scoreParagraph(normParas[i], matcher);
      if (s > bestScore) {
        bestScore = s;
        bestIdx = i;
      }
    }

    // Require at least an author OR work match (score >= 5) so we never attach randomly.
    if (bestIdx >= 0 && bestScore >= 5) {
      const list = map.get(bestIdx) ?? [];
      list.push(src);
      map.set(bestIdx, list);
    }
  }

  return map;
}

/**
 * Maps each source to the timed transcript line whose span matches its `startSec`.
 */
export function mapSourcesToTimedLines(
  sources: ShiurSourceRef[],
  lineBounds: Array<{ start: number; end: number }>,
): Map<number, ShiurSourceRef[]> {
  const map = new Map<number, ShiurSourceRef[]>();
  if (!sources.length || !lineBounds.length) return map;

  for (const src of sources) {
    const t = src.startSec;
    if (typeof t !== 'number' || !Number.isFinite(t) || t < 0) continue;

    let target = 0;
    for (let i = 0; i < lineBounds.length; i++) {
      const b = lineBounds[i];
      if (t >= b.start - 1.5 && t <= b.end + 1.5) {
        target = i;
        break;
      }
      if (b.start <= t) {
        target = i;
      } else {
        break;
      }
    }

    const list = map.get(target) ?? [];
    list.push(src);
    map.set(target, list);
  }

  return map;
}
