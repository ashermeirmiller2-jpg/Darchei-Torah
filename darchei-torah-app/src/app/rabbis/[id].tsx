import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useListener, type ListenerRecording } from '@/components/listener-provider';
import { apiUrl } from '@/lib/api';
import { normalizeRecordingTitle } from '@/lib/recording-title';

type Rabbi = { id: string; name: string; description: string; biography: string; photoUrl: string | null };
type Folder = { id: string; name: string };
type Recording = { id: string; title: string; name: string; category?: string; streamUrl: string; coverUrl?: string | null; rabbiName?: string | null; folderPath?: Folder[] };

export default function RabbiProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { status, activeRecording, play } = useListener();
  const [rabbi, setRabbi] = useState<Rabbi | null>(null);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(apiUrl(`/api/rabbis/${encodeURIComponent(id || '')}`))
      .then(async (response) => {
        const payload = await response.json() as { rabbi?: Rabbi; recordings?: Recording[]; error?: string };
        if (!response.ok || !payload.rabbi) throw new Error(payload.error || 'Rabbi not found');
        setRabbi(payload.rabbi);
        setRecordings(payload.recordings || []);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Unable to load profile'))
      .finally(() => setLoading(false));
  }, [id]);

  const toListenerRecording = (recording: Recording): ListenerRecording => ({
    id: recording.id,
    title: normalizeRecordingTitle(recording.title || recording.name),
    speaker: recording.rabbiName || rabbi?.name || 'Darchei Torah',
    category: recording.category || 'Torah',
    source: apiUrl(recording.streamUrl),
    coverUrl: recording.coverUrl ? apiUrl(recording.coverUrl) : null,
    coverAsset: require('@/assets/shiur-covers/fallback.png'),
  });
  const groups = useMemo(() => {
    const result = new Map<string, Recording[]>();
    for (const recording of recordings) {
      const path = recording.folderPath?.slice(1).map((folder) => folder.name).join(' / ') || 'Shiurim';
      result.set(path, [...(result.get(path) || []), recording]);
    }
    return [...result.entries()];
  }, [recordings]);

  if (loading) return <View style={styles.loading}><ActivityIndicator color="#2d6cdf" /></View>;
  if (error || !rabbi) return <View style={styles.loading}><Text style={styles.error}>{error || 'Rabbi not found'}</Text></View>;

  return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.container}>
    <Pressable onPress={() => router.back()}><Text style={styles.back}>‹ Back</Text></Pressable>
    {rabbi.photoUrl ? <Image source={{ uri: apiUrl(rabbi.photoUrl) }} style={styles.photo} /> : <View style={styles.photo}><Text style={styles.initials}>{rabbi.name.slice(0, 2).toUpperCase()}</Text></View>}
    <Text style={styles.eyebrow}>RABBI PROFILE</Text><Text style={styles.title}>{rabbi.name}</Text>
    <Text style={styles.description}>{rabbi.description}</Text>
    {rabbi.biography ? <Text style={styles.body}>{rabbi.biography}</Text> : null}
    <Text style={styles.heading}>{recordings.length} Shiurim</Text>
    {groups.map(([path, entries]) => <View key={path} style={styles.group}><Text style={styles.groupTitle}>{path}</Text>{entries.map((recording) => {
      const listenerRecording = toListenerRecording(recording);
      const active = activeRecording?.id === recording.id;
      return <View key={recording.id} style={styles.recording}><View style={styles.recordingCopy}><Text style={styles.recordingTitle}>{normalizeRecordingTitle(recording.title || recording.name)}</Text><Text style={styles.recordingMeta}>{recording.category || 'Torah'}</Text></View><Pressable accessibilityLabel={`${active && status.playing ? 'Pause' : 'Play'} ${normalizeRecordingTitle(recording.title || recording.name)}`} onPress={() => play(listenerRecording, entries.map(toListenerRecording))} style={styles.play}><Text style={styles.playText}>{active && status.playing ? 'Ⅱ' : '▶'}</Text></Pressable></View>;
    })}</View>)}
    {!recordings.length ? <Text style={styles.body}>No recordings are available yet.</Text> : null}
  </ScrollView></SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { backgroundColor: '#f4f8ff', flex: 1 }, loading: { alignItems: 'center', backgroundColor: '#f4f8ff', flex: 1, justifyContent: 'center', padding: 24 },
  container: { padding: 22, paddingBottom: 48 }, back: { color: '#1d4ea8', fontSize: 14, fontWeight: '700', marginBottom: 20 },
  photo: { alignItems: 'center', alignSelf: 'center', backgroundColor: '#dfeaf7', borderRadius: 100, height: 148, justifyContent: 'center', overflow: 'hidden', width: 148 },
  initials: { color: '#2d6cdf', fontSize: 42, fontWeight: '800' }, eyebrow: { color: '#2d6cdf', fontSize: 10, fontWeight: '800', letterSpacing: 1.5, marginTop: 22 },
  title: { color: '#142950', fontSize: 30, fontWeight: '800', marginTop: 8 }, description: { color: '#415678', fontSize: 15, lineHeight: 23, marginTop: 10 },
  heading: { color: '#142950', fontSize: 20, fontWeight: '800', marginTop: 28 }, body: { color: '#5b6e8d', fontSize: 14, lineHeight: 22, marginTop: 12 },
  group: { marginTop: 20 }, groupTitle: { color: '#2d6cdf', fontSize: 13, fontWeight: '800' },
  recording: { alignItems: 'center', backgroundColor: '#ffffff', borderColor: '#dfeaf7', borderRadius: 12, borderWidth: 1, flexDirection: 'row', marginTop: 8, padding: 13 },
  recordingCopy: { flex: 1 }, recordingTitle: { color: '#142950', fontSize: 14, fontWeight: '700' }, recordingMeta: { color: '#5b6e8d', fontSize: 11, marginTop: 5 },
  play: { alignItems: 'center', backgroundColor: '#2d6cdf', borderRadius: 20, height: 40, justifyContent: 'center', width: 40 }, playText: { color: '#ffffff', fontWeight: '800' }, error: { color: '#b42318', textAlign: 'center' },
});
