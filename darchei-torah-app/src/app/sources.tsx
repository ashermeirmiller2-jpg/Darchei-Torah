import { useEffect, useMemo, useState } from 'react';
import { Link } from 'expo-router';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { PublicHeader } from '@/components/public-site';
import { publicDesign as design } from '@/constants/public-design';
import { formatChapterTime, type ShiurSourceRef } from '@/lib/shiur-insights';
import { SourceReaderModal } from '@/components/source-reader-modal';

type SourceCitation = {
  id: string;
  rabbi: string;
  title: string;
  startSec: number;
};

type SourceIndexEntry = {
  ref: string;
  label: string;
  heRef?: string;
  url: string;
  category: string;
  shiurim: SourceCitation[];
};

type SourcesPayload = {
  stats?: {
    transcriptsWithSources: number;
    verifiedUniqueSources: number;
    totalCitations: number;
  };
  index?: SourceIndexEntry[];
};

const CATEGORIES = ['All', 'Tanach', 'Gemara', 'Rishonim', 'Halacha', 'Mussar', 'Midrash'];

export default function SourcesIndexPage() {
  const [data, setData] = useState<SourcesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('All');
  const [limit, setLimit] = useState(60);
  const [activeSource, setActiveSource] = useState<ShiurSourceRef | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web') { setLoading(false); return; }
    fetch('/shivti-sources.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => setData(json))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const entries = data?.index || [];
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (cat !== 'All' && entry.category.toLowerCase() !== cat.toLowerCase()) return false;
      if (!q) return true;
      return (
        entry.ref.toLowerCase().includes(q) ||
        entry.label.toLowerCase().includes(q) ||
        (entry.heRef || '').includes(query.trim()) ||
        entry.shiurim.some((s) => s.title.toLowerCase().includes(q) || s.rabbi.toLowerCase().includes(q))
      );
    });
  }, [data, query, cat]);

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.shell}>
        <PublicHeader />
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>VERIFIED ON SEFARIA.ORG</Text>
          <Text accessibilityRole="header" style={styles.title}>Browse by Source</Text>
          <Text style={styles.subtitle}>
            Every cited Gemara, Rashi, Ramban, Rambam, Pasuk, and Shulchan Aruch extracted from our transcripts and live-verified on Sefaria.
          </Text>
          {data?.stats && (
            <View style={styles.statsRow}>
              <Text style={styles.statPill}>{data.stats.verifiedUniqueSources} verified sources</Text>
              <Text style={styles.statPill}>{data.stats.totalCitations} citations</Text>
              <Text style={styles.statPill}>{data.stats.transcriptsWithSources} shiurim</Text>
            </View>
          )}
          <TextInput
            accessibilityLabel="Filter verified sources"
            placeholder="Search a source, sefer, or Rabbi (e.g. Kiddushin, Ramban, Genesis 45)…"
            placeholderTextColor={design.colors.muted}
            value={query}
            onChangeText={(v) => { setQuery(v); setLimit(60); }}
            style={styles.input}
          />
        </View>

        <View style={styles.chips}>
          {CATEGORIES.map((cName) => (
            <Pressable
              key={cName}
              accessibilityRole="button"
              accessibilityState={{ selected: cat === cName }}
              onPress={() => { setCat(cName); setLimit(60); }}
              style={[styles.chip, cat === cName && styles.chipActive]}
            >
              <Text style={[styles.chipText, cat === cName && styles.chipTextActive]}>{cName}</Text>
            </Pressable>
          ))}
        </View>

        {loading ? (
          <View style={styles.state}><ActivityIndicator size="large" color={design.colors.accent} /></View>
        ) : !filtered.length ? (
          <View style={styles.state}><Text style={styles.empty}>No matching verified sources found.</Text></View>
        ) : (
          <View style={styles.list}>
            <Text style={styles.countNote}>Showing {Math.min(limit, filtered.length)} of {filtered.length} sources</Text>
            {filtered.slice(0, limit).map((entry) => (
              <View key={entry.ref} style={styles.card}>
                <View style={styles.cardTop}>
                  <View style={styles.cardTitleWrap}>
                    <Text style={styles.sourceRef}>{entry.label}</Text>
                    <Text style={styles.sourceMeta}>
                      {entry.ref}
                      {entry.heRef ? ` · ${entry.heRef}` : ''}
                      {` · ${entry.category}`}
                    </Text>
                  </View>
                  {Platform.OS === 'web' && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setActiveSource({ label: entry.label, ref: entry.ref, heRef: entry.heRef, url: entry.url, category: entry.category })}
                        style={{
                          backgroundColor: '#086368',
                          borderRadius: 999,
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                        }}
                      >
                        <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '700' }}>Interlinear &amp; Translation</Text>
                      </Pressable>
                      <a
                        href={entry.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          backgroundColor: '#edf5f4',
                          color: '#086368',
                          border: '1px solid #bad0d0',
                          borderRadius: 999,
                          padding: '6px 12px',
                          fontSize: 12,
                          fontWeight: 700,
                          textDecoration: 'none',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        Sefaria ↗
                      </a>
                    </View>
                  )}
                </View>
                <View style={styles.citations}>
                  {entry.shiurim.map((s, idx) => (
                    <Link
                      key={`${entry.ref}-${s.id}-${idx}`}
                      href={`/recordings/${encodeURIComponent(s.id)}?t=${s.startSec}&study=transcript` as never}
                      asChild
                    >
                      <Pressable accessibilityRole="link" style={styles.citationRow}>
                        <Text style={styles.citationRabbi}>{s.rabbi}</Text>
                        <Text style={styles.citationTitle} numberOfLines={1}>{s.title}</Text>
                        {s.startSec > 0 && <Text style={styles.citationTime}>{formatChapterTime(s.startSec)}</Text>}
                      </Pressable>
                    </Link>
                  ))}
                </View>
              </View>
            ))}
            {limit < filtered.length && (
              <Pressable accessibilityRole="button" onPress={() => setLimit((n) => n + 60)} style={styles.moreBtn}>
                <Text style={styles.moreText}>Show more ({filtered.length - limit} remaining)</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>
      {Platform.OS === 'web' && activeSource && (
        <SourceReaderModal source={activeSource} onClose={() => setActiveSource(null)} />
      )}
    </ScrollView>
  );
}

const c = design.colors;
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: c.canvas },
  content: { paddingBottom: 200 },
  shell: { maxWidth: 1120, width: '100%', alignSelf: 'center', paddingHorizontal: 20, paddingTop: 18 },
  hero: { marginTop: 28, borderRadius: 24, backgroundColor: c.navy, padding: 26, gap: 10 },
  eyebrow: { color: c.mint, fontSize: 11, fontWeight: '800', letterSpacing: 1.6 },
  title: { color: '#ffffff', fontFamily: design.editorialFont, fontSize: 38, lineHeight: 44 },
  subtitle: { color: c.onNavy, fontSize: 15, lineHeight: 22, maxWidth: 720 },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  statPill: { color: c.mint, backgroundColor: c.navyRaised, fontSize: 12, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  input: { backgroundColor: '#ffffff', color: c.ink, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, marginTop: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 20, marginBottom: 14 },
  chip: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  chipActive: { backgroundColor: c.tint, borderColor: c.accent },
  chipText: { color: c.ink, fontSize: 13, fontWeight: '600' },
  chipTextActive: { color: c.accentInk, fontWeight: '800' },
  state: { padding: 40, alignItems: 'center' },
  empty: { color: c.muted, fontSize: 14 },
  countNote: { color: c.muted, fontSize: 12.5, marginBottom: 6 },
  list: { gap: 12 },
  card: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: 16, padding: 16, gap: 10 },
  cardTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  cardTitleWrap: { flex: 1, minWidth: 200 },
  sourceRef: { color: c.ink, fontFamily: design.editorialFont, fontSize: 20, lineHeight: 25 },
  sourceMeta: { color: c.muted, fontSize: 12, marginTop: 2 },
  citations: { gap: 6 },
  citationRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, paddingHorizontal: 10, borderRadius: 10, backgroundColor: c.canvas, borderWidth: 1, borderColor: c.border },
  citationRabbi: { color: c.accentInk, fontSize: 12, fontWeight: '700', minWidth: 125 },
  citationTitle: { color: c.ink, fontSize: 13, flex: 1 },
  citationTime: { color: c.accentInk, backgroundColor: c.tint, fontSize: 11.5, fontWeight: '800', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, fontVariant: ['tabular-nums'] },
  moreBtn: { alignSelf: 'center', paddingVertical: 12, paddingHorizontal: 20, borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, marginTop: 8 },
  moreText: { color: c.accentInk, fontSize: 13, fontWeight: '700' },
});
