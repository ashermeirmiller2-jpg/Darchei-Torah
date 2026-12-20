import { Link } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PublicHeader } from '@/components/public-site';
import { publicDesign as design } from '@/constants/public-design';

type DafHit = {
  recordingId: string;
  title: string;
  rabbi: string;
  category: string;
  startSec: number;
  source: 'transcript' | 'title';
  snippet: string;
};

type DafIndexPayload = {
  totalDafs: number;
  totalLinks: number;
  masechtaCounts: Record<string, { dafs: number; shiurLinks: number }>;
  byMasechta: Record<string, Record<string, DafHit[]>>;
};

function fmtTime(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export default function DafBrowsePage() {
  const [data, setData] = useState<DafIndexPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [masechta, setMasechta] = useState('Kiddushin');
  const [selectedDaf, setSelectedDaf] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/shivti-daf-index.json')
      .then((r) => r.json() as Promise<DafIndexPayload>)
      .then((json) => {
        if (!alive) return;
        setData(json);
        const firstMas = json?.byMasechta?.Kiddushin ? 'Kiddushin' : Object.keys(json?.byMasechta || {})[0];
        if (firstMas) {
          setMasechta(firstMas);
          const firstDaf = Object.keys(json.byMasechta[firstMas] || {})[0] || null;
          setSelectedDaf(firstDaf);
        }
      })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const masechtot = useMemo(() => {
    if (!data?.masechtaCounts) return [];
    return Object.entries(data.masechtaCounts).sort((a, b) =>
      Number(b[0] === 'Kiddushin') - Number(a[0] === 'Kiddushin') || b[1].shiurLinks - a[1].shiurLinks
    );
  }, [data]);

  const dafs = useMemo(() => {
    if (!data?.byMasechta?.[masechta]) return [];
    return Object.entries(data.byMasechta[masechta]);
  }, [data, masechta]);

  const activeHits = useMemo(() => {
    if (!data?.byMasechta?.[masechta] || !selectedDaf) return [];
    return data.byMasechta[masechta][selectedDaf] || [];
  }, [data, masechta, selectedDaf]);

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.shell}>
        <PublicHeader />
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>GEMARA NAVIGATION</Text>
          <Text style={styles.h1}>Browse by Daf / Amud</Text>
          <Text style={styles.sub}>
            Pick a masechta and tap any daf/amud to see every shiur that touches it — with a direct link to the minute that daf starts.
            {data ? ` (${data.totalDafs} daf pages · ${data.totalLinks} shiur links)` : ''}
          </Text>
        </View>

        {loading ? (
          <View style={styles.state}><ActivityIndicator size="large" color={design.colors.accent} /></View>
        ) : (
          <>
            <View style={styles.box}>
              <Text style={styles.sectionLabel}>1. Choose Masechta</Text>
              <View style={styles.chips}>
                {masechtot.map(([name, counts]) => (
                  <Pressable
                    key={name}
                    accessibilityRole="button"
                    onPress={() => {
                      setMasechta(name);
                      const first = Object.keys(data?.byMasechta?.[name] || {})[0] || null;
                      setSelectedDaf(first);
                    }}
                    style={[styles.chip, masechta === name && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, masechta === name && styles.chipTextActive]}>
                      {name} ({counts.shiurLinks})
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.box}>
              <Text style={styles.sectionLabel}>2. Pick a Daf / Amud in {masechta}</Text>
              <View style={styles.dafGrid}>
                {dafs.map(([daf, hits]) => {
                  const active = selectedDaf === daf;
                  return (
                    <Pressable
                      key={daf}
                      accessibilityRole="button"
                      onPress={() => setSelectedDaf(daf)}
                      style={[styles.dafTile, active && styles.dafTileActive]}
                    >
                      <Text style={[styles.dafText, active && styles.dafTextActive]}>{daf}</Text>
                      <Text style={[styles.dafCount, active && styles.dafTextActive]}>
                        {hits.length} {hits.length === 1 ? 'shiur' : 'shiurim'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {selectedDaf && (
              <View style={styles.resultsBox}>
                <Text style={styles.resultsTitle}>{masechta} {selectedDaf} — {activeHits.length} shiur{activeHits.length === 1 ? '' : 'im'}</Text>
                <View style={styles.hitList}>
                  {activeHits.map((hit, idx) => (
                    <Link
                      key={`${hit.recordingId}-${hit.startSec}-${idx}`}
                      href={`/recordings/${encodeURIComponent(hit.recordingId)}${hit.startSec > 0 ? `?t=${hit.startSec}&study=transcript` : ''}` as never}
                      asChild
                    >
                      <Pressable accessibilityRole="link" style={styles.hitCard}>
                        <View style={styles.hitTop}>
                          <Text style={styles.hitMeta}>{hit.rabbi}{hit.category ? ` · ${hit.category}` : ''}</Text>
                          {hit.startSec > 0 ? (
                            <Text style={styles.jumpBadge}>Jump to {fmtTime(hit.startSec)}</Text>
                          ) : (
                            <Text style={styles.titleBadge}>Open shiur</Text>
                          )}
                        </View>
                        <Text style={styles.hitTitle}>{hit.title}</Text>
                        {hit.snippet ? <Text style={styles.hitSnippet} numberOfLines={3}>{hit.snippet}</Text> : null}
                      </Pressable>
                    </Link>
                  ))}
                </View>
              </View>
            )}
          </>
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
  sub: { color: c.onNavy, fontSize: 15, lineHeight: 23, marginTop: 8, maxWidth: 740 },
  state: { padding: 36, alignItems: 'center', backgroundColor: c.surface, borderRadius: 18, marginTop: 18 },
  box: { marginTop: 18, backgroundColor: c.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border, padding: 18, gap: 10 },
  sectionLabel: { color: c.ink, fontSize: 14, fontWeight: '800' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { backgroundColor: c.canvas, borderWidth: 1, borderColor: c.border, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 8 },
  chipActive: { backgroundColor: c.tint, borderColor: c.accent },
  chipText: { color: c.ink, fontSize: 13.5, fontWeight: '600' },
  chipTextActive: { color: c.accentInk, fontWeight: '700' },
  dafGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  dafTile: { minWidth: 96, backgroundColor: c.canvas, borderWidth: 1, borderColor: c.border, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12, alignItems: 'center', gap: 2 },
  dafTileActive: { backgroundColor: c.accent, borderColor: c.accent },
  dafText: { color: c.ink, fontSize: 17, fontWeight: '800' },
  dafCount: { color: c.muted, fontSize: 11.5, fontWeight: '600' },
  dafTextActive: { color: '#fff' },
  resultsBox: { marginTop: 18, backgroundColor: c.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border, padding: 18, gap: 12 },
  resultsTitle: { color: c.ink, fontSize: 20, fontWeight: '700' },
  hitList: { gap: 10 },
  hitCard: { backgroundColor: c.canvas, borderWidth: 1, borderColor: c.border, borderRadius: 14, padding: 14, gap: 4 },
  hitTop: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  hitMeta: { color: c.accentInk, fontSize: 12.5, fontWeight: '700' },
  jumpBadge: { backgroundColor: c.tint, color: c.accentInk, fontSize: 12, fontWeight: '800', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  titleBadge: { backgroundColor: c.subtle, color: c.ink, fontSize: 12, fontWeight: '700', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  hitTitle: { color: c.ink, fontSize: 15.5, fontWeight: '700' },
  hitSnippet: { color: c.muted, fontSize: 13, lineHeight: 19 },
});
