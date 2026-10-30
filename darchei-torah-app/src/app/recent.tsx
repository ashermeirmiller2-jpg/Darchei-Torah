import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';

import { useListener, type ListenerRecording } from '@/components/listener-provider';
import { loadListenerRecordings } from '@/lib/public-recordings';

export default function RecentlyPlayedScreen() {
  const { recent, positions, play, activeRecording, status } = useListener();
  const [recordings, setRecordings] = useState<ListenerRecording[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    loadListenerRecordings()
      .then(setRecordings)
      .catch(() => setError('Recently played recordings could not be loaded. Check your connection and try again.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { void load(); }, [load]);

  const items = useMemo(
    () => recent.map((id) => recordings.find((recording) => recording.id === id)).filter((recording): recording is ListenerRecording => Boolean(recording)),
    [recent, recordings],
  );

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.eyebrow}>YOUR LIBRARY</Text>
        <Text style={styles.title}>Recently Played</Text>
        {loading ? <ActivityIndicator color="#2d6cdf" style={styles.loading} /> : error ? (
          <View style={styles.errorPanel}><Text style={styles.error}>{error}</Text><Pressable onPress={load} style={styles.retry}><Text style={styles.retryText}>Try again</Text></Pressable></View>
        ) : items.length === 0 ? <Text style={styles.empty}>Recordings you start playing will appear here.</Text> : items.map((recording) => {
          const active = activeRecording?.id === recording.id;
          const position = Number(positions[recording.id]);
          return <View key={recording.id} style={styles.row}>
            {recording.coverUrl ? <Image source={{ uri: recording.coverUrl }} style={styles.artwork} /> : <View style={[styles.artwork, styles.artworkFallback]} />}
            <View style={styles.copy}><Text style={styles.recordingTitle}>{recording.title}</Text>{recording.recordedDateLabel ? <Text style={styles.meta}>{recording.recordedDateLabel}</Text> : null}<Text style={styles.meta}>{recording.speaker}{recording.durationSeconds && recording.durationSeconds > 0 ? ` · ${formatTime(recording.durationSeconds)}` : ''}{position > 0 ? ` · Resume at ${formatTime(position)}` : ''}</Text></View>
            <Pressable onPress={() => play(recording, items)} style={styles.play}><Text style={styles.playText}>{active && status.playing ? 'Ⅱ' : '▶'}</Text></Pressable>
          </View>;
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  safe: { backgroundColor: '#f4f8ff', flex: 1 },
  container: { padding: 22, paddingBottom: 130 },
  eyebrow: { color: '#2d6cdf', fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
  title: { color: '#142950', fontSize: 30, fontWeight: '700', marginTop: 7 },
  loading: { marginTop: 40 },
  empty: { color: '#5b6e8d', marginTop: 32 },
  errorPanel: { backgroundColor: '#ffffff', borderColor: '#bfd4ff', borderRadius: 12, borderWidth: 1, marginTop: 24, padding: 16 },
  error: { color: '#8f2d2d', lineHeight: 20 },
  retry: { alignSelf: 'flex-start', backgroundColor: '#2d6cdf', borderRadius: 8, marginTop: 12, paddingHorizontal: 12, paddingVertical: 9 },
  retryText: { color: '#ffffff', fontWeight: '800' },
  row: { alignItems: 'center', backgroundColor: '#ffffff', borderColor: '#dfeaf7', borderRadius: 10, borderWidth: 1, flexDirection: 'row', gap: 12, marginTop: 12, padding: 14 },
  artwork: { backgroundColor: '#edf5ff', borderRadius: 8, height: 52, width: 52 }, artworkFallback: { opacity: 0.65 },
  copy: { flex: 1 },
  recordingTitle: { color: '#142950', fontSize: 14, fontWeight: '700' },
  meta: { color: '#5b6e8d', fontSize: 11, marginTop: 5 },
  play: { alignItems: 'center', backgroundColor: '#2d6cdf', borderRadius: 20, height: 40, justifyContent: 'center', width: 40 },
  playText: { color: '#ffffff', fontWeight: '800' },
});
