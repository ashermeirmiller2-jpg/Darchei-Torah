import { Link } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { PublicHeader } from '@/components/public-site';
import { publicDesign as design } from '@/constants/public-design';
import { apiUrl } from '@/lib/api';
import { warmAudioAtPosition } from '@/lib/audio-player';

type StoryItem = {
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
  recordingDurationSec?: number;
  isEstimatedTime: boolean;
  snippet: string;
};

type StoriesPayload = {
  totalStories: number;
  gadolCounts: Record<string, number>;
  middahCounts: Record<string, number>;
  stories: StoryItem[];
};

const LENGTH_FILTERS = [
  ['all', 'Any length'],
  ['under3', 'Under 3 min'],
  ['3to5', '3–5 min'],
  ['over5', '5+ min'],
] as const;

function fmtTime(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export default function StoriesPage() {
  const [data, setData] = useState<StoriesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [gadol, setGadol] = useState('All');
  const [middah, setMiddah] = useState('All');
  const [lenFilter, setLenFilter] = useState<'all' | 'under3' | '3to5' | 'over5'>('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(24);

  useEffect(() => {
    let alive = true;
    fetch('/shivti-stories.json')
      .then((r) => r.json() as Promise<StoriesPayload>)
      .then((json) => { if (alive) setData(json); })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const gedolim = useMemo(() => {
    if (!data?.gadolCounts) return [];
    return Object.entries(data.gadolCounts).sort((a, b) => b[1] - a[1]);
  }, [data]);

  const middos = useMemo(() => {
    if (!data?.middahCounts) return [];
    return Object.entries(data.middahCounts).sort((a, b) => b[1] - a[1]);
  }, [data]);

  const filtered = useMemo(() => {
    if (!data?.stories) return [];
    const q = query.trim().toLowerCase();
    return data.stories
      .filter((s) => {
        if (gadol !== 'All' && s.gadol !== gadol) return false;
        if (middah !== 'All' && s.middah !== middah) return false;
        if (lenFilter === 'under3' && s.durationSec > 180) return false;
        if (lenFilter === '3to5' && (s.durationSec <= 180 || s.durationSec > 300)) return false;
        if (lenFilter === 'over5' && s.durationSec <= 300) return false;
        if (q) {
          const hay = `${s.gadol} ${s.middah} ${s.headline || ''} ${s.title} ${s.rabbi} ${s.snippet}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.durationSec - a.durationSec);
  }, [data, gadol, middah, lenFilter, query]);

  // When a user narrows down to a gadol (or middah/search), prewarm the top
  // visible story clips directly on the Cloudflare Worker (never Vercel) so
  // clicking a story starts playback almost instantly.
  useEffect(() => {
    if (Platform.OS !== 'web' || !filtered.length) return;
    if (gadol === 'All' && middah === 'All' && !query.trim()) return;
    for (const s of filtered.slice(0, 6)) {
      warmAudioAtPosition(apiUrl(`/api/recordings/${encodeURIComponent(s.recordingId)}`), s.startSec, s.recordingDurationSec);
    }
  }, [filtered, gadol, middah, query]);

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.shell}>
        <PublicHeader />
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>SHIVTI STORIES INDEX</Text>
          <Text style={styles.h1}>Gedolim & Stories</Text>
          <Text style={styles.sub}>
            Verified stories and maasehs told about the Chofetz Chaim, Chazon Ish, Rav Moshe Feinstein, Rav Chaim Kanievsky, Rav Chaim Brisker, and other gedolim — audited to exclude passing mentions and tagged by gadol, middah, and length.
          </Text>
          <TextInput
            accessibilityLabel="Search stories"
            placeholder="Search a gadol, middah, or story detail…"
            placeholderTextColor={design.colors.muted}
            value={query}
            onChangeText={(v) => { setQuery(v); setLimit(24); }}
            style={styles.searchInput}
          />
        </View>

        <View style={styles.filtersBox}>
          <Text style={styles.filterLabel}>Length</Text>
          <View style={styles.chips}>
            {LENGTH_FILTERS.map(([id, label]) => (
              <Pressable key={id} onPress={() => { setLenFilter(id); setLimit(24); }} style={[styles.chip, lenFilter === id && styles.chipActive]}>
                <Text style={[styles.chipText, lenFilter === id && styles.chipTextActive]}>{label}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.filterLabel}>Gadol</Text>
          <View style={styles.chips}>
            <Pressable onPress={() => { setGadol('All'); setLimit(24); }} style={[styles.chip, gadol === 'All' && styles.chipActive]}>
              <Text style={[styles.chipText, gadol === 'All' && styles.chipTextActive]}>All ({data?.totalStories || 0})</Text>
            </Pressable>
            {gedolim.map(([name, cnt]) => (
              <Pressable key={name} onPress={() => { setGadol(gadol === name ? 'All' : name); setLimit(24); }} style={[styles.chip, gadol === name && styles.chipActive]}>
                <Text style={[styles.chipText, gadol === name && styles.chipTextActive]}>{name} ({cnt})</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.filterLabel}>Middah / Theme</Text>
          <View style={styles.chips}>
            <Pressable onPress={() => { setMiddah('All'); setLimit(24); }} style={[styles.chip, middah === 'All' && styles.chipActive]}>
              <Text style={[styles.chipText, middah === 'All' && styles.chipTextActive]}>All</Text>
            </Pressable>
            {middos.map(([name, cnt]) => (
              <Pressable key={name} onPress={() => { setMiddah(middah === name ? 'All' : name); setLimit(24); }} style={[styles.chip, middah === name && styles.chipActive]}>
                <Text style={[styles.chipText, middah === name && styles.chipTextActive]}>{name} ({cnt})</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={styles.resultsBar}>
          <Text style={styles.countText}>
            {loading ? 'Loading stories…' : `${filtered.length} ${filtered.length === 1 ? 'story' : 'stories'} found`}
          </Text>
        </View>

        {loading ? (
          <View style={styles.state}><ActivityIndicator size="large" color={design.colors.accent} /></View>
        ) : !filtered.length ? (
          <View style={styles.state}><Text style={styles.empty}>No stories match those filters. Try another middah or length.</Text></View>
        ) : (
          <View style={styles.list}>
            {filtered.slice(0, limit).map((s) => (
              <Link
                key={s.id}
                href={`/recordings/${encodeURIComponent(s.recordingId)}?t=${s.startSec}${s.endSec ? `&end=${s.endSec}` : ''}&study=transcript` as never}
                asChild
              >
                <Pressable
                  accessibilityRole="link"
                  style={styles.card}
                  onHoverIn={() => {
                    if (Platform.OS === 'web') {
                      warmAudioAtPosition(apiUrl(`/api/recordings/${encodeURIComponent(s.recordingId)}`), s.startSec, s.recordingDurationSec);
                    }
                  }}
                  onPressIn={() => {
                    if (Platform.OS === 'web') {
                      warmAudioAtPosition(apiUrl(`/api/recordings/${encodeURIComponent(s.recordingId)}`), s.startSec, s.recordingDurationSec);
                    }
                  }}
                >
                  <View style={styles.badgeRow}>
                    <Text style={styles.gadolBadge}>{s.gadol}</Text>
                    <Text style={styles.middahBadge}>{s.middah}</Text>
                    <Text style={styles.timeBadge}>
                      {s.isEstimatedTime ? '~' : ''}{fmtTime(s.durationSec)} clip · Jump to {fmtTime(s.startSec)}
                    </Text>
                  </View>
                  <Text style={styles.cardTitle}>{s.headline || s.title}</Text>
                  <Text style={styles.cardMeta}>{s.rabbi}{s.headline ? ` · ${s.title}` : ''}</Text>
                  <Text style={styles.snippet} numberOfLines={4}>{s.snippet}</Text>
                </Pressable>
              </Link>
            ))}
            {limit < filtered.length && (
              <Pressable onPress={() => setLimit((n) => n + 24)} style={styles.moreBtn}>
                <Text style={styles.moreText}>Show more stories ({filtered.length - limit} remaining)</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const c = design.colors;
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: c.canvas },
  content: { paddingBottom: 220 },
  shell: { width: '100%', maxWidth: 1200, alignSelf: 'center', paddingHorizontal: 20 },
  hero: { marginTop: 28, borderRadius: 24, backgroundColor: c.navy, padding: 26 },
  eyebrow: { color: c.onNavy, fontSize: 11, letterSpacing: 1.5, fontWeight: '700' },
  h1: { color: c.surface, fontFamily: design.editorialFont, fontSize: 38, lineHeight: 44, marginTop: 8 },
  sub: { color: c.onNavy, fontSize: 15, lineHeight: 23, marginTop: 8, maxWidth: 720 },
  searchInput: { backgroundColor: c.surface, color: c.ink, borderRadius: 12, paddingHorizontal: 14, minHeight: 44, fontSize: 15, marginTop: 16 },
  filtersBox: { marginTop: 18, backgroundColor: c.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border, padding: 18, gap: 10 },
  filterLabel: { color: c.ink, fontSize: 13, fontWeight: '800', marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { backgroundColor: c.canvas, borderWidth: 1, borderColor: c.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  chipActive: { backgroundColor: c.tint, borderColor: c.accent },
  chipText: { color: c.ink, fontSize: 13, fontWeight: '600' },
  chipTextActive: { color: c.accentInk, fontWeight: '700' },
  resultsBar: { marginTop: 20, marginBottom: 12 },
  countText: { color: c.ink, fontSize: 16, fontWeight: '700' },
  state: { padding: 36, alignItems: 'center', backgroundColor: c.surface, borderRadius: 18 },
  empty: { color: c.muted, fontSize: 15 },
  list: { gap: 12 },
  card: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: 16, padding: 16, gap: 5 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  gadolBadge: { backgroundColor: c.tint, color: c.accentInk, fontSize: 11.5, fontWeight: '800', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  middahBadge: { backgroundColor: c.subtle, color: c.ink, fontSize: 11.5, fontWeight: '700', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  timeBadge: { color: c.muted, fontSize: 11.5, fontWeight: '600', marginLeft: 'auto' },
  cardTitle: { color: c.ink, fontSize: 16, fontWeight: '700', marginTop: 2 },
  cardMeta: { color: c.accentInk, fontSize: 12.5, fontWeight: '600' },
  snippet: { color: c.muted, fontSize: 13.5, lineHeight: 20, marginTop: 4 },
  moreBtn: { alignSelf: 'center', padding: 14, marginTop: 8 },
  moreText: { color: c.accentInk, fontWeight: '700', fontSize: 14 },
});
