import { useEffect, useState } from 'react';
import { Link } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PublicHeader, type Recording } from '@/components/public-site';
import { QrCodeSvg } from '@/components/qr-svg';
import { publicDesign as design } from '@/constants/public-design';
import { getInstantHome, subscribeCatalogUpdate } from '@/lib/instant-catalog';
import { fetchPublicJson } from '@/lib/public-api-cache';
import { normalizeRecordingTitle } from '@/lib/recording-title';
import { loadShiurInsights, type ShiurChazara, type ShiurSummary } from '@/lib/shiur-insights';

type HomeDigestPayload = {
  thisWeekParshaName?: string | null;
  thisWeekParshaRecordings?: Recording[];
};

const SITE_ORIGIN = 'https://shivti3.vercel.app';

export default function ParshaDigestPage() {
  const [home, setHome] = useState<HomeDigestPayload | null>(() => getInstantHome<HomeDigestPayload>() || null);
  const [summaries, setSummaries] = useState<Record<string, ShiurSummary>>({});
  const [chazara, setChazara] = useState<Record<string, ShiurChazara>>({});

  useEffect(() => {
    const unsub = subscribeCatalogUpdate(() => setHome((prev) => prev || getInstantHome<HomeDigestPayload>() || null));
    void fetchPublicJson<HomeDigestPayload>('/api/home?summary=1', 60_000)
      .then((data) => { if (data?.thisWeekParshaRecordings) setHome(data); })
      .catch(() => {});
    void loadShiurInsights().then((bundle) => {
      setSummaries(bundle.summaries);
      setChazara(bundle.chazara);
    });
    return unsub;
  }, []);

  const parshaName = home?.thisWeekParshaName || 'This Week’s Parsha';
  const recordings = home?.thisWeekParshaRecordings || [];

  const handlePrint = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.print();
  };

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      {Platform.OS === 'web' && (
        <style>{`
          @media print {
            body { background: #fff !important; }
            .digest-no-print, [data-testid="listening-dock"] { display: none !important; }
            .digest-sheet { box-shadow: none !important; border: 0 !important; padding: 0 !important; margin: 0 !important; max-width: none !important; }
            .digest-card { break-inside: avoid; page-break-inside: avoid; border: 1px solid #cbd5e1 !important; margin-bottom: 10px !important; padding: 12px !important; }
          }
        `}</style>
      )}
      <View style={styles.shell}>
        <View {...(Platform.OS === 'web' ? { className: 'digest-no-print' } as object : {})}>
          <PublicHeader />
          <View style={styles.topBar}>
            <Link href="/" asChild>
              <Pressable accessibilityRole="link" style={styles.backBtn}>
                <Text style={styles.backText}>← Back to Home</Text>
              </Pressable>
            </Link>
            <Pressable accessibilityRole="button" onPress={handlePrint} style={styles.printBtn}>
              <Text style={styles.printBtnText}>Print Erev Shabbos Digest</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.sheet} {...(Platform.OS === 'web' ? { className: 'digest-sheet' } as object : {})}>
          <View style={styles.mast}>
            <Text style={styles.kicker}>SHIVTI · EREV SHABBOS PARSHA DIGEST</Text>
            <Text accessibilityRole="header" style={styles.title}>{parshaName}</Text>
            <Text style={styles.subtitle}>
              {recordings.length} {recordings.length === 1 ? 'shiur' : 'shiurim'} · Scan any QR code to listen online, or dial the Hotline ID from any kosher phone.
            </Text>
          </View>

          {recordings.length === 0 ? (
            <Text style={styles.empty}>Loading this week’s Parsha shiurim…</Text>
          ) : (
            <View style={styles.list}>
              {recordings.map((rec, idx) => {
                const sum = summaries[rec.id];
                const ch = chazara[rec.id];
                const cleanTitle = sum?.title || normalizeRecordingTitle(rec.title);
                const shareUrl = `${SITE_ORIGIN}/recordings/${encodeURIComponent(rec.id)}`;
                const durationMin = rec.durationSeconds && rec.durationSeconds > 0
                  ? `${Math.round(rec.durationSeconds / 60)} min`
                  : '';
                return (
                  <View key={rec.id} style={styles.card} {...(Platform.OS === 'web' ? { className: 'digest-card' } as object : {})}>
                    <View style={styles.cardMain}>
                      <Text style={styles.cardMeta}>
                        {String(idx + 1).padStart(2, '0')} · {rec.rabbiName || 'Shivti'}
                        {durationMin ? ` · ${durationMin}` : ''}
                      </Text>
                      <Link href={`/recordings/${encodeURIComponent(rec.id)}` as never} asChild>
                        <Pressable accessibilityRole="link">
                          <Text style={styles.cardTitle}>{cleanTitle}</Text>
                        </Pressable>
                      </Link>
                      {sum?.subtitle ? (
                        <Text style={styles.cardSub}>{sum.subtitle}</Text>
                      ) : rec.description ? (
                        <Text style={styles.cardSub} numberOfLines={2}>{rec.description}</Text>
                      ) : null}
                      {ch && (
                        <View style={styles.chazaraMini}>
                          <Text style={styles.chazaraLabel}>Core Kasha: <Text style={styles.chazaraBody}>{ch.kasha}</Text></Text>
                          {ch.nafkaMina ? (
                            <Text style={styles.chazaraLabel}>Takeaway: <Text style={styles.chazaraBody}>{ch.nafkaMina}</Text></Text>
                          ) : null}
                        </View>
                      )}
                      <View style={styles.codesRow}>
                        <Text selectable style={styles.hotlinePill}>
                          {rec.hotlineId ? `Hotline ID · ${rec.hotlineId}#` : 'Online Audio'}
                        </Text>
                        <Text style={styles.urlText} numberOfLines={1}>{shareUrl}</Text>
                      </View>
                    </View>
                    <View style={styles.qrWrap}>
                      <QrCodeSvg value={shareUrl} size={78} />
                      <Text style={styles.qrCaption}>{rec.hotlineId ? `${rec.hotlineId}#` : 'Scan'}</Text>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const c = design.colors;
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: c.canvas },
  content: { paddingBottom: 160 },
  shell: { maxWidth: 940, width: '100%', alignSelf: 'center', paddingHorizontal: 20, paddingTop: 18 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 18, marginBottom: 16 },
  backBtn: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
  backText: { color: c.accentInk, fontSize: 13, fontWeight: '700' },
  printBtn: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: 11, backgroundColor: c.navy },
  printBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '800' },
  sheet: { backgroundColor: c.surface, borderRadius: 22, borderWidth: 1, borderColor: c.border, padding: 28 },
  mast: { borderBottomWidth: 2, borderBottomColor: c.navy, paddingBottom: 16, marginBottom: 20 },
  kicker: { color: c.accent, fontSize: 11, fontWeight: '800', letterSpacing: 1.6 },
  title: { color: c.ink, fontFamily: design.editorialFont, fontSize: 38, lineHeight: 44, marginTop: 6 },
  subtitle: { color: c.muted, fontSize: 13, lineHeight: 20, marginTop: 6 },
  empty: { color: c.muted, fontSize: 14, paddingVertical: 20 },
  list: { gap: 14 },
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: 16, borderWidth: 1, borderColor: c.border, borderRadius: 14, padding: 14, backgroundColor: c.canvas },
  cardMain: { flex: 1, minWidth: 0, gap: 4 },
  cardMeta: { color: c.accentInk, fontSize: 11, fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase' },
  cardTitle: { color: c.ink, fontFamily: design.editorialFont, fontSize: 20, lineHeight: 25 },
  cardSub: { color: c.muted, fontSize: 13, lineHeight: 19, marginTop: 2 },
  chazaraMini: { marginTop: 6, padding: 9, borderRadius: 8, backgroundColor: c.tint, gap: 3 },
  chazaraLabel: { color: c.accentInk, fontSize: 12, fontWeight: '800', lineHeight: 17 },
  chazaraBody: { color: c.ink, fontWeight: '400' },
  codesRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 6 },
  hotlinePill: { color: c.navy, backgroundColor: '#e2e8f0', fontSize: 11.5, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, fontVariant: ['tabular-nums'] },
  urlText: { color: c.muted, fontSize: 10.5, flexShrink: 1 },
  qrWrap: { alignItems: 'center', gap: 4 },
  qrCaption: { color: c.navy, fontSize: 10.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
