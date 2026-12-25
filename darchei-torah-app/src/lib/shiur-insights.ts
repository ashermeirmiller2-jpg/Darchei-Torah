export type ShiurSummary = { title: string; subtitle: string };
export type ShiurChazara = {
  title: string;
  kasha: string;
  marehMekomos: string[];
  mehalech: string[];
  nafkaMina: string;
};
export type ShiurRelatedItem = { id: string; sim: number; crossRabbi: boolean };
export type ShiurChapter = { startSec: number; label: string };
export type ShiurSourceRef = {
  label: string;
  ref: string;
  heRef?: string;
  url: string;
  category: string;
  startSec?: number;
};

type InsightsBundle = {
  summaries: Record<string, ShiurSummary>;
  chazara: Record<string, ShiurChazara>;
  related: Record<string, ShiurRelatedItem[]>;
  chapters: Record<string, ShiurChapter[]>;
};

type SourcesMapPayload = {
  byRecording?: Record<string, ShiurSourceRef[]>;
};

let cachedSources: Record<string, ShiurSourceRef[]> | null = null;
let pendingSources: Promise<Record<string, ShiurSourceRef[]>> | null = null;

export function loadShiurSourcesByRecording(): Promise<Record<string, ShiurSourceRef[]>> {
  if (typeof window === 'undefined') return Promise.resolve({});
  if (cachedSources) return Promise.resolve(cachedSources);
  if (pendingSources) return pendingSources;
  pendingSources = fetchJsonOrEmpty<SourcesMapPayload>('/shivti-sources.json').then((payload) => {
    cachedSources = payload?.byRecording || {};
    return cachedSources;
  });
  return pendingSources;
}

let cached: InsightsBundle | null = null;
let pending: Promise<InsightsBundle> | null = null;
let cachedSummaries: Record<string, ShiurSummary> | null = null;
let pendingSummaries: Promise<Record<string, ShiurSummary>> | null = null;
const summaryListeners = new Set<() => void>();

const empty: InsightsBundle = { summaries: {}, chazara: {}, related: {}, chapters: {} };

async function fetchJsonOrEmpty<T>(url: string): Promise<T> {
  try {
    const res = await fetch(url);
    if (!res.ok) return {} as T;
    return (await res.json()) as T;
  } catch {
    return {} as T;
  }
}

export function loadShiurSummaries(): Promise<Record<string, ShiurSummary>> {
  if (typeof window === 'undefined') return Promise.resolve({});
  if (cachedSummaries) return Promise.resolve(cachedSummaries);
  if (cached?.summaries && Object.keys(cached.summaries).length) {
    cachedSummaries = cached.summaries;
    return Promise.resolve(cachedSummaries);
  }
  if (pendingSummaries) return pendingSummaries;
  pendingSummaries = fetchJsonOrEmpty<Record<string, ShiurSummary>>('/shivti-summaries.json').then((summaries) => {
    cachedSummaries = summaries || {};
    summaryListeners.forEach((fn) => fn());
    return cachedSummaries;
  });
  return pendingSummaries;
}

export function getCachedShiurSummary(id?: string | null): ShiurSummary | null {
  if (!id) return null;
  const map = cachedSummaries || cached?.summaries;
  return map?.[id] || null;
}

export function subscribeShiurSummaries(listener: () => void): () => void {
  summaryListeners.add(listener);
  return () => {
    summaryListeners.delete(listener);
  };
}

export function loadShiurInsights(): Promise<InsightsBundle> {
  if (typeof window === 'undefined') return Promise.resolve(empty);
  if (cached) return Promise.resolve(cached);
  if (pending) return pending;
  pending = Promise.all([
    loadShiurSummaries(),
    fetchJsonOrEmpty<Record<string, ShiurChazara>>('/shivti-chazara.json'),
    fetchJsonOrEmpty<Record<string, ShiurRelatedItem[]>>('/shivti-related.json'),
    fetchJsonOrEmpty<Record<string, ShiurChapter[]>>('/shivti-chapters.json'),
  ]).then(([summaries, chazara, related, chapters]) => {
    cached = {
      summaries: summaries || {},
      chazara: chazara || {},
      related: related || {},
      chapters: chapters || {},
    };
    return cached;
  });
  return pending;
}

export function getCachedInsights(): InsightsBundle | null {
  return cached;
}

export function formatChapterTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
    : `${m}:${String(rem).padStart(2, '0')}`;
}

const GEMARA_PATTERN = /\b(kiddushin|kidushin|bava\s+(?:kamma|kama|metzia|metziah|batra|basra)|bava\b|gemara|gemora|daf\s+\d|masech(?:es|et|ta)|chabura|iyun|iyyun|bikiyus|bekiyus|bekius|b'iyun|berakhot|berachos|brachos|pesachim|sukkah|gittin|ketubot|kesubos|yevamot|yevamos|sanhedrin|makkot|makkos|megillah|taanit|taanis|chagigah|beitzah|eruvin|yoma|shekalim|nedarim|nazir|sotah|avodah\s+zarah|horayot|zevachim|menachot|chullin|bechorot|arachin|temurah|keritot|meilah|niddah|sugya|sugyos|קידושין|בבא|גמרא|דף|עיון|בקיאות|סוגיא)\b/i;
const NON_GEMARA_SERIES_PATTERN = /\b(shmuess|shmuzin|parsha|parashas|parshas|holiday|chanukah|purim|pesach\s+inspiration|mussar|story|stories)\b/i;

export function isGemaraShiur(recording?: { title?: string | null; category?: string | null; description?: string | null } | null): boolean {
  if (!recording) return false;
  const primary = `${recording.category || ''} ${recording.title || ''}`;
  if (GEMARA_PATTERN.test(primary)) return true;
  if (NON_GEMARA_SERIES_PATTERN.test(recording.category || '')) return false;
  return GEMARA_PATTERN.test(recording.description || '');
}

export type LomdusRole = 'Gemara Pshat' | 'Rishonim' | 'Kasha / Terutz' | 'Lamdanut / Chakira' | 'Halacha L\'Maaseh' | 'Maaseh / Story' | 'Overview';

export function classifyLomdusRole(label: string): LomdusRole {
  const s = label.toLowerCase();
  if (/\b(kasha|question|difficulty|problem|terutz|answer|resolution|tirutz|klutz)\b/.test(s)) return 'Kasha / Terutz';
  if (/\b(rashi|tosfos|tosafot|rambam|ramban|rashba|ritva|ran|rosh|rishonim|rishon|tur|meiri)\b/.test(s)) return 'Rishonim';
  if (/\b(chakira|lamdus|lomdus|nafka mina|yesod|sevara|machlokes|machloket|shita|concept|analysis|iyun)\b/.test(s)) return 'Lamdanut / Chakira';
  if (/\b(halacha|psak|practical|shulchan aruch|mishna berura|l'maaseh|lamaaseh|din|ruling|modern)\b/.test(s)) return 'Halacha L\'Maaseh';
  if (/\b(story|maaseh|mashal|anecdote|gadol|chofetz chaim|chazon ish|rav |reb )\b/.test(s)) return 'Maaseh / Story';
  if (/\b(gemara|mishna|mishnah|daf|amud|pshat|text|opening|intro|background)\b/.test(s)) return 'Gemara Pshat';
  return 'Overview';
}
