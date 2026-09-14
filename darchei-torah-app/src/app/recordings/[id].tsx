import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useListener } from '@/components/listener-provider';
import { toListenerRecording } from '@/lib/public-recordings';
import { apiUrl } from '@/lib/api';

type Recording = { id: string; name: string; title?: string; streamUrl: string; coverUrl?: string | null; rabbiName?: string | null; category?: string; description?: string };
export default function RecordingDetailsPage() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { play, isFavorite, toggleFavorite } = useListener();
  const [recording, setRecording] = useState<Recording | null>(null);
  const [related, setRelated] = useState<Recording[]>([]);
  useEffect(() => { fetch(apiUrl(`/api/recording-details/${encodeURIComponent(id || '')}`)).then((response) => response.json()).then((payload: { recording?: Recording; related?: Recording[] }) => { setRecording(payload.recording || null); setRelated(payload.related || []); }).catch(() => setRecording(null)); }, [id]);
  if (!recording) return <View style={styles.loading}><ActivityIndicator color="#b56a3b" /></View>;
  const title = recording.title || recording.name;
  return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.container}><Text style={styles.eyebrow}>RECORDING</Text><Text style={styles.title}>{title}</Text><Text style={styles.meta}>{recording.rabbiName || 'Darchei Torah'}{recording.category ? ` · ${recording.category}` : ''}</Text>{recording.description && <Text style={styles.description}>{recording.description}</Text>}<View style={styles.actions}><Pressable onPress={() => play(toListenerRecording(recording), [toListenerRecording(recording), ...related.map(toListenerRecording)])} style={styles.primary}><Text style={styles.primaryText}>▶  Play recording</Text></Pressable><Pressable onPress={() => toggleFavorite(recording.id)} style={styles.secondary}><Text style={styles.secondaryText}>{isFavorite(recording.id) ? '★ Saved' : '☆ Save'}</Text></Pressable></View>{related.length > 0 && <><Text style={styles.heading}>Related recordings</Text>{related.map((item) => <Pressable key={item.id} onPress={() => play(toListenerRecording(item), related.map(toListenerRecording))} style={styles.related}><Text style={styles.relatedTitle}>{item.title || item.name}</Text><Text style={styles.relatedMeta}>{item.rabbiName || 'Darchei Torah'}</Text></Pressable>)}</>}</ScrollView></SafeAreaView>;
}
const styles = StyleSheet.create({ safe: { backgroundColor: '#101317', flex: 1 }, loading: { alignItems: 'center', backgroundColor: '#101317', flex: 1, justifyContent: 'center' }, container: { padding: 24, paddingBottom: 100 }, eyebrow: { color: '#D9A56B', fontSize: 10, fontWeight: '800', letterSpacing: 1.5 }, title: { color: '#F2EEE7', fontSize: 30, fontWeight: '700', marginTop: 10 }, meta: { color: '#D9A56B', marginTop: 8 }, description: { color: '#A7ADB5', fontSize: 15, lineHeight: 23, marginTop: 22 }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 26 }, primary: { backgroundColor: '#D9A56B', borderRadius: 8, paddingHorizontal: 15, paddingVertical: 12 }, primaryText: { color: '#101317', fontWeight: '800' }, secondary: { borderColor: '#4A535C', borderRadius: 8, borderWidth: 1, paddingHorizontal: 15, paddingVertical: 12 }, secondaryText: { color: '#F2EEE7', fontWeight: '700' }, heading: { color: '#F2EEE7', fontSize: 20, fontWeight: '700', marginTop: 34 }, related: { borderBottomColor: '#303740', borderBottomWidth: 1, paddingVertical: 14 }, relatedTitle: { color: '#F2EEE7', fontWeight: '700' }, relatedMeta: { color: '#89909A', fontSize: 12, marginTop: 4 } });
