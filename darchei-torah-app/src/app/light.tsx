import { Link } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { PublicHeader } from '@/components/public-site';
import { useListenerActions, useListenerPlayback, useListenerStatus } from '@/components/listener-provider';
import { toListenerRecording } from '@/lib/public-recordings';
import { getInstantHome } from '@/lib/instant-catalog';
import { publicDesign as design } from '@/constants/public-design';

type LightItem = {
  id: string;
  title: string;
  rabbi: string;
  category: string;
  originalSec: number;
  lightSec: number;
  savedPct: number;
  cutExamples: number;
  deadAirSavedSec: number;
  hasAudioSkip: boolean;
  keepSegments?: Array<[number, number]>;
  preview: string;
};

type LightPayload = {
  totalShiurim: number;
  audioAutoSkipCount: number;
  items: LightItem[];
};

function mins(sec: number) {
  if (sec < 60) return `${Math.max(1, Math.round(sec))} sec`;
  return `${Math.round(sec / 60)} min`;
}

export default function ShivtiLightPage() {
  const [data, setData] = useState<LightPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [onlyAutoSkip, setOnlyAutoSkip] = useState(false);
  const [activeLightId, setActiveLightId] = useState<string | null>(null);
  const [limit, setLimit] = useState(30);

  const { play } = useListenerActions();
  const { activeRecording, isPlaying } = useListenerPlayback();
  const { player } = useListenerStatus();
  const segmentsRef = useRef<Array<[number, number]>>([]);

  useEffect(() => {
    let alive = true;
    fetch('/shivti-light.json')
      .then((r) => r.json() as Promise<LightPayload>)
      .then((json) => { if (alive) setData(json); })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  // Auto-skip dead air & trimmed side examples while playing a Shivti Light shiur.
  useEffect(() => {
    if (Platform.OS !== 'web' || !activeLightId || activeRecording?.id !== activeLightId || !isPlaying) return;
    const segs = segmentsRef.current;
    if (!segs.length) return;
    const timer = setInterval(() => {
      const t = player.currentTime;
      for (let i = 0; i < segs.length; i++) {
        const [s, e] = segs[i];
        if (t < s - 0.15) {
          void player.seekTo(s);
          return;
        }
        if (t >= s - 0.15 && t <= e + 0.15) {
          return;
        }
      }
      const last = segs[segs.length - 1];
      if (last && t > last[1] + 0.2) {
        player.pause();
      }
    }, 280);
    return () => clearInterval(timer);
  }, [activeLightId, activeRecording?.id, isPlaying, player]);

  const filtered = useMemo(() => {
    if (!data?.items) return [];
    const q = query.trim().toLowerCase();
    return data.items.filter((item) => {
      if (onlyAutoSkip && !item.hasAudioSkip) return false;
      if (q) {
        const hay = `${item.title} ${item.rabbi} ${item.category} ${item.preview}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, query, onlyAutoSkip]);

  function startLight(item: LightItem) {
    const recs = getInstantHome<{ recordings?: Array<any> }>()?.recordings || [];
    const rec = recs.find((r) => r.id === item.id);
    if (!rec) return;
    segmentsRef.current = item.keepSegments || [];
    setActiveLightId(item.id);
    const firstStart = item.keepSegments?.[0]?.[0] || 0;
    play(toListenerRecording(rec), [toListenerRecording(rec)], firstStart);
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.shell}>
        <PublicHeader />
        <View style={styles.hero}>
          <Text style={styles.eyebrow}>FULL TRANSCRIPT LIBRARY · CORE ONLY</Text>
          <Text style={styles.h1}>Shivti Quick</Text>
          <Text style={styles.sub}>
            All {data?.totalShiurim || 134} transcribed shiurim with empty air, verbal filler, announcements, and side examples trimmed out — so you can listen straight to the core shiur.
            {data?.audioAutoSkipCount ? ` ${data.audioAutoSkipCount} shiurim have automatic live audio-skipping.` : ''}
          </Text>
          <View style={styles.controlsRow}>
            <TextInput
              accessibilityLabel="Filter Shivti Quick shiurim"
              placeholder="Search title, rabbi, or topic…"
              placeholderTextColor={design.colors.muted}
              value={query}
              onChangeText={(v) => { setQuery(v); setLimit(30); }}
              style={styles.searchInput}
            />
            <Pressable
              accessibilityRole="button"
              onPress={() => setOnlyAutoSkip((v) => !v)}
              style={[styles.toggleBtn, onlyAutoSkip && styles.toggleBtnActive]}
            >
              <Text style={[styles.toggleText, onlyAutoSkip && styles.toggleTextActive]}>
                {onlyAutoSkip ? '✓ Auto-skip only' : 'Auto-skip audio only'}
              </Text>
            </Pressable>
          </View>
        </View>

        {activeLightId && activeRecording?.id === activeLightId && (
          <View style={styles.activeBanner}>
            <Text style={styles.activeBannerText}>
              Playing Shivti Quick: automatically skipping empty air &amp; trimmed examples.
            </Text>
            <Pressable onPress={() => { setActiveLightId(null); segmentsRef.current = []; }}>
              <Text style={styles.stopSkipText}>Play full original</Text>
            </Pressable>
          </View>
        )}

        {loading ? (
          <View style={styles.state}><ActivityIndicator size="large" color={design.colors.accent} /></View>
        ) : !filtered.length ? (
          <View style={styles.state}><Text style={styles.empty}>No shiurim match your filter.</Text></View>
        ) : (
          <View style={styles.list}>
            {filtered.slice(0, limit).map((item) => (
              <View key={item.id} style={styles.card}>
                <View style={styles.cardTop}>
                  <View style={{ flex: 1, minWidth: 200 }}>
                    <Text style={styles.cardTitle}>{item.title}</Text>
                    <Text style={styles.cardMeta}>{item.rabbi}{item.category ? ` · ${item.category}` : ''}</Text>
                  </View>
                  <View style={styles.badgeCol}>
                    <Text style={styles.timeLine}>{mins(item.originalSec)} → {mins(item.lightSec)}</Text>
                    <View style={styles.badges}>
                      {item.savedPct > 0 && <Text style={styles.savedBadge}>{item.savedPct}% shorter</Text>}
                      {item.hasAudioSkip && <Text style={styles.skipBadge}>Auto-skip audio</Text>}
                    </View>
                  </View>
                </View>
                {(item.cutExamples > 0 || item.deadAirSavedSec > 5) && (
                  <Text style={styles.cutInfo}>
                    Trimmed: {item.deadAirSavedSec > 5 ? `${mins(item.deadAirSavedSec)} dead air` : ''}
                    {item.deadAirSavedSec > 5 && item.cutExamples > 0 ? ' · ' : ''}
                    {item.cutExamples > 0 ? `${item.cutExamples} side example${item.cutExamples === 1 ? '' : 's'}/filler lines` : ''}
                  </Text>
                )}
                {item.preview ? <Text style={styles.preview} numberOfLines={2}>{item.preview}</Text> : null}
                <View style={styles.actions}>
                  {item.hasAudioSkip && Platform.OS === 'web' && (
                    <Pressable accessibilityRole="button" onPress={() => startLight(item)} style={styles.primaryBtn}>
                      <Text style={styles.primaryBtnText}>▶ Play Light</Text>
                    </Pressable>
                  )}
                  <Link href={`/recordings/${encodeURIComponent(item.id)}?study=transcript` as never} asChild>
                    <Pressable accessibilityRole="link" style={styles.secondaryBtn}>
                      <Text style={styles.secondaryBtnText}>Open Full Shiur & Transcript</Text>
                    </Pressable>
                  </Link>
                </View>
              </View>
            ))}
            {limit < filtered.length && (
              <Pressable onPress={() => setLimit((n) => n + 30)} style={styles.moreBtn}>
                <Text style={styles.moreText}>Show more ({filtered.length - limit} remaining)</Text>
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
  sub: { color: c.onNavy, fontSize: 15, lineHeight: 23, marginTop: 8, maxWidth: 740 },
  controlsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16, alignItems: 'center' },
  searchInput: { flex: 1, minWidth: 220, backgroundColor: c.surface, color: c.ink, borderRadius: 12, paddingHorizontal: 14, minHeight: 44, fontSize: 15 },
  toggleBtn: { borderRadius: 12, borderWidth: 1, borderColor: '#49b4af', paddingHorizontal: 14, minHeight: 44, justifyContent: 'center', backgroundColor: '#1b3c56' },
  toggleBtnActive: { backgroundColor: '#159b95' },
  toggleText: { color: '#eaf7f5', fontWeight: '700', fontSize: 13.5 },
  toggleTextActive: { color: '#fff' },
  activeBanner: { marginTop: 14, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, backgroundColor: c.tint, borderWidth: 1, borderColor: c.accent, borderRadius: 14, padding: 12 },
  activeBannerText: { color: c.accentInk, fontSize: 13.5, fontWeight: '700' },
  stopSkipText: { color: c.accentInk, fontSize: 13, fontWeight: '800', textDecorationLine: 'underline' },
  state: { padding: 36, alignItems: 'center', backgroundColor: c.surface, borderRadius: 18, marginTop: 18 },
  empty: { color: c.muted, fontSize: 15 },
  list: { gap: 12, marginTop: 18 },
  card: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: 16, padding: 16, gap: 6 },
  cardTop: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
  cardTitle: { color: c.ink, fontSize: 16.5, fontWeight: '700' },
  cardMeta: { color: c.accentInk, fontSize: 12.5, fontWeight: '600', marginTop: 2 },
  badgeCol: { alignItems: 'flex-end', gap: 4 },
  timeLine: { color: c.ink, fontSize: 13.5, fontWeight: '700' },
  badges: { flexDirection: 'row', gap: 6 },
  savedBadge: { backgroundColor: c.tint, color: c.accentInk, fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  skipBadge: { backgroundColor: '#dcfce7', color: '#166534', fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  cutInfo: { color: c.muted, fontSize: 12.5, fontWeight: '600' },
  preview: { color: c.muted, fontSize: 13.5, lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  primaryBtn: { backgroundColor: c.accent, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  secondaryBtn: { backgroundColor: c.canvas, borderWidth: 1, borderColor: c.border, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  secondaryBtnText: { color: c.ink, fontWeight: '700', fontSize: 13 },
  moreBtn: { alignSelf: 'center', padding: 14, marginTop: 8 },
  moreText: { color: c.accentInk, fontWeight: '700', fontSize: 14 },
});
