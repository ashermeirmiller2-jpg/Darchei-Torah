import { publicDesign as design } from '@/constants/public-design';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { PublicHeader } from '@/components/public-site';
import { ContributorFooter } from '@/components/contributor-footer';
import { getShiurSkipSeconds, useListenerActions, useListenerLibrary, useListenerPlayback, type ListenerRecording } from '@/components/listener-provider';
import { getInstantListenerRecordings, loadListenerRecordings } from '@/lib/public-recordings';
import { subscribeCatalogUpdate } from '@/lib/instant-catalog';

export default function FavoritesScreen() {
  const { favorites } = useListenerLibrary();
  const { toggleFavorite, play, seekTo, resumePlayback } = useListenerActions();
  const { activeRecording, isPlaying } = useListenerPlayback();
  const [recordings, setRecordings] = useState<ListenerRecording[]>(() => getInstantListenerRecordings());
  const [loading, setLoading] = useState(() => !getInstantListenerRecordings().length);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => subscribeCatalogUpdate(() => {
    const next = getInstantListenerRecordings();
    if (next.length) {
      setRecordings(next);
      setLoading(false);
    }
  }), []);
  const load = useCallback(() => {
    const hasInitial = getInstantListenerRecordings().length > 0;
    setLoading(!hasInitial);
    setError(null);
    loadListenerRecordings()
      .then(setRecordings)
      .catch(() => { if (!hasInitial) setError('The Shivti library could not be reached. Check your connection and try again.'); })
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { void load(); }, [load]);
  const items = useMemo(() => {
    const favSet = new Set(favorites);
    return recordings.filter((recording) => favSet.has(recording.id));
  }, [favorites, recordings]);
  return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.container}><PublicHeader /><Text style={styles.eyebrow}>YOUR LIBRARY</Text><Text style={styles.title}>Library</Text><View style={styles.tabs}><View style={[styles.tab, styles.tabActive]}><Text style={[styles.tabText, styles.tabTextActive]}>Favorites</Text></View><Link href="/recent" asChild><Pressable style={styles.tab}><Text style={styles.tabText}>Recently Played</Text></Pressable></Link></View>{loading ? <ActivityIndicator color={design.colors.accent} style={styles.loading} /> : error ? <View style={styles.errorPanel}><Text style={styles.error}>{error}</Text><Pressable onPress={load} style={styles.retry}><Text style={styles.retryText}>Try again</Text></Pressable></View> : items.length === 0 ? <Text style={styles.empty}>Favorite recordings will appear here.</Text> : items.map((recording) => { const skipSeconds = getShiurSkipSeconds(recording); const active = activeRecording?.id === recording.id; return <View key={recording.id} style={styles.row}>{recording.coverUrl ? <Image source={{ uri: recording.coverUrl }} style={styles.artwork} transition={0} /> : <View style={[styles.artwork, styles.artworkFallback]} />}  <View style={styles.copy}><Text style={styles.recordingTitle}>{recording.title}</Text><Text style={styles.meta}>{recording.speaker} · {recording.category}{recording.durationSeconds && recording.durationSeconds > 0 ? ` · ${formatDuration(recording.durationSeconds)}` : ''}</Text></View>{skipSeconds !== null && <Pressable onPress={() => { if (active) { seekTo(skipSeconds); if (!isPlaying) resumePlayback(); } else play(recording, items, skipSeconds); }} style={styles.skip}><Text style={styles.skipText}>Skip to Shiur</Text></Pressable>}<Pressable onPress={() => toggleFavorite(recording.id)}><Text style={styles.star}>★</Text></Pressable><Pressable onPress={() => play(recording, items)} style={styles.play}><Text style={styles.playText}>{active && isPlaying ? 'Ⅱ' : '▶'}</Text></Pressable></View>; })}<ContributorFooter /></ScrollView></SafeAreaView>;
}
function formatDuration(seconds: number) { return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`; }
const styles = StyleSheet.create({ safe: { backgroundColor: design.colors.canvas, flex: 1 }, container: { alignSelf: 'center', maxWidth: 1120, paddingHorizontal: 22, paddingTop: 18, paddingBottom: 230, width: '100%' }, eyebrow: { color: design.colors.accent, fontSize: 10, fontWeight: '800', letterSpacing: 1.5, marginTop: 24 }, title: { color: design.colors.ink, fontFamily: design.editorialFont, fontSize: 38, fontWeight: '400', letterSpacing: -1, lineHeight: 46, marginTop: 10 }, tabs: { flexDirection: 'row', gap: 8, marginTop: 18 }, tab: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 8 }, tabActive: { backgroundColor: design.colors.accent, borderColor: design.colors.accent }, tabText: { color: design.colors.muted, fontSize: 13, fontWeight: '700' }, tabTextActive: { color: design.colors.surface }, loading: { marginTop: 40 }, empty: { color: design.colors.muted, marginTop: 32 }, errorPanel: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 12, borderWidth: 1, marginTop: 24, padding: 16 }, error: { color: '#8f2d2d', lineHeight: 20 }, retry: { alignSelf: 'flex-start', backgroundColor: design.colors.accent, borderRadius: 8, marginTop: 12, paddingHorizontal: 12, paddingVertical: 9 }, retryText: { color: design.colors.surface, fontWeight: '800' }, row: { alignItems: 'center', backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 18, borderWidth: 1, flexDirection: 'row', gap: 12, marginTop: 14, padding: 18 }, artwork: { backgroundColor: design.colors.tint, borderRadius: 8, height: 52, width: 52 }, artworkFallback: { opacity: 0.65 }, copy: { flex: 1, minWidth: 0 }, recordingTitle: { color: design.colors.ink, fontSize: 14, fontWeight: '700' }, meta: { color: design.colors.muted, fontSize: 11, marginTop: 5 }, skip: { backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 6 }, skipText: { color: design.colors.accentInk, fontSize: 9, fontWeight: '800' }, star: { color: design.colors.accent, fontSize: 21 }, play: { alignItems: 'center', backgroundColor: design.colors.accent, borderRadius: 20, height: 40, justifyContent: 'center', width: 40 }, playText: { color: design.colors.surface, fontWeight: '800' } });
