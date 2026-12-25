// Shivti Quick pilot — ISOLATED side project (branch shivti-quick).
// New file only; no existing feature touched. Delete this file +
// src/app/quick/ + src/lib/shivti-quick-data.ts to remove completely.
import { Link } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { QUICK_SHIURIM } from '@/lib/shivti-quick-data';

function mins(sec: number) {
  return `${Math.round(sec / 60)} min`;
}

export default function ShivtiQuickPage() {
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.inner}>
      <Text style={styles.h1}>⚡ Shivti Quick</Text>
      <Text style={styles.sub}>
        Same shiur, extra parts cut out — mumbling, repeated examples, side stories and chatter
        removed from the audio. Pilot: {QUICK_SHIURIM.length} shiurim. The full original is always
        one tap away.
      </Text>
      {QUICK_SHIURIM.map((s) => {
        const saved = Math.round((1 - s.quickSeconds / s.originalSeconds) * 100);
        return (
          <Link key={s.id} href={`/quick/${s.id}`} asChild>
            <Pressable style={styles.card}>
              <Text style={styles.title}>{s.title}</Text>
              <Text style={styles.rabbi}>{s.rabbi}</Text>
              <View style={styles.row}>
                <Text style={styles.times}>
                  {mins(s.originalSeconds)} → {mins(s.quickSeconds)}
                </Text>
                <Text style={styles.badge}>{saved}% shorter</Text>
              </View>
              <Text style={styles.cut}>Cut: {s.cutSummary}</Text>
            </Pressable>
          </Link>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f8fafc' },
  inner: { padding: 20, maxWidth: 760, width: '100%', alignSelf: 'center', gap: 12 },
  h1: { fontSize: 30, fontWeight: '800', color: '#0f172a' },
  sub: { fontSize: 15, lineHeight: 22, color: '#475569', marginBottom: 8 },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 4,
  },
  title: { fontSize: 17, fontWeight: '700', color: '#0f172a' },
  rabbi: { fontSize: 14, color: '#64748b' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  times: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  badge: {
    fontSize: 12,
    fontWeight: '800',
    color: '#166534',
    backgroundColor: '#dcfce7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  cut: { fontSize: 13, lineHeight: 19, color: '#64748b', marginTop: 4 },
});
