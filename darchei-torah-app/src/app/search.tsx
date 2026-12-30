import AsyncStorage from '@react-native-async-storage/async-storage';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState, Fragment, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { PublicHeader, RecordingCard, type Recording } from '@/components/public-site';
import { publicDesign as design } from '@/constants/public-design';
import { useListenerActions } from '@/components/listener-provider';
import { warmAudioBatch } from '@/lib/audio-player';
import { toListenerRecording } from '@/lib/public-recordings';
import { fetchPublicJson } from '@/lib/public-api-cache';
import { getInstantCollections, getInstantHome, isFullCatalogReady, subscribeCatalogUpdate } from '@/lib/instant-catalog';
import { searchCatalogLocal } from '@/lib/client-search';
import { directoryFor, type Catalog } from '@/lib/category-catalog';
import { matchTopicsFuzzy } from '@/lib/topic-search';
import { categoryHref } from '@/components/category-tiles';

type Payload = { results: Recording[]; total?: number; approximate?: boolean; filters: { rabbis: string[]; categories: string[]; collections: string[] } };
type TranscriptHit = {
  recordingId: string;
  title: string;
  rabbi: string;
  category: string;
  startSec: number;
  approxTime?: boolean;
  snippet: string;
  score: number;
  vecScore?: number | null;
  kwScore?: number;
  phraseMatch?: boolean;
  confidence?: 'Strong' | 'Related' | 'Weak';
  matchedTerms?: string[];
  matchReason?: 'phrase' | 'terms' | 'semantic' | 'rabbi' | 'source' | 'daf' | 'story';
  sourceBadge?: string;
};

function normHe(s: string) {
  return s
    .replace(/[\u0591-\u05C7]/gu, '')
    .replace(/ך/gu, 'כ').replace(/ם/gu, 'מ').replace(/ן/gu, 'נ').replace(/ף/gu, 'פ').replace(/ץ/gu, 'צ')
    .replace(/[״”‟׳’‘'"]/gu, '')
    .toLowerCase();
}

type SourceIndexEntry = {
  ref: string;
  label: string;
  heRef?: string;
  url: string;
  category: string;
  shiurim: Array<{ id: string; rabbi: string; title: string; startSec: number }>;
};
type SourcesIndexPayload = {
  stats?: { transcriptsWithSources: number; verifiedUniqueSources: number; totalCitations: number };
  index?: SourceIndexEntry[];
};

type StoryIndexItem = {
  id: string;
  recordingId: string;
  title: string;
  headline?: string;
  rabbi: string;
  gadol: string;
  middah: string;
  startSec: number;
  endSec?: number;
  durationSec: number;
  snippet: string;
};
type StoriesIndexPayload = {
  totalStories?: number;
  gadolCounts?: Record<string, number>;
  middahCounts?: Record<string, number>;
  stories?: StoryIndexItem[];
};

type DafLinkItem = {
  recordingId: string;
  title: string;
  rabbi: string;
  category?: string;
  startSec: number;
  snippet?: string;
};
type DafIndexEntry = {
  masechta: string;
  daf: string;
  label: string;
  links: DafLinkItem[];
};
type DafIndexPayload = {
  totalDafs?: number;
  totalLinks?: number;
  masechtaCounts?: Record<string, number>;
  byMasechta?: Record<string, Record<string, DafLinkItem[]>>;
};

const SOURCE_ALIASES: Array<[RegExp, string]> = [
  [/\b(shabbos|shabes|shabbes|shabos|shabbas)\b/g, 'shabbat'],
  [/\b(brochos|berachos|brachos|berachot)\b/g, 'berakhot'],
  [/\bbereishis\b/g, 'genesis'],
  [/\b(shemos|shmos)\b/g, 'exodus'],
  [/\bvayikra\b/g, 'leviticus'],
  [/\bbamidbar\b/g, 'numbers'],
  [/\bdevarim\b/g, 'deuteronomy'],
  [/\btehillim\b/g, 'psalms'],
  [/\bmishlei\b/g, 'proverbs'],
  [/\b(avos|avoth)\b/g, 'avot'],
  [/\brambam\b/g, 'mishneh torah'],
  [/\bgemorah?\b/g, 'gemara'],
  [/\b(bava kamma|bava kama)\b/g, 'bava kamma'],
  [/\b(bava metziah?|bava metzia)\b/g, 'bava metzia'],
  [/\b(bava basra)\b/g, 'bava batra'],
  [/\b(kidushin|kiddushin)\b/g, 'kiddushin'],
  [/\bkesubos\b/g, 'ketubot'],
  [/\bgittin\b/g, 'gittin'],
  [/\byevamos\b/g, 'yevamot'],
  [/\b(sukkah?|sukkos|succos)\b/g, 'sukkah'],
  [/\bpesachim\b/g, 'pesachim'],
  [/\bshulchan\b/g, 'shulchan aruch'],
  // Hebrew masechta/source aliases (normalized final letters already applied by normHe)
  [/שבת/g, 'shabbat'],
  [/קידושינ|קדושינ/g, 'kiddushin'],
  [/ברכות/g, 'berakhot'],
  [/בבא קמא/g, 'bava kamma'],
  [/בבא מציעא/g, 'bava metzia'],
  [/בבא בתרא/g, 'bava batra'],
  [/בבא/g, 'bava'],
  [/פסחימ/g, 'pesachim'],
  [/סוכה|סוכות/g, 'sukkah'],
  [/גיטינ/g, 'gittin'],
  [/כתובות/g, 'ketubot'],
  [/יבמות/g, 'yevamot'],
  [/רמבמ/g, 'mishneh torah'],
  [/בראשית/g, 'genesis'],
  [/שמות/g, 'exodus'],
  [/ויקרא/g, 'leviticus'],
  [/במדבר/g, 'numbers'],
  [/דברימ/g, 'deuteronomy'],
  [/תהילימ|תהלימ/g, 'psalms'],
  [/משלי/g, 'proverbs'],
  [/אבות/g, 'avot'],
];

function normSourceQuery(raw: string) {
  let s = normHe(raw).replace(/[,.:;()\-_\/]+/g, ' ').replace(/\s+/g, ' ').trim();
  for (const [re, rep] of SOURCE_ALIASES) s = s.replace(re, rep);
  return s;
}

const SOURCE_CATEGORIES = ['All', 'Gemara', 'Tanach', 'Rishonim', 'Halacha', 'Mussar', 'Midrash'] as const;

function HighlightedBidiSnippet({ text, terms }: { text: string; terms?: string[] }) {
  const cleanTerms = (terms || []).map((t) => normHe(t)).filter((t) => t.length >= 2);
  // Split into whitespace-preserving tokens so BiDi & highlights stay exact on web.
  const parts = text.split(/(\s+)/);
  const content: ReactNode[] = parts.map((part, i) => {
    if (!part || /^\s+$/.test(part)) return part;
    const isHit = cleanTerms.length > 0 && cleanTerms.some((t) => normHe(part).includes(t));
    const isHeb = /[\u0590-\u05FF]/u.test(part);
    const node = isHit ? (
      <mark key={i} style={{ backgroundColor: '#ffea9a', color: '#172c44', borderRadius: 4, padding: '0 2px' }}>{part}</mark>
    ) : part;
    if (isHeb) {
      const m = part.match(/^([^\p{L}\p{N}]*)([\s\S]*?)([^\p{L}\p{N}]*)$/u);
      const lead = m?.[1] || '';
      const core = m?.[2] || part;
      const trail = m?.[3] || '';
      return (
        <Fragment key={i}>
          {lead && <bdi dir="ltr">{lead}</bdi>}
          <bdi dir="rtl">
            {isHit ? <mark style={{ backgroundColor: '#ffea9a', color: '#172c44', borderRadius: 4, padding: '0 2px' }}>{core}</mark> : core}
          </bdi>
          {trail && <bdi dir="ltr">{trail}</bdi>}
        </Fragment>
      );
    }
    return <Fragment key={i}>{node}</Fragment>;
  });
  if (Platform.OS === 'web') {
    return (
      <span dir="ltr" style={{ display: 'block', color: c.muted, fontSize: 12.5, lineHeight: '19px', marginTop: 2, textAlign: 'left', unicodeBidi: 'isolate' as any }}>
        “{content}”
      </span>
    );
  }
  return <Text style={styles.transcriptSnippet} numberOfLines={3}>“{text}”</Text>;
}
function formatTs(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
    : `${m}:${String(rem).padStart(2, '0')}`;
}
const historyKey = 'shivti.search.recent.v1';
const aiSummaryCacheKey = 'shivti.search.ai_summaries.v2';
const MAX_LOCAL_SUMMARY_CACHE = 100;

type CachedAiSummary = { summaries: string[]; relevance: Array<boolean | null>; strength: Array<number | null>; overallSummary?: string; ts: number };

function readAiSummaryCache(key: string): CachedAiSummary | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(aiSummaryCacheKey);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, CachedAiSummary>;
    return map?.[key] || null;
  } catch {
    return null;
  }
}

function writeAiSummaryCache(key: string, value: Omit<CachedAiSummary, 'ts'>) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(aiSummaryCacheKey);
    const map = (raw ? JSON.parse(raw) : {}) as Record<string, CachedAiSummary>;
    map[key] = { ...value, ts: Date.now() };
    const entries = Object.entries(map);
    if (entries.length > MAX_LOCAL_SUMMARY_CACHE) {
      entries.sort((a, b) => (a[1]?.ts || 0) - (b[1]?.ts || 0));
      for (const [oldKey] of entries.slice(0, entries.length - MAX_LOCAL_SUMMARY_CACHE)) {
        delete map[oldKey];
      }
    }
    window.localStorage.setItem(aiSummaryCacheKey, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function makeAiCacheKey(query: string, hits: Array<{ recordingId: string; startSec: number }>) {
  const normQ = query.trim().toLowerCase().replace(/\s+/g, ' ');
  return `${normQ}::${hits.slice(0, 12).map((h) => `${h.recordingId}:${h.startSec}`).join(',')}`;
}
const sorts = [['relevance', 'Best match'], ['newest', 'Newest'], ['oldest', 'Oldest'], ['shortest', 'Shortest'], ['title', 'A–Z']];
const durations = [['', 'Any length'], ['short', 'Up to 20 min'], ['medium', '20–60 min'], ['long', 'Over 60 min']];
const read = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) || '';

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress} style={[styles.choice, selected && styles.choiceActive]}><Text style={[styles.choiceText, selected && styles.choiceTextActive]}>{label}</Text></Pressable>;
}
function FilterGroup({ label, values, selected, onChoose }: { label: string; values: string[]; selected: string; onChoose: (value: string) => void }) {
  const [filter, setFilter] = useState('');
  const [expanded, setExpanded] = useState(false);
  const matches = values.filter((value) => value.toLowerCase().includes(filter.toLowerCase()));
  return <View style={styles.filterGroup}>
    <Text style={styles.label}>{label}</Text>
    {values.length > 8 && <TextInput testID="public-search-input" accessibilityLabel={`Find ${label.toLowerCase()} filter`} placeholder={`Find ${label.toLowerCase()}`} placeholderTextColor={design.colors.muted} value={filter} onChangeText={setFilter} style={styles.smallInput} />}
    <View style={styles.choices}><Choice label="All" selected={!selected} onPress={() => onChoose('')} />{(expanded || filter ? matches : matches.slice(0, 8)).map((value) => <Choice key={value} label={value} selected={value === selected} onPress={() => onChoose(value === selected ? '' : value)} />)}</View>
    {!filter && matches.length > 8 && <Pressable accessibilityRole="button" onPress={() => setExpanded((value) => !value)}><Text style={styles.textAction}>{expanded ? 'Show fewer' : `Show all ${matches.length}`}</Text></Pressable>}
  </View>;
}

export default function SearchPage() {
  const params = useLocalSearchParams<Record<string, string | string[]>>();
  const router = useRouter();
  const q = read(params.q);
  const [draft, setDraft] = useState(q);
  const [catalogVersion, setCatalogVersion] = useState(0);
  const [remotePayload, setRemotePayload] = useState<Payload | null>(null);
  const [transcriptHits, setTranscriptHits] = useState<TranscriptHit[]>([]);
  const [transcriptLoading, setTranscriptLoading] = useState(false);
  const [transcriptMode, setTranscriptMode] = useState<string>('');
  const [transcriptError, setTranscriptError] = useState('');
  const [transcriptNotice, setTranscriptNotice] = useState('');
  const [transcriptDidYouMean, setTranscriptDidYouMean] = useState('');
  const [transcriptTotal, setTranscriptTotal] = useState(0);
  const [transcriptHasMore, setTranscriptHasMore] = useState(false);
  const [transcriptLoadingMore, setTranscriptLoadingMore] = useState(false);
  const [hitSummaries, setHitSummaries] = useState<string[]>([]);
  const [hitRelevance, setHitRelevance] = useState<Array<boolean | null>>([]);
  const [hitStrength, setHitStrength] = useState<Array<number | null>>([]);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [overallSummary, setOverallSummary] = useState('');
  const [loading, setLoading] = useState(() => !getInstantHome()?.recordings?.length);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const [limit, setLimit] = useState(8);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [fromDraft, setFromDraft] = useState(read(params.from));
  const [toDraft, setToDraft] = useState(read(params.to));
  const [dateError, setDateError] = useState('');
  const [sourceIndex, setSourceIndex] = useState<SourceIndexEntry[]>([]);
  const [sourceCat, setSourceCat] = useState<string>('All');
  const [selectedSourceRef, setSelectedSourceRef] = useState<string>('');
  const [showAllSources, setShowAllSources] = useState(false);
  const [browseSourcesOpen, setBrowseSourcesOpen] = useState(false);
  const [storiesData, setStoriesData] = useState<StoriesIndexPayload | null>(null);
  const [browseStoriesOpen, setBrowseStoriesOpen] = useState(false);
  const [storyGadol, setStoryGadol] = useState('All');
  const [storyMiddah, setStoryMiddah] = useState('All');
  const [showAllStories, setShowAllStories] = useState(false);
  const [dafEntries, setDafEntries] = useState<DafIndexEntry[]>([]);
  const [browseDafsOpen, setBrowseDafsOpen] = useState(false);
  const [selectedDafLabel, setSelectedDafLabel] = useState('');
  const [showAllDafs, setShowAllDafs] = useState(false);
  const { width } = useWindowDimensions();
  const { playAll } = useListenerActions();
  const wide = width >= 1000;
  const rabbi = read(params.rabbi); const category = read(params.category); const collection = read(params.collection); const series = read(params.series);
  const duration = read(params.duration); const sort = read(params.sort) || 'relevance';
  const from = read(params.from); const to = read(params.to);
  const active = Object.entries({ rabbi, category, series, duration, from, to }).filter(([, value]) => value);
  useEffect(() => setDraft(q), [q]);
  useEffect(() => { setFromDraft(from); setToDraft(to); }, [from, to]);
  useEffect(() => subscribeCatalogUpdate(() => setCatalogVersion((v) => v + 1)), []);
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(historyKey).then((value) => { const parsed: unknown = JSON.parse(value || '[]'); if (active && Array.isArray(parsed)) setRecent(parsed.filter((item): item is string => typeof item === 'string').slice(0, 6)); }).catch(() => {});
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let active = true;
    fetch('/shivti-sources.json')
      .then((r) => (r.ok ? (r.json() as Promise<SourcesIndexPayload>) : null))
      .then((json) => { if (active && Array.isArray(json?.index)) setSourceIndex(json.index); })
      .catch(() => {});
    fetch('/shivti-stories.json')
      .then((r) => (r.ok ? (r.json() as Promise<StoriesIndexPayload>) : null))
      .then((json) => { if (active && Array.isArray(json?.stories)) setStoriesData(json); })
      .catch(() => {});
    fetch('/shivti-daf-index.json')
      .then((r) => (r.ok ? (r.json() as Promise<DafIndexPayload>) : null))
      .then((json) => {
        if (!active || !json?.byMasechta) return;
        const flat: DafIndexEntry[] = [];
        for (const [masechta, dafsObj] of Object.entries(json.byMasechta)) {
          for (const [daf, links] of Object.entries(dafsObj || {})) {
            if (!Array.isArray(links) || !links.length) continue;
            flat.push({ masechta, daf, label: `${masechta} ${daf}`, links });
          }
        }
        flat.sort((a, b) => a.masechta.localeCompare(b.masechta) || a.daf.localeCompare(b.daf, undefined, { numeric: true }));
        setDafEntries(flat);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const matchingDafs = useMemo(() => {
    if (!dafEntries.length) return [];
    const qNorm = normSourceQuery(draft.trim());
    const qTokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];
    if (!qTokens.length) return browseDafsOpen ? dafEntries : [];
    return dafEntries.filter((e) => {
      const hay = normSourceQuery(e.label);
      return qTokens.every((t) => hay.includes(t));
    });
  }, [dafEntries, draft, browseDafsOpen]);

  const activeDafEntry = useMemo(() => {
    if (!selectedDafLabel) return null;
    return matchingDafs.find((e) => e.label === selectedDafLabel) || dafEntries.find((e) => e.label === selectedDafLabel) || null;
  }, [selectedDafLabel, matchingDafs, dafEntries]);

  const storyGedolim = useMemo(() => {
    if (!storiesData?.gadolCounts) return [];
    return Object.entries(storiesData.gadolCounts).sort((a, b) => b[1] - a[1]);
  }, [storiesData]);

  const storyMiddos = useMemo(() => {
    if (!storiesData?.middahCounts) return [];
    return Object.entries(storiesData.middahCounts).sort((a, b) => b[1] - a[1]);
  }, [storiesData]);

  const matchingStories = useMemo(() => {
    const all = storiesData?.stories || [];
    if (!all.length) return [];
    const qRaw = draft.trim().toLowerCase();
    const tokens = qRaw ? qRaw.split(/\s+/).filter((t) => t.length >= 2) : [];
    const filtering = storyGadol !== 'All' || storyMiddah !== 'All' || browseStoriesOpen;
    if (!tokens.length && !filtering) return [];
    return all
      .filter((s) => {
        if (storyGadol !== 'All' && s.gadol !== storyGadol) return false;
        if (storyMiddah !== 'All' && s.middah !== storyMiddah) return false;
        if (!tokens.length) return true;
        const hay = `${s.gadol} ${s.middah} ${s.headline || ''} ${s.title} ${s.rabbi} ${s.snippet}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .sort((a, b) => b.durationSec - a.durationSec);
  }, [storiesData, draft, storyGadol, storyMiddah, browseStoriesOpen]);

  const matchingSources = useMemo(() => {
    if (!sourceIndex.length) return [];
    const qRaw = draft.trim();
    const qNorm = normSourceQuery(qRaw);
    const qTokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];
    const base = sourceCat === 'All' ? sourceIndex : sourceIndex.filter((e) => e.category === sourceCat);
    if (!qTokens.length) return browseSourcesOpen ? base : [];
    return base.filter((e) => {
      const hay = normSourceQuery(`${e.label} ${e.ref} ${e.heRef || ''} ${e.category}`);
      return qTokens.every((t) => hay.includes(t));
    });
  }, [sourceIndex, draft, sourceCat, browseSourcesOpen]);

  const activeSourceEntry = useMemo(() => {
    if (!selectedSourceRef) return null;
    return matchingSources.find((e) => e.ref === selectedSourceRef) || sourceIndex.find((e) => e.ref === selectedSourceRef) || null;
  }, [selectedSourceRef, matchingSources, sourceIndex]);

  const localPayload = useMemo<Payload | null>(() => {
    const home = getInstantHome<{ recordings?: Recording[] }>();
    const recordings = home?.recordings || [];
    if (!recordings.length) return null;
    const collections = getInstantCollections();
    return searchCatalogLocal(recordings, collections, { q: draft.trim(), rabbi, category, collection, series, duration, sort, from, to });
  }, [catalogVersion, draft, rabbi, category, collection, series, duration, sort, from, to]);

  const payload = localPayload || remotePayload;
  const catalogTotalCount = useMemo(() => {
    const home = getInstantHome<{ recordings?: Recording[] }>();
    return home?.recordings?.length || 0;
  }, [catalogVersion]);

  const unifiedBreakdown = useMemo(() => {
    const titleCount = payload?.results.length || 0;
    const dafShiurIds = new Set<string>();
    for (const d of matchingDafs) {
      for (const lk of d.links) dafShiurIds.add(lk.recordingId);
    }
    const sourceShiurIds = new Set<string>();
    for (const s of matchingSources) {
      for (const sh of s.shiurim) sourceShiurIds.add(sh.id);
    }
    const transcriptShiurIds = new Set<string>(transcriptHits.map((h) => h.recordingId));
    const allIds = new Set<string>([
      ...(payload?.results || []).map((r) => r.id),
      ...dafShiurIds,
      ...sourceShiurIds,
      ...transcriptShiurIds,
    ]);
    return {
      totalUnique: allIds.size,
      titleCount,
      dafCount: dafShiurIds.size,
      sourceCount: sourceShiurIds.size,
      transcriptCount: transcriptTotal || transcriptHits.length,
    };
  }, [payload?.results, matchingDafs, matchingSources, transcriptHits, transcriptTotal]);

  const matchingTopics = useMemo(() => {
    const qTrim = draft.trim();
    if (qTrim.length < 2) return [];
    const home = getInstantHome<Catalog>();
    const fuzzy = matchTopicsFuzzy(qTrim, 8);
    if (!fuzzy.length) return [];
    const dir = home?.recordings?.length ? directoryFor(home) : null;
    const allTopics = dir ? [...dir.subjectsList, ...dir.roots, ...dir.byId.values()] : [];
    const findTopicEntry = (name: string) => {
      const target = name.toLowerCase();
      return allTopics.find((t) => t.name.toLowerCase() === target);
    };
    const seenIds = new Set<string>();
    const out: Array<{ name: string; kind: 'topic' | 'holiday'; href: string; count: number; matchedBy?: string }> = [];
    for (const f of fuzzy) {
      const entry = findTopicEntry(f.name);
      if (entry) {
        if (seenIds.has(entry.id)) continue;
        seenIds.add(entry.id);
        out.push({
          name: entry.name,
          kind: f.kind,
          href: categoryHref(entry.id),
          count: dir ? dir.items(entry.id).length : 0,
          matchedBy: f.matchedBy,
        });
      } else {
        // Fallback: jump directly to /categories filtered by this topic name
        out.push({
          name: f.name,
          kind: f.kind,
          href: `/categories?q=${encodeURIComponent(f.name)}`,
          count: 0,
          matchedBy: f.matchedBy,
        });
      }
    }
    return out;
  }, [catalogVersion, draft]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !payload?.results?.length) return;
    const top = payload.results.slice(0, 8).map((r) => toListenerRecording(r).source);
    const timer = setTimeout(() => {
      warmAudioBatch(top, { decodeLimit: 3, headLimit: 8 });
    }, 60);
    return () => clearTimeout(timer);
  }, [payload?.results]);

  useEffect(() => {
    setLimit(8);
    const limitTimer = setTimeout(() => setLimit(24), 80);
    setError('');
    if (localPayload && isFullCatalogReady()) {
      setLoading(false);
      return () => clearTimeout(limitTimer);
    }
    let active = true;
    setLoading(!localPayload);
    const timer = setTimeout(() => {
      const query = new URLSearchParams({ q: draft.trim(), rabbi, category, collection, series, duration, sort, from, to });
      fetchPublicJson<Payload>(`/api/search?${query}`, 30_000)
        .then((value) => { if (active) setRemotePayload(value); })
        .catch((reason) => { if (active && !localPayload) setError(reason instanceof Error ? reason.message : 'Unable to search. Please try again.'); })
        .finally(() => { if (active) setLoading(false); });
    }, localPayload ? 200 : 0);
    return () => { active = false; clearTimeout(limitTimer); clearTimeout(timer); };
  }, [draft, rabbi, category, collection, series, duration, sort, from, to, retry, localPayload]);

  useEffect(() => {
    const queryText = draft.trim();
    if (Platform.OS !== 'web' || queryText.length < 2) {
      setTranscriptHits([]);
      setTranscriptLoading(false);
      setTranscriptError('');
      setTranscriptMode('');
      setTranscriptNotice('');
      setTranscriptDidYouMean('');
      setTranscriptTotal(0);
      setTranscriptHasMore(false);
      setHitSummaries([]);
      setHitRelevance([]);
      setOverallSummary('');
      setSummaryLoading(false);
      return;
    }
    const controller = new AbortController();
    setTranscriptLoading(true);
    setTranscriptError('');
    setTranscriptNotice('');
    setTranscriptDidYouMean('');
    setTranscriptTotal(0);
    setTranscriptHasMore(false);
    setHitSummaries([]);
    setHitRelevance([]);
    setHitStrength([]);
    setOverallSummary('');
    setSummaryLoading(false);
    const timer = setTimeout(() => {
      const sp = new URLSearchParams({ q: queryText, offset: '0', limit: '10' });
      if (rabbi) sp.set('rabbi', rabbi);
      if (category) sp.set('category', category);
      if (series) sp.set('series', series);
      fetch(`/api/semantic-search?${sp.toString()}`, { signal: controller.signal })
        .then(async (res) => {
          if (!res.ok) throw new Error('Transcript search is temporarily unavailable.');
          return res.json() as Promise<{ results?: TranscriptHit[]; mode?: string; notice?: string; didYouMean?: string; totalMatches?: number; hasMore?: boolean }>;
        })
        .then((data) => {
          const hits = Array.isArray(data.results) ? data.results : [];
          setTranscriptHits(hits);
          setTranscriptMode(data.mode || '');
          setTranscriptNotice(data.notice || '');
          setTranscriptDidYouMean(data.didYouMean || '');
          setTranscriptTotal(typeof data.totalMatches === 'number' ? data.totalMatches : hits.length);
          setTranscriptHasMore(Boolean(data.hasMore));
          if (hits.length > 0 && !controller.signal.aborted) {
            const topHits = hits.slice(0, 10);
            const cKey = makeAiCacheKey(queryText, topHits);
            const saved = readAiSummaryCache(cKey);
            if (saved && Array.isArray(saved.summaries)) {
              setOverallSummary(saved.overallSummary || '');
              setHitSummaries(saved.summaries);
              setHitRelevance(Array.isArray(saved.relevance) ? saved.relevance : []);
              setHitStrength(Array.isArray(saved.strength) ? saved.strength : []);
            } else {
              setSummaryLoading(true);
              fetch('/api/semantic-search', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: controller.signal,
                body: JSON.stringify({
                  query: queryText,
                  hits: topHits.map((h) => ({
                    recordingId: h.recordingId,
                    startSec: h.startSec,
                    rabbi: h.rabbi,
                    title: h.title,
                    category: h.category,
                    score: h.score,
                    snippet: h.snippet,
                  })),
                }),
              })
                .then((r) => (r.ok ? r.json() : null))
                .then((s) => {
                  if (!controller.signal.aborted && Array.isArray(s?.summaries)) {
                    const sums = s.summaries.map((item: unknown) => (typeof item === 'string' ? item : ''));
                    const rels = Array.isArray(s?.relevance) ? s.relevance.map((item: unknown) => (typeof item === 'boolean' ? item : null)) : [];
                    const strs = Array.isArray(s?.strength) ? s.strength.map((item: unknown) => (typeof item === 'number' ? item : null)) : [];
                    setOverallSummary(typeof s?.overallSummary === 'string' ? s.overallSummary : '');
                    setHitSummaries(sums);
                    setHitRelevance(rels);
                    setHitStrength(strs);
                    writeAiSummaryCache(cKey, { summaries: sums, relevance: rels, strength: strs, overallSummary: typeof s?.overallSummary === 'string' ? s.overallSummary : '' });
                  }
                })
                .catch(() => {})
                .finally(() => {
                  if (!controller.signal.aborted) setSummaryLoading(false);
                });
            }
          }
        })
        .catch((err) => {
          if (err?.name === 'AbortError') return;
          setTranscriptHits([]);
          setTranscriptError(err instanceof Error ? err.message : 'Unable to search transcripts.');
        })
        .finally(() => {
          if (!controller.signal.aborted) setTranscriptLoading(false);
        });
    }, 320);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [draft, rabbi, category, series]);
  async function loadMoreTranscriptHits() {
    const queryText = draft.trim();
    if (!queryText || transcriptLoadingMore || !transcriptHasMore) return;
    setTranscriptLoadingMore(true);
    try {
      const offset = transcriptHits.length;
      const sp = new URLSearchParams({ q: queryText, offset: String(offset), limit: '10' });
      if (rabbi) sp.set('rabbi', rabbi);
      if (category) sp.set('category', category);
      if (series) sp.set('series', series);
      const res = await fetch(`/api/semantic-search?${sp.toString()}`);
      if (!res.ok) return;
      const data = await res.json() as { results?: TranscriptHit[]; totalMatches?: number; hasMore?: boolean };
      const more = Array.isArray(data.results) ? data.results : [];
      if (!more.length) {
        setTranscriptHasMore(false);
        return;
      }
      setTranscriptHits((prev) => [...prev, ...more]);
      setTranscriptTotal(typeof data.totalMatches === 'number' ? data.totalMatches : offset + more.length);
      setTranscriptHasMore(Boolean(data.hasMore));
      const sumRes = await fetch('/api/semantic-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: queryText,
          hits: more.slice(0, 10).map((h) => ({
            recordingId: h.recordingId,
            startSec: h.startSec,
            rabbi: h.rabbi,
            title: h.title,
            category: h.category,
            snippet: h.snippet,
          })),
        }),
      });
      if (sumRes.ok) {
        const s = await sumRes.json() as { summaries?: unknown[]; relevance?: unknown[]; strength?: unknown[] };
        const newSums = Array.isArray(s.summaries) ? s.summaries.map((item) => (typeof item === 'string' ? item : '')) : more.map(() => '');
        const newRels = Array.isArray(s.relevance) ? s.relevance.map((item) => (typeof item === 'boolean' ? item : null)) : more.map(() => null);
        const newStrs = Array.isArray(s.strength) ? s.strength.map((item) => (typeof item === 'number' ? item : null)) : more.map(() => null);
        setHitSummaries((prev) => [...prev, ...newSums]);
        setHitRelevance((prev) => [...prev, ...newRels]);
        setHitStrength((prev) => [...prev, ...newStrs]);
      }
    } finally {
      setTranscriptLoadingMore(false);
    }
  }

  function remember(query: string) {
    if (!query.trim()) return;
    const next = [query.trim().slice(0, 200), ...recent.filter((value) => value !== query.trim())].slice(0, 6);
    setRecent(next); void AsyncStorage.setItem(historyKey, JSON.stringify(next)).catch(() => {});
  }
  const choose = (key: string, value: string) => router.setParams({ [key]: value, q: draft.trim() });
  const search = (value = draft) => { setDraft(value); router.setParams({ q: value.trim() }); remember(value); };
  const clearFilters = () => { router.setParams({ rabbi: '', category: '', series: '', collection: '', duration: '', from: '', to: '' }); setDateError(''); };
  function applyDates() {
    const valid = (value: string) => !value || (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
    if (!valid(fromDraft) || !valid(toDraft) || (fromDraft && toDraft && fromDraft > toDraft)) { setDateError('Use YYYY-MM-DD and put the earlier date first.'); return; }
    setDateError(''); router.setParams({ from: fromDraft, to: toDraft, q: draft.trim() });
  }
  const filters = payload?.filters || { rabbis: [], categories: [], collections: [] };
  return <ScrollView style={styles.page} contentContainerStyle={styles.pageContent} keyboardShouldPersistTaps="handled">
    <View style={styles.shell}>
      <PublicHeader query={draft} setQuery={setDraft} hideSearch />
      <View style={styles.hero}>
        <View style={[styles.searchBar, styles.searchBarRing]} {...(Platform.OS === 'web' ? { dataSet: { shivtiSearch: 'hero' } } : {}) as any}>
          <TextInput testID="public-search-input" accessibilityLabel="Search the Torah library" placeholder="Search a topic, source, daf, gadol, middah, rabbi, or quote…" placeholderTextColor={design.colors.muted} value={draft} onChangeText={setDraft} onSubmitEditing={() => search()} returnKeyType="search" maxLength={200} style={styles.searchInput} />
          {Boolean(draft) && <Pressable testID="public-search-action" accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => search('')} style={styles.clear}><Text style={styles.textAction}>Clear</Text></Pressable>}
          <Pressable testID="public-search-action" accessibilityRole="button" onPress={() => search()} style={styles.primary} {...(Platform.OS === 'web' ? { dataSet: { shivtiSearch: 'btn' } } : {}) as any}><Text style={styles.primaryText}>Search</Text></Pressable>
        </View>
        <View style={styles.searchCatsWrap}>
          <Text style={styles.searchCatsTitle}>You can search:</Text>
          {[
            ['Topics', 'Shabbos'],
            ['Sources', 'Berakhot 10a'],
            ['Gedolim & Stories', 'Chazon Ish'],
            ['Middos', 'Emunah'],
            ['Daf / Gemara', 'Kiddushin'],
            ['Parsha', 'Noach'],
            ['Rabbis', 'Feldstein'],
            ['Transcript Quotes', 'Bitachon'],
            ['Dates', '2026'],
          ].map(([label, sample]) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              onPress={() => search(sample)}
              style={styles.heroCatChip}
            >
              <Text style={styles.heroCatChipText}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 12 }}>
          <Text style={[styles.hint, { marginTop: 0 }]}>Try “Shabbos”, “Ramban”, “Berakhot 10a”, a Rabbi’s last name, or quotes for an exact phrase.</Text>
          {Platform.OS === 'web' && sourceIndex.length > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => { setBrowseSourcesOpen((v) => !v); setSelectedSourceRef(''); setShowAllSources(false); }}
              style={[styles.sourceToggleBtn, browseSourcesOpen && styles.sourceToggleBtnActive]}
            >
              <Text style={[styles.sourceToggleText, browseSourcesOpen && styles.sourceToggleTextActive]}>
                {browseSourcesOpen ? 'Hide sources' : `Browse ${sourceIndex.length} sources`}
              </Text>
            </Pressable>
          )}
          {Platform.OS === 'web' && (storiesData?.stories?.length || 0) > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => { setBrowseStoriesOpen((v) => !v); setShowAllStories(false); }}
              style={[styles.sourceToggleBtn, browseStoriesOpen && styles.sourceToggleBtnActive]}
            >
              <Text style={[styles.sourceToggleText, browseStoriesOpen && styles.sourceToggleTextActive]}>
                {browseStoriesOpen ? 'Hide stories' : `Browse ${storiesData?.stories?.length || 0} stories`}
              </Text>
            </Pressable>
          )}
          {Platform.OS === 'web' && dafEntries.length > 0 && (
            <Pressable
              accessibilityRole="button"
              onPress={() => { setBrowseDafsOpen((v) => !v); setSelectedDafLabel(''); setShowAllDafs(false); }}
              style={[styles.sourceToggleBtn, browseDafsOpen && styles.sourceToggleBtnActive]}
            >
              <Text style={[styles.sourceToggleText, browseDafsOpen && styles.sourceToggleTextActive]}>
                {browseDafsOpen ? 'Hide dafim' : `Browse ${dafEntries.length} dafim`}
              </Text>
            </Pressable>
          )}
        </View>
        {recent.length > 0 && <View style={styles.recent}><Text style={styles.secondary}>Recent</Text>{recent.map((value) => <Choice key={value} label={value} selected={false} onPress={() => search(value)} />)}<Pressable accessibilityRole="button" onPress={() => { setRecent([]); void AsyncStorage.removeItem(historyKey).catch(() => {}); }}><Text style={styles.textAction}>Clear history</Text></Pressable></View>}
      </View>
      <View style={styles.toolbar}>
        <View style={{ gap: 2 }}>
          <Text accessibilityLiveRegion="polite" style={styles.resultHeading}>
            {loading
              ? 'Searching the library…'
              : error
                ? 'Search unavailable'
                : draft.trim()
                  ? `${unifiedBreakdown.totalUnique} matching shiur${unifiedBreakdown.totalUnique === 1 ? '' : 'im'}`
                  : `${payload?.results.length || 0} shiurim found`}
          </Text>
          {!loading && !error && Boolean(draft.trim()) && (unifiedBreakdown.dafCount > 0 || unifiedBreakdown.sourceCount > 0 || unifiedBreakdown.transcriptCount > 0) && (
            <Text style={styles.secondary}>
              {[
                `${unifiedBreakdown.titleCount} title/topic`,
                unifiedBreakdown.dafCount > 0 ? `${unifiedBreakdown.dafCount} daf` : '',
                unifiedBreakdown.sourceCount > 0 ? `${unifiedBreakdown.sourceCount} source` : '',
                unifiedBreakdown.transcriptCount > 0 ? `${unifiedBreakdown.transcriptCount} transcript passage${unifiedBreakdown.transcriptCount === 1 ? '' : 's'}` : '',
              ].filter(Boolean).join(' · ')}
            </Text>
          )}
        </View>
        {!wide && <Choice label={`Filters${active.length ? ` (${active.length})` : ''}`} selected={filtersOpen} onPress={() => setFiltersOpen((value) => !value)} />}
        <View style={styles.choices}>{sorts.map(([value, label]) => <Choice key={value} label={label} selected={sort === value} onPress={() => choose('sort', value)} />)}</View>
      </View>
      {active.length > 0 && <View style={styles.activeFilters}>{active.map(([key, value]) => <Choice key={key} label={`${({ rabbi: '🔒 Rebbe', category: 'Category', series: '🔒 Series', duration: 'Length', from: 'From', to: 'To' } as Record<string, string>)[key]}: ${key === 'duration' ? durations.find(([id]) => id === value)?.[1] || value : value} ×`} selected onPress={() => choose(key, '')} />)}<Pressable accessibilityRole="button" onPress={clearFilters}><Text style={styles.textAction}>Clear lock & filters</Text></Pressable></View>}
      <View style={[styles.workspace, wide && { flexDirection: 'row' }]}>
        {(wide || filtersOpen) && <View style={[styles.filters, wide && { width: 270 }]}>
          <Text style={styles.filterHeading}>Lock to Rebbe / Series</Text>
          <FilterGroup label="Rabbi" values={filters.rabbis} selected={rabbi} onChoose={(value) => choose('rabbi', value)} />
          <FilterGroup label="Category / Series" values={filters.categories} selected={category} onChoose={(value) => choose('category', value)} />
          <View style={styles.filterGroup}>
            <Text style={styles.label}>Series keyword lock</Text>
            <TextInput accessibilityLabel="Lock search to a series name" placeholder="e.g. Kiddushin Iyun" placeholderTextColor={design.colors.muted} value={series} onChangeText={(v) => choose('series', v)} style={styles.smallInput} />
          </View>
          <View style={styles.filterGroup}><Text style={styles.label}>Listening time</Text><View style={styles.choices}>{durations.map(([value, label]) => <Choice key={value} label={label} selected={duration === value} onPress={() => choose('duration', value)} />)}</View></View>
          <View style={styles.filterGroup}><Text style={styles.label}>Recording date</Text><TextInput testID="public-search-input" accessibilityLabel="Earliest recording date YYYY-MM-DD" placeholder="From: YYYY-MM-DD" value={fromDraft} onChangeText={setFromDraft} style={styles.smallInput} /><TextInput testID="public-search-input" accessibilityLabel="Latest recording date YYYY-MM-DD" placeholder="To: YYYY-MM-DD" value={toDraft} onChangeText={setToDraft} style={styles.smallInput} /><Pressable accessibilityRole="button" onPress={applyDates}><Text style={styles.textAction}>Apply dates</Text></Pressable>{Boolean(dateError) && <Text accessibilityRole="alert" style={styles.errorText}>{dateError}</Text>}</View>
        </View>}
        <View style={styles.results}>
          {Platform.OS === 'web' && dafEntries.length > 0 && (matchingDafs.length > 0 || browseDafsOpen) && (
            <View style={styles.sourcesSection}>
              <View style={styles.transcriptHeader}>
                <View style={{ gap: 2 }}>
                  <Text accessibilityRole="header" style={styles.transcriptHeading}>
                    {draft.trim() ? `Matching Dafim (${matchingDafs.length})` : `Daf / Gemara (${matchingDafs.length})`}
                  </Text>
                  <Text style={styles.secondary}>
                    Select any daf (e.g. Kiddushin 30a, Berakhot 10a, Shabbat 31a) to jump right to where it’s discussed.
                  </Text>
                </View>
              </View>
              {matchingDafs.length === 0 ? (
                <Text style={styles.secondary}>No dafim match “{draft.trim()}”. Try a masechta name or daf number.</Text>
              ) : (
                <View style={styles.topicPillsRow}>
                  {(showAllDafs ? matchingDafs : matchingDafs.slice(0, 18)).map((d) => {
                    const isSelected = activeDafEntry?.label === d.label;
                    return (
                      <Pressable
                        key={d.label}
                        accessibilityRole="button"
                        onPress={() => setSelectedDafLabel(isSelected ? '' : d.label)}
                        style={[styles.sourcePill, isSelected && styles.sourcePillActive]}
                      >
                        <Text style={[styles.topicPillName, isSelected && styles.sourcePillTextActive]}>{d.label}</Text>
                        <Text style={[styles.topicPillMeta, isSelected && styles.sourcePillTextActive]}>
                          {d.links.length} {d.links.length === 1 ? 'shiur' : 'shiurim'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
              {matchingDafs.length > 18 && (
                <Pressable accessibilityRole="button" onPress={() => setShowAllDafs((v) => !v)} style={{ marginTop: 8 }}>
                  <Text style={styles.textAction}>
                    {showAllDafs ? 'Show fewer dafim' : `Show all ${matchingDafs.length} daf options`}
                  </Text>
                </Pressable>
              )}
              {activeDafEntry && (
                <View style={styles.activeSourcePanel}>
                  <View style={styles.transcriptMetaRow}>
                    <Text style={styles.transcriptTitle}>{activeDafEntry.label}</Text>
                    <Pressable accessibilityRole="button" onPress={() => setSelectedDafLabel('')}>
                      <Text style={styles.secondary}>Close ×</Text>
                    </Pressable>
                  </View>
                  <View style={{ gap: 8, marginTop: 10 }}>
                    {activeDafEntry.links.map((lk, i) => (
                      <Link
                        key={`${lk.recordingId}-${lk.startSec}-${i}`}
                        href={`/recordings/${encodeURIComponent(lk.recordingId)}?t=${lk.startSec}&study=transcript` as never}
                        asChild
                      >
                        <Pressable accessibilityRole="link" style={styles.sourceShiurRow}>
                          <View style={{ flex: 1, minWidth: 160 }}>
                            <Text style={styles.sourceShiurTitle} numberOfLines={2}>{lk.title}</Text>
                            <Text style={styles.transcriptMeta}>{lk.rabbi}</Text>
                          </View>
                          <Text style={styles.transcriptTime}>
                            {lk.startSec > 0 ? `Jump to ${formatTs(lk.startSec)}` : 'Open shiur →'}
                          </Text>
                        </Pressable>
                      </Link>
                    ))}
                  </View>
                </View>
              )}
            </View>
          )}
          {Platform.OS === 'web' && (storiesData?.stories?.length || 0) > 0 && (matchingStories.length > 0 || browseStoriesOpen) && (
            <View style={styles.sourcesSection}>
              <View style={styles.transcriptHeader}>
                <View style={{ gap: 2 }}>
                  <Text accessibilityRole="header" style={styles.transcriptHeading}>
                    {draft.trim() || storyGadol !== 'All' || storyMiddah !== 'All'
                      ? `Matching Gedolim Stories (${matchingStories.length})`
                      : `Gedolim Stories (${matchingStories.length})`}
                  </Text>
                  <Text style={styles.secondary}>
                    Search or filter by Gadol and Middah — tap any story to open the transcript with the full story highlighted.
                  </Text>
                </View>
                <Link href="/stories" asChild>
                  <Pressable accessibilityRole="link"><Text style={styles.textAction}>All Stories →</Text></Pressable>
                </Link>
              </View>
              <View style={[styles.choices, { marginTop: 0, marginBottom: 8 }]}>
                <Choice label="All Gedolim" selected={storyGadol === 'All'} onPress={() => { setStoryGadol('All'); setShowAllStories(false); }} />
                {storyGedolim.slice(0, browseStoriesOpen ? 30 : 10).map(([name, cnt]) => (
                  <Choice key={name} label={`${name} (${cnt})`} selected={storyGadol === name} onPress={() => { setStoryGadol(storyGadol === name ? 'All' : name); setShowAllStories(false); }} />
                ))}
              </View>
              <View style={[styles.choices, { marginTop: 0, marginBottom: 12 }]}>
                <Choice label="All Middos" selected={storyMiddah === 'All'} onPress={() => { setStoryMiddah('All'); setShowAllStories(false); }} />
                {storyMiddos.map(([name, cnt]) => (
                  <Choice key={name} label={`${name} (${cnt})`} selected={storyMiddah === name} onPress={() => { setStoryMiddah(storyMiddah === name ? 'All' : name); setShowAllStories(false); }} />
                ))}
              </View>
              {matchingStories.length === 0 ? (
                <Text style={styles.secondary}>No stories match that gadol/middah combination.</Text>
              ) : (
                <View style={{ gap: 8 }}>
                  {(showAllStories ? matchingStories : matchingStories.slice(0, 6)).map((s) => (
                    <Link
                      key={s.id}
                      href={`/recordings/${encodeURIComponent(s.recordingId)}?t=${s.startSec}${s.endSec ? `&end=${s.endSec}` : ''}&study=transcript` as never}
                      asChild
                    >
                      <Pressable accessibilityRole="link" style={styles.sourceShiurRow}>
                        <View style={{ flex: 1, minWidth: 200, gap: 3 }}>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                            <Text style={[styles.confBadge, styles.confStrong]}>{s.gadol}</Text>
                            <Text style={[styles.confBadge, styles.confRelated]}>{s.middah}</Text>
                            <Text style={styles.secondary}>{formatTs(s.durationSec)} clip</Text>
                          </View>
                          <Text style={styles.sourceShiurTitle}>{s.headline || s.title}</Text>
                          <Text style={styles.transcriptSnippet} numberOfLines={2}>{s.snippet}</Text>
                        </View>
                        <Text style={styles.transcriptTime}>Jump to {formatTs(s.startSec)}</Text>
                      </Pressable>
                    </Link>
                  ))}
                  {matchingStories.length > 6 && (
                    <Pressable accessibilityRole="button" onPress={() => setShowAllStories((v) => !v)} style={{ alignSelf: 'flex-start' }}>
                      <Text style={styles.textAction}>
                        {showAllStories ? 'Show fewer stories' : `Show all ${matchingStories.length} matching stories`}
                      </Text>
                    </Pressable>
                  )}
                </View>
              )}
            </View>
          )}
          {Platform.OS === 'web' && sourceIndex.length > 0 && (matchingSources.length > 0 || browseSourcesOpen) && (
            <View style={styles.sourcesSection}>
              <View style={styles.transcriptHeader}>
                <View style={{ gap: 2 }}>
                  <Text accessibilityRole="header" style={styles.transcriptHeading}>
                    {draft.trim() ? `Matching Sources (${matchingSources.length})` : `Sources (${matchingSources.length})`}
                  </Text>
                  <Text style={styles.secondary}>
                    Select any verified Sefaria source to see every shiur that cites it and jump right to the timestamp.
                  </Text>
                </View>
              </View>
              <View style={[styles.choices, { marginTop: 0, marginBottom: 12 }]}>
                {SOURCE_CATEGORIES.map((cat) => (
                  <Choice
                    key={cat}
                    label={cat}
                    selected={sourceCat === cat}
                    onPress={() => { setSourceCat(cat); setSelectedSourceRef(''); setShowAllSources(false); }}
                  />
                ))}
              </View>
              {matchingSources.length === 0 ? (
                <Text style={styles.secondary}>No sources match “{draft.trim()}” in {sourceCat}. Try “All” or another spelling.</Text>
              ) : (
                <View style={styles.topicPillsRow}>
                  {(showAllSources ? matchingSources : matchingSources.slice(0, 18)).map((src) => {
                    const isSelected = activeSourceEntry?.ref === src.ref;
                    return (
                      <Pressable
                        key={src.ref}
                        accessibilityRole="button"
                        onPress={() => setSelectedSourceRef(isSelected ? '' : src.ref)}
                        style={[styles.sourcePill, isSelected && styles.sourcePillActive]}
                      >
                        <Text style={[styles.topicPillName, isSelected && styles.sourcePillTextActive]}>{src.label}</Text>
                        <Text style={[styles.topicPillMeta, isSelected && styles.sourcePillTextActive]}>
                          {src.category} · {src.shiurim.length} {src.shiurim.length === 1 ? 'shiur' : 'shiurim'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
              {matchingSources.length > 18 && (
                <Pressable accessibilityRole="button" onPress={() => setShowAllSources((v) => !v)} style={{ marginTop: 8 }}>
                  <Text style={styles.textAction}>
                    {showAllSources ? 'Show fewer sources' : `Show all ${matchingSources.length} source options`}
                  </Text>
                </Pressable>
              )}
              {activeSourceEntry && (
                <View style={styles.activeSourcePanel}>
                  <View style={styles.transcriptMetaRow}>
                    <View style={{ flex: 1, minWidth: 180 }}>
                      <Text style={styles.transcriptTitle}>{activeSourceEntry.label}</Text>
                      <Text style={styles.secondary}>
                        {activeSourceEntry.ref}{activeSourceEntry.heRef ? ` · ${activeSourceEntry.heRef}` : ''} · {activeSourceEntry.category}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                      <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(activeSourceEntry.url)}>
                        <Text style={styles.textAction}>Open on Sefaria ↗</Text>
                      </Pressable>
                      <Pressable accessibilityRole="button" onPress={() => setSelectedSourceRef('')}>
                        <Text style={styles.secondary}>Close ×</Text>
                      </Pressable>
                    </View>
                  </View>
                  <View style={{ gap: 8, marginTop: 10 }}>
                    {activeSourceEntry.shiurim.map((sh, i) => (
                      <Link
                        key={`${sh.id}-${sh.startSec}-${i}`}
                        href={`/recordings/${encodeURIComponent(sh.id)}?t=${sh.startSec}&study=transcript` as never}
                        asChild
                      >
                        <Pressable accessibilityRole="link" style={styles.sourceShiurRow}>
                          <View style={{ flex: 1, minWidth: 160 }}>
                            <Text style={styles.sourceShiurTitle} numberOfLines={2}>{sh.title}</Text>
                            <Text style={styles.transcriptMeta}>{sh.rabbi}</Text>
                          </View>
                          <Text style={styles.transcriptTime}>
                            {sh.startSec > 0 ? `Jump to ${formatTs(sh.startSec)}` : 'Open shiur →'}
                          </Text>
                        </Pressable>
                      </Link>
                    ))}
                  </View>
                </View>
              )}
            </View>
          )}
          {matchingTopics.length > 0 && (
            <View style={styles.topicsSection}>
              <View style={styles.transcriptHeader}>
                <Text accessibilityRole="header" style={styles.transcriptHeading}>Matching Topics</Text>
                <Link href="/categories" asChild>
                  <Pressable accessibilityRole="link"><Text style={styles.textAction}>Browse all topics →</Text></Pressable>
                </Link>
              </View>
              <View style={styles.topicPillsRow}>
                {matchingTopics.map((t) => (
                  <Link key={t.href + t.name} href={t.href as never} asChild>
                    <Pressable accessibilityRole="link" style={styles.topicPill}>
                      <Text style={styles.topicPillName}>{t.name}</Text>
                      <Text style={styles.topicPillMeta}>
                        {t.count > 0 ? `${t.count} shiurim · ` : t.kind === 'holiday' ? 'Holiday · ' : 'Topic · '}Open →
                      </Text>
                    </Pressable>
                  </Link>
                ))}
              </View>
            </View>
          )}
          {Platform.OS === 'web' && draft.trim().length >= 2 && (
            <View style={styles.transcriptSection}>
              <View style={styles.transcriptHeader}>
                <View style={{ gap: 2 }}>
                  <Text accessibilityRole="header" style={styles.transcriptHeading}>Search inside transcripts</Text>
                  <Text style={styles.secondary}>
                    Searching transcribed shiurim{catalogTotalCount > 0 ? ` of ${catalogTotalCount.toLocaleString()} total` : ''} — matching title &amp; rabbi results appear below
                  </Text>
                </View>
                <Text style={styles.secondary}>
                  {transcriptLoading
                    ? 'Searching spoken words…'
                    : transcriptError
                      ? 'Unavailable'
                      : `Showing ${transcriptHits.length}${transcriptTotal > transcriptHits.length ? ` of ${transcriptTotal}` : ''} passage${transcriptHits.length === 1 ? '' : 's'}${transcriptMode === 'hybrid' ? ' · Hybrid AI + Keyword' : transcriptMode === 'keyword' ? ' · Keyword match' : ''}`}
                </Text>
              </View>
              {Boolean(transcriptDidYouMean) && !transcriptLoading && (
                <View style={styles.didYouMeanRow}>
                  <Text style={styles.secondary}>Did you mean: </Text>
                  <Pressable accessibilityRole="button" onPress={() => search(transcriptDidYouMean)}>
                    <Text style={styles.didYouMeanLink}>{transcriptDidYouMean}</Text>
                  </Pressable>
                </View>
              )}
              {transcriptLoading ? (
                <View style={styles.transcriptState}><ActivityIndicator size="small" color={design.colors.accent} /><Text style={styles.secondary}>Matching concepts and exact phrases inside transcripts…</Text></View>
              ) : transcriptError ? (
                <Text style={styles.secondary}>{transcriptError}</Text>
              ) : !transcriptHits.length ? (
                <Text style={styles.secondary}>{transcriptNotice || 'No closely matching passages found in the transcripts. Try a Torah topic, Parsha, Rabbi, or Hebrew term.'}</Text>
              ) : (
                <>
                {(overallSummary || summaryLoading) && (
                  <View style={styles.overallSummaryCard}>
                    <Text style={styles.overallSummaryTitle}>Summary of all these passages</Text>
                    {overallSummary ? (
                      <Text style={styles.overallSummaryText}>{overallSummary}</Text>
                    ) : (
                      <Text style={styles.cardSummaryPending}>Putting all the passages together…</Text>
                    )}
                  </View>
                )}
                <View style={styles.transcriptList}>
                  {transcriptHits
                    .map((hit, origIdx) => ({
                      hit,
                      origIdx,
                      cardSummary: hitSummaries[origIdx],
                      isRelevant: hitRelevance[origIdx],
                      aiStrength: hitStrength[origIdx],
                    }))
                    .sort((a, b) => {
                      const tier = (x: typeof a) =>
                        x.hit.sourceBadge ? 0 : x.isRelevant === true ? 1 : x.isRelevant === false ? 3 : 2;
                      const td = tier(a) - tier(b);
                      if (td !== 0) return td;
                      const sa = typeof a.aiStrength === 'number' ? a.aiStrength : -1;
                      const sb = typeof b.aiStrength === 'number' ? b.aiStrength : -1;
                      if (sb !== sa) return sb - sa;
                      return (b.hit.score || 0) - (a.hit.score || 0);
                    })
                    .map(({ hit, origIdx, cardSummary, isRelevant, aiStrength }) => {
                    return (
                      <Link key={`${hit.recordingId}-${hit.startSec}-${origIdx}`} href={`/recordings/${encodeURIComponent(hit.recordingId)}?t=${hit.startSec}&study=transcript` as never} asChild>
                        <Pressable accessibilityRole="link" style={styles.transcriptCard}>
                          <View style={styles.transcriptMetaRow}>
                            <Text style={styles.transcriptMeta} numberOfLines={1}>{hit.rabbi} · {hit.category}</Text>
                            <View style={styles.transcriptBadges}>
                              {hit.sourceBadge ? (
                                <Text style={[styles.confBadge, styles.confStrong]}>{hit.sourceBadge}</Text>
                              ) : isRelevant === true ? (
                                <Text style={[styles.confBadge, styles.confStrong]}>
                                  ✓ AI Relevant{typeof aiStrength === 'number' ? ` · ${aiStrength}/10` : ''}
                                </Text>
                              ) : isRelevant === false ? (
                                <Text style={[styles.confBadge, styles.confWeak]}>
                                  Not relevant{typeof aiStrength === 'number' ? ` · ${aiStrength}/10` : ''}
                                </Text>
                              ) : summaryLoading ? (
                                <Text style={[styles.confBadge, styles.confRelated]}>AI rating…</Text>
                              ) : null}
                              {hit.startSec > 0 && (
                                <Text style={styles.transcriptTime}>
                                  Jump to {hit.approxTime ? `~${formatTs(hit.startSec)} approx` : formatTs(hit.startSec)}
                                </Text>
                              )}
                            </View>
                          </View>
                          <Text style={styles.transcriptTitle} numberOfLines={2}>{hit.title}</Text>
                          {cardSummary ? (
                            <Text style={styles.cardSummaryText}>{cardSummary}</Text>
                          ) : summaryLoading ? (
                            <Text style={styles.cardSummaryPending}>Summarizing what this passage covers…</Text>
                          ) : null}
                          <HighlightedBidiSnippet text={hit.snippet} terms={hit.matchedTerms} />
                        </Pressable>
                      </Link>
                    );
                  })}
                  {transcriptHasMore && (
                    <Pressable
                      accessibilityRole="button"
                      disabled={transcriptLoadingMore}
                      onPress={() => void loadMoreTranscriptHits()}
                      style={styles.more}
                    >
                      <Text style={styles.textAction}>
                        {transcriptLoadingMore
                          ? 'Loading more transcript results…'
                          : `Show more transcript results (${Math.max(0, transcriptTotal - transcriptHits.length)} remaining)`}
                      </Text>
                    </Pressable>
                  )}
                </View>
                </>
              )}
            </View>
          )}
          {loading ? <View style={styles.state}><ActivityIndicator size="large" color={design.colors.accent} /><Text style={styles.description}>Finding your next shiur…</Text></View> : error ? <View accessibilityRole="alert" style={styles.state}><Text style={styles.resultHeading}>We couldn’t reach the library</Text><Text style={styles.description}>{error}</Text><Pressable accessibilityRole="button" onPress={() => setRetry((value) => value + 1)} style={styles.primary}><Text style={styles.primaryText}>Try again</Text></Pressable></View> : !payload?.results.length ? <View style={styles.state}><Text style={styles.resultHeading}>Let’s try another search</Text><Text style={styles.description}>Try fewer words, another spelling, or remove a filter. You can also clear the search to browse the library.</Text><Pressable accessibilityRole="button" onPress={clearFilters}><Text style={styles.textAction}>Remove all filters</Text></Pressable><Pressable accessibilityRole="button" onPress={() => { setDraft(''); router.setParams({ q: '', rabbi: '', category: '', collection: '', duration: '', from: '', to: '' }); }}><Text style={styles.textAction}>Browse all shiurim</Text></Pressable></View> : <>
            <View style={styles.resultsMeta}><Text style={styles.secondary}>{payload.approximate ? 'Includes close spelling matches' : draft.trim() ? 'Matched across titles, Rabbis, topics, and descriptions' : 'Browse the full library'}</Text><Pressable accessibilityRole="button" onPress={() => playAll(payload.results.map(toListenerRecording))}><Text style={styles.textAction}>Play results</Text></Pressable></View>
            <View style={styles.grid}>{payload.results.slice(0, limit).map((recording) => <RecordingCard key={recording.id} recording={recording} />)}</View>
            {limit < payload.results.length && <Pressable accessibilityRole="button" onPress={() => setLimit((value) => value + 24)} style={styles.more}><Text style={styles.textAction}>Show more ({payload.results.length - limit} remaining)</Text></Pressable>}
          </>}
        </View>
      </View>
    </View>
  </ScrollView>;
}

const c = design.colors;
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: c.canvas }, pageContent: { paddingBottom: 230 }, shell: { width: '100%', maxWidth: 1440, alignSelf: 'center', paddingHorizontal: 20 },
  hero: { marginTop: 18, paddingHorizontal: 2, paddingVertical: 4 }, eyebrow: { color: c.muted, fontSize: 12, letterSpacing: 1.5, fontWeight: '700' }, title: { color: c.ink, fontFamily: design.editorialFont, fontSize: 44, lineHeight: 52, marginTop: 12 }, description: { color: c.muted, fontSize: 16, lineHeight: 25, marginVertical: 14, maxWidth: 700 },
  searchBar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'nowrap', gap: 8, backgroundColor: c.surface, borderRadius: 16, padding: 6 }, searchBarUnboxed: { backgroundColor: c.surface, borderRadius: 16, paddingHorizontal: 10 },
  searchBarRing: { borderWidth: 1.5, borderColor: c.accent },
  searchCatsWrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7, marginTop: 12 },
  searchCatsTitle: { color: c.muted, fontSize: 12.5, fontWeight: '700', marginRight: 2 },
  heroCatChip: { backgroundColor: c.tint, borderColor: c.border, borderWidth: 1, borderRadius: 999, justifyContent: 'center', minHeight: 34, paddingHorizontal: 11, paddingVertical: 6 },
  heroCatChipText: { color: c.accentInk, fontSize: 12, fontWeight: '700' }, searchInput: { flex: 1, minWidth: 0, minHeight: 42, color: c.ink, paddingHorizontal: 12, fontSize: 16 }, primary: { alignItems: 'center', backgroundColor: '#127d77', borderColor: '#0e6863', borderWidth: 1, flexShrink: 0, height: 40, justifyContent: 'center', paddingHorizontal: 18, borderRadius: 11 }, primaryText: { color: '#ffffff', fontSize: 14, fontWeight: '700', lineHeight: 16 }, clear: { flexShrink: 0, justifyContent: 'center', height: 40, paddingHorizontal: 8 }, hint: { color: c.muted, fontSize: 13, lineHeight: 21, marginTop: 12 }, recent: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 14 },
  toolbar: { marginTop: 30, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between', gap: 16 }, resultHeading: { color: c.ink, fontSize: 21, fontWeight: '600' }, choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10 }, choice: { maxWidth: '100%', backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 }, choiceActive: { backgroundColor: c.tint, borderColor: c.accent }, choiceText: { color: c.ink, fontSize: 14 }, choiceTextActive: { color: c.accentInk, fontWeight: '700' },
  activeFilters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 18 }, workspace: { gap: 24, marginTop: 24, alignItems: 'stretch' }, filters: { backgroundColor: c.surface, padding: 20, borderRadius: 20, borderWidth: 1, borderColor: c.border, alignSelf: 'flex-start', width: '100%' }, filterHeading: { color: c.ink, fontSize: 18, fontWeight: '700' }, filterGroup: { borderTopWidth: 1, borderTopColor: c.border, paddingTop: 18, marginTop: 20 }, label: { color: c.ink, fontSize: 14, fontWeight: '700', marginBottom: 6 }, smallInput: { borderWidth: 1, borderColor: c.border, backgroundColor: c.canvas, padding: 12, minHeight: 44, borderRadius: 10, color: c.ink, fontSize: 14, marginTop: 8 }, textAction: { color: c.accentInk, fontSize: 14, fontWeight: '700', paddingVertical: 8 }, errorText: { color: '#a32636', fontSize: 14, lineHeight: 21 },
  results: { flex: 1, minWidth: 0 }, grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 18 }, resultsMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 16 }, secondary: { color: c.muted, fontSize: 13, lineHeight: 21 }, state: { padding: 28, minHeight: 280, justifyContent: 'center', alignItems: 'flex-start', backgroundColor: c.surface, borderRadius: 20 }, more: { alignSelf: 'center', padding: 16, marginTop: 20 },
  transcriptSection: { marginBottom: 26, backgroundColor: c.surface, borderRadius: 20, borderWidth: 1, borderColor: c.border, padding: 20 },
  transcriptHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 14 },
  transcriptHeading: { color: c.ink, fontFamily: design.editorialFont, fontSize: 22, fontWeight: '400' },
  transcriptState: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  transcriptList: { gap: 10 },
  overallSummaryCard: { backgroundColor: c.tint, borderWidth: 1, borderColor: c.accent, borderRadius: 14, padding: 16, marginBottom: 14, gap: 6 },
  overallSummaryTitle: { color: c.accentInk, fontSize: 13, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
  overallSummaryText: { color: c.ink, fontSize: 15.5, lineHeight: 24 },
  transcriptCard: { borderWidth: 1, borderColor: c.border, borderRadius: 14, padding: 14, backgroundColor: c.canvas, gap: 4 },
  transcriptMetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  transcriptBadges: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  confBadge: { fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  confStrong: { backgroundColor: '#dcfce7', color: '#166534' },
  confRelated: { backgroundColor: '#e0f2fe', color: '#075985' },
  confWeak: { backgroundColor: '#f1f5f9', color: '#475569' },
  semanticBadge: { fontSize: 11, fontWeight: '600', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: '#fef3c7', color: '#92400e' },
  didYouMeanRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 },
  didYouMeanLink: { color: c.accentInk, fontSize: 13, fontWeight: '700', textDecorationLine: 'underline' },
  transcriptMeta: { color: c.accentInk, fontSize: 12, fontWeight: '700', flex: 1 },
  transcriptTime: { color: c.accentInk, backgroundColor: c.tint, fontSize: 12, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  transcriptTitle: { color: c.ink, fontSize: 15, fontWeight: '700', lineHeight: 21 },
  cardSummaryText: { color: c.ink, fontSize: 13.5, lineHeight: 20, backgroundColor: c.tint, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, marginTop: 4 },
  cardSummaryPending: { color: c.accentInk, fontSize: 12, fontStyle: 'italic', marginTop: 2 },
  transcriptSnippet: { color: c.muted, fontSize: 12.5, lineHeight: 19, marginTop: 2 },
  topicsSection: { marginBottom: 20, backgroundColor: c.surface, borderRadius: 20, borderWidth: 1, borderColor: c.border, padding: 18 },
  topicPillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  topicPill: { backgroundColor: c.tint, borderWidth: 1, borderColor: c.border, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, gap: 2 },
  topicPillName: { color: c.accentInk, fontSize: 15, fontWeight: '700' },
  topicPillMeta: { color: c.muted, fontSize: 12, fontWeight: '600' },
  sourceToggleBtn: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: 999, justifyContent: 'center', minHeight: 34, paddingHorizontal: 12, paddingVertical: 6 },
  sourceToggleBtnActive: { backgroundColor: '#127d77', borderColor: '#0e6863' },
  sourceToggleText: { color: c.accentInk, fontSize: 12.5, fontWeight: '700' },
  sourceToggleTextActive: { color: '#ffffff' },
  sourcesSection: { marginBottom: 20, backgroundColor: c.surface, borderRadius: 20, borderWidth: 1, borderColor: c.border, padding: 18 },
  sourcePill: { backgroundColor: c.canvas, borderWidth: 1, borderColor: c.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, gap: 2 },
  sourcePillActive: { backgroundColor: c.navy, borderColor: c.navy },
  sourcePillTextActive: { color: '#ffffff' },
  activeSourcePanel: { marginTop: 14, padding: 14, borderRadius: 14, backgroundColor: c.tint, borderWidth: 1, borderColor: c.accent },
  sourceShiurRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: 12, padding: 12 },
  sourceShiurTitle: { color: c.ink, fontSize: 14, fontWeight: '700', lineHeight: 19 },
});
