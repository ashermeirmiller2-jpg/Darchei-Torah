import { clean, festivals, themes } from '@/lib/torah-topics';

export type TopicGroup = {
  id: string;
  title: string;
  subtitle: string;
  names: string[];
};

export const TOPIC_GROUPS: TopicGroup[] = [
  {
    id: 'middos-growth',
    title: 'Middos & Personal Growth',
    subtitle: 'Character, self-improvement, gratitude, and daily judgment',
    names: [
      'Middos',
      'Growth & Avodas Hashem',
      'Simcha',
      'Gratitude',
      'Kavod & Respect',
      'Judging Favorably',
      'Using Time Well',
      'Making Good Decisions',
    ],
  },
  {
    id: 'emunah-tefillah',
    title: 'Emunah, Tefillah & Teshuvah',
    subtitle: 'Faith, prayer, Elul, repentance, and redemption',
    names: [
      'Emunah & Bitachon',
      'Tefillah',
      'Teshuvah',
      'Elul',
      'Geulah & Galus',
    ],
  },
  {
    id: 'torah-halacha',
    title: 'Torah, Gemara & Halacha',
    subtitle: 'Learning, sugyos, Kiddushin, Shabbos, and practical law',
    names: [
      'Torah Learning',
      'Kiddushin',
      'Halacha',
      'Shabbos',
    ],
  },
  {
    id: 'bein-adam',
    title: 'Bein Adam Lachaveiro & Community',
    subtitle: 'Kindness, speech, family, chinuch, and leadership',
    names: [
      'Ahavas Yisrael',
      'Chesed & Giving',
      'Speech & Lashon Hara',
      'Family & Chinuch',
      'Leadership & Responsibility',
    ],
  },
  {
    id: 'tanach-events',
    title: 'Tanach & Key Events',
    subtitle: 'Core episodes across Chumash, Mishkan, and Yosef',
    names: [
      'Matan Torah',
      'Yetzias Mitzrayim',
      'Mishkan & Mikdash',
      'Yosef & His Brothers',
    ],
  },
];

// Extra everyday & Yeshivish synonyms so "anything similar to the topic" matches reliably.
const EXTRA_SYNONYMS: Record<string, string[]> = {
  'Leadership & Responsibility': ['boss', 'manage', 'mentoring', 'role model', 'rabbi', 'manhig', 'achrayus'],
  'Making Good Decisions': ['choice', 'choices', 'choose', 'decide', 'advice', 'guidance', 'eitzah', 'wisdom', 'seichel'],
  'Using Time Well': ['time', 'schedule', 'productivity', 'focus', 'procrastinate', 'bitul zman', 'busy'],
  'Matan Torah': ['sinai', 'ten commandments', 'shavuos', 'giving the torah', 'kabbalas hatorah'],
  'Yetzias Mitzrayim': ['exodus', 'egypt', 'pharaoh', 'plagues', 'makkos', 'splitting the sea', 'red sea', 'freedom', 'pesach'],
  'Mishkan & Mikdash': ['temple', 'tabernacle', 'sacrifices', 'korban', 'beis hamikdash', 'sanctuary', 'menorah'],
  'Yosef & His Brothers': ['joseph', 'brothers', 'selling yosef', 'dreams', 'yaakov', 'yehuda', 'binyamin', 'sibling', 'forgiveness'],
  'Elul': ['selichos', 'teshuvah month', 'ani ldodi', 'shofar', 'yamim noraim', 'high holidays'],
  'Kavod & Respect': ['respect', 'honor', 'dignity', 'manners', 'derech eretz', 'kovod'],
  'Judging Favorably': ['judge', 'benefit of the doubt', 'dont judge', 'criticism', 'dan lekaf zechus'],
  'Emunah & Bitachon': ['trust', 'faith', 'belief', 'worry', 'anxiety', 'hashgacha', 'providence', 'destiny', 'bitochon', 'emuna', 'god', 'hashem'],
  'Tefillah': ['prayer', 'praying', 'pray', 'daven', 'davening', 'siddur', 'shema', 'amidah', 'bracha', 'beracha', 'kavanah'],
  'Torah Learning': ['study', 'learn', 'gemara', 'talmud', 'yeshiva', 'daf', 'chavrusa', 'sugya', 'shiur', 'torah', 'hasmada', 'ameilus'],
  'Middos': ['character', 'personality', 'anger', 'temper', 'humble', 'humility', 'anavah', 'gaavah', 'pride', 'ego', 'envy', 'jealous', 'patience', 'calm'],
  'Chesed & Giving': ['kindness', 'charity', 'money', 'donate', 'help', 'helping', 'giving', 'tzedaka', 'volunteer', 'chesed', 'chessed', 'generous'],
  'Gratitude': ['thank', 'thanks', 'thankful', 'appreciate', 'appreciation', 'grateful', 'hakaras hatov', 'bentching'],
  'Teshuvah': ['repent', 'repentance', 'forgive', 'forgiveness', 'change', 'return', 'sorry', 'sin', 'aveirah', 'kappara', 'teshuva'],
  'Shabbos': ['sabbath', 'shabbat', 'shabbes', 'friday night', 'kiddush', 'havdalah', 'cholent', 'rest', 'melacha', 'muktzah'],
  'Halacha': ['law', 'jewish law', 'rules', 'ruling', 'psak', 'shulchan aruch', 'halakha', 'permitted', 'forbidden', 'mutar', 'assur'],
  'Speech & Lashon Hara': ['speech', 'talking', 'talk', 'words', 'gossip', 'slander', 'loshen hora', 'lashon', 'speak', 'silence', 'chofetz chaim'],
  'Family & Chinuch': ['family', 'kids', 'children', 'parent', 'parents', 'parenting', 'education', 'marriage', 'spouse', 'wife', 'husband', 'home', 'shalom bayis'],
  'Simcha': ['happy', 'happiness', 'joy', 'joyful', 'glad', 'cheerful', 'depression', 'sad', 'optimism', 'positive', 'simchah'],
  'Ahavas Yisrael': ['love', 'unity', 'fellow jew', 'peace', 'shalom', 'friendship', 'friend', 'machlokes', 'argument', 'sinas chinam', 'achdus'],
  'Growth & Avodas Hashem': ['growth', 'grow', 'improve', 'mussar', 'musar', 'spirituality', 'spiritual', 'purpose', 'meaning', 'goals', 'struggle', 'yetzer hara', 'discipline', 'habits', 'inspiration'],
  'Geulah & Galus': ['redemption', 'messiah', 'moshiach', 'mashiach', 'exile', 'galus', 'geula', 'end of days', 'hope', 'final redemption'],
  'Kiddushin': ['kidushin', 'marriage tractate', 'kinyan', 'betrothal', 'daf', 'maseches kiddushin', 'iyun'],
};

const EXTRA_HOLIDAY_SYNONYMS: Record<string, string[]> = {
  'Chanukah': ['hanuka', 'chanuka', 'menorah', 'dreidel', 'oil', 'miracle', 'lights', 'maccabees', 'kislev'],
  'Purim': ['esther', 'mordechai', 'haman', 'megillah', 'adar', 'mishloach manos', 'costume', 'drunk'],
  'Pesach': ['passover', 'seder', 'matzah', 'matza', 'chametz', 'chometz', 'haggadah', 'afikoman', 'nisan'],
  'Shavuot': ['shavuos', 'sinai', 'cheesecake', 'ruth', 'pentecost', 'sivan'],
  'Sukkot': ['sukkos', 'succos', 'lulav', 'esrog', 'etrog', 'sukkah', 'succah', 'ushpizin', 'tishrei'],
  'Rosh Hashanah': ['rosh hashana', 'new year', 'shofar', 'apple', 'honey', 'judgment', 'din', 'malchuyos'],
  'Yom Kippur': ['fast', 'atonement', 'kol nidrei', 'neilah', 'viduy', 'tishrei', 'forgiveness'],
  'Tisha B’Av': ['tisha bav', 'nine days', 'three weeks', 'kinos', 'mourning', 'destruction', 'fast', 'av'],
  'Lag BaOmer': ['lag bomer', 'rashbi', 'bonfire', 'meron', 'akiva', 'sefirah', 'omer'],
  'Tu Bishvat': ['tu bshvat', 'trees', 'fruits', 'new year for trees', 'shevat'],
  'Shemini Atzeret & Simchat Torah': ['simchas torah', 'hakafos', 'dancing', 'shemini atzeres', 'shmini atzeres'],
};

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  if (Math.abs(a.length - b.length) > 3) return 99;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

export type TopicMatch = {
  name: string;
  kind: 'topic' | 'holiday';
  score: number;
  matchedBy?: string;
};

function buildTerms(name: string, rawPipe: string, extras: string[] = []): string[] {
  const parts = [name, ...rawPipe.split('|'), ...extras];
  const out = new Set<string>();
  for (const p of parts) {
    const c = clean(p);
    if (c) out.add(c);
  }
  return Array.from(out);
}

function scoreTermMatch(queryClean: string, qTokens: string[], terms: string[]): { score: number; matchedBy?: string } {
  let best = 0;
  let matchedBy: string | undefined;

  for (const term of terms) {
    if (term === queryClean) {
      return { score: 100, matchedBy: term };
    }
    if (term.startsWith(queryClean) || queryClean.startsWith(term)) {
      const s = term.startsWith(queryClean) ? 72 : 62;
      if (s > best) {
        best = s;
        matchedBy = term;
      }
      continue;
    }
    if (queryClean.length >= 3 && term.includes(queryClean)) {
      if (58 > best) {
        best = 58;
        matchedBy = term;
      }
      continue;
    }

    const tWords = term.split(' ').filter((w) => w.length >= 2);
    for (const qt of qTokens) {
      if (qt.length < 3) continue;
      for (const tw of tWords) {
        if (qt === tw) {
          if (50 > best) {
            best = 50;
            matchedBy = term;
          }
        } else if (tw.startsWith(qt) || (qt.length >= 4 && qt.startsWith(tw))) {
          if (42 > best) {
            best = 42;
            matchedBy = term;
          }
        } else if (qt.length >= 4 && tw.length >= 4) {
          const dist = levenshtein(qt, tw);
          const maxAllowed = Math.max(qt.length, tw.length) >= 7 ? 2 : 1;
          if (dist <= maxAllowed) {
            const s = dist === 1 ? 38 : 28;
            if (s > best) {
              best = s;
              matchedBy = term;
            }
          }
        }
      }
    }
  }

  return { score: best, matchedBy };
}

/**
 * Fuzzy & synonym-aware search across all Shivti Topics and Holidays.
 * Works with English, Hebrew, transliterations, synonyms, and typos.
 */
export function matchTopicsFuzzy(rawQuery: string, limit = 8): TopicMatch[] {
  const queryClean = clean(rawQuery);
  if (queryClean.length < 2) return [];
  const qTokens = queryClean.split(' ').filter(Boolean);

  const hits: TopicMatch[] = [];

  for (const [name, pipe] of Object.entries(themes as Record<string, string>)) {
    const terms = buildTerms(name, pipe, EXTRA_SYNONYMS[name] || []);
    const { score, matchedBy } = scoreTermMatch(queryClean, qTokens, terms);
    if (score >= 28) {
      hits.push({ name, kind: 'topic', score, matchedBy });
    }
  }

  for (const [name, pipe] of Object.entries(festivals as Record<string, string>)) {
    const terms = buildTerms(name, pipe, EXTRA_HOLIDAY_SYNONYMS[name] || []);
    const { score, matchedBy } = scoreTermMatch(queryClean, qTokens, terms);
    if (score >= 28) {
      hits.push({ name, kind: 'holiday', score, matchedBy });
    }
  }

  hits.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return hits.slice(0, limit);
}

/**
 * Returns a Set of matching topic/holiday names for quick filtering in `/categories`.
 */
export function getMatchingTopicNames(rawQuery: string): Set<string> {
  const hits = matchTopicsFuzzy(rawQuery, 40);
  return new Set(hits.map((h) => h.name));
}

export function topicGroupForName(name: string): TopicGroup | undefined {
  return TOPIC_GROUPS.find((g) => g.names.includes(name));
}
