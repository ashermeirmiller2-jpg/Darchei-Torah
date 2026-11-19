import { publicDesign as design } from '@/constants/public-design';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';

import { getShiurSkipSeconds, useListener, type ListenerRecording } from '@/components/listener-provider';
import { apiUrl } from '@/lib/api';
import { PublicHeader } from '@/components/public-site';
import { fetchPublicJson, getCachedPublicJson } from '@/lib/public-api-cache';
import { normalizeRecordingTitle } from '@/lib/recording-title';

type Rabbi = { id: string; name: string; description: string; biography: string; photoUrl: string | null };
type Folder = { id: string; name: string };
type Recording = { id: string; title: string; name: string; category?: string; streamUrl: string; coverUrl?: string | null; rabbiPhotoUrl?: string | null; rabbiName?: string | null; recordedDateLabel?: string | null; durationSeconds?: number | null; shiurStartSeconds?: number | null; shiurSkipEnabled?: boolean; folderPath?: Folder[] };
type FolderPayload = { folder?: Folder; recordings?: Recording[]; folders?: Folder[]; error?: string };

export default function RabbiProfile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { status, player, activeRecording, play } = useListener();
  const profilePath = `/api/rabbis/${encodeURIComponent(id || '')}?summary=1`;
  const [rabbi, setRabbi] = useState<Rabbi | null>(() => getCachedPublicJson<{ rabbi: Rabbi }>(profilePath)?.rabbi || null);
  const [retry, setRetry] = useState(0);
  const [levelRetry, setLevelRetry] = useState(0);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(() => !getCachedPublicJson(profilePath));
  const [error, setError] = useState<string | null>(null);

  // Breadcrumb of folders below the Rabbi root. Preserves Drive's own ordering at every level.
  const [stack, setStack] = useState<Folder[]>([]);
  const [level, setLevel] = useState<FolderPayload | null>(null);
  const [levelLoading, setLevelLoading] = useState(true);
  const [levelError, setLevelError] = useState<string | null>(null);

  useEffect(() => { setStack([]); }, [id]);

  useEffect(() => {
    let active = true;
    const cached = getCachedPublicJson<{ rabbi: Rabbi }>(profilePath);
    setRabbi(cached?.rabbi || null);
    setLoading(!cached);
    setError(null);
    fetchPublicJson<{ rabbi: Rabbi }>(profilePath)
      .then((payload) => { if (active) setRabbi(payload.rabbi); })
      .catch(() => { if (active) setError('This Rabbi profile could not be loaded. Please try again.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [profilePath, retry]);

  const currentFolderId = stack.length ? stack[stack.length - 1].id : id;
  useEffect(() => {
    if (!currentFolderId) return;
    let active = true;
    const path = `/api/recordings/folder/${encodeURIComponent(currentFolderId)}`;
    const cached = getCachedPublicJson<FolderPayload>(path);
    setLevel(cached || null);
    setLevelLoading(!cached);
    setLevelError(null);
    fetchPublicJson<FolderPayload>(path)
      .then((payload) => { if (active) setLevel(payload); })
      .catch(() => { if (active) setLevelError('This folder could not be loaded. Please try again.'); })
      .finally(() => { if (active) setLevelLoading(false); });
    return () => { active = false; };
  }, [currentFolderId, levelRetry]);

  const toListenerRecording = (recording: Recording): ListenerRecording => ({
    id: recording.id,
    title: normalizeRecordingTitle(recording.title),
    recordedDateLabel: recording.recordedDateLabel ?? null,
    speaker: recording.rabbiName || rabbi?.name || 'Shivti',
    category: recording.category || 'Torah',
    source: apiUrl(recording.streamUrl),
    coverUrl: recording.coverUrl ? apiUrl(recording.coverUrl) : recording.rabbiPhotoUrl ? apiUrl(recording.rabbiPhotoUrl) : rabbi?.photoUrl ? apiUrl(rabbi.photoUrl) : null,
    coverAsset: require('@/assets/shiur-covers/fallback.png'),
    durationSeconds: recording.durationSeconds ?? null,
    shiurStartSeconds: recording.shiurStartSeconds,
    shiurSkipEnabled: recording.shiurSkipEnabled,
  });

  if (loading) return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.container}><PublicHeader query={query} setQuery={setQuery} /><View style={styles.loadingInline}><ActivityIndicator color={design.colors.accent} /><Text style={styles.body}>Loading Rabbi…</Text></View></ScrollView></SafeAreaView>;
  if (error || !rabbi) return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.container}><PublicHeader query={query} setQuery={setQuery} /><Text style={styles.error}>{error || 'Rabbi not found'}</Text><Pressable accessibilityRole="button" onPress={() => setRetry((value) => value + 1)} style={styles.loadingInline}><Text style={styles.back}>Try again</Text></Pressable></ScrollView></SafeAreaView>;

  const childFolders = level?.folders || [];
  const recordings = level?.recordings || [];
  // If this level has subfolders, only the folders are shown — recordings are never flattened onto the Rabbi page.
  const showFolders = childFolders.length > 0;

  return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.container}>
    <PublicHeader query={query} setQuery={setQuery} />
    <Pressable onPress={() => (stack.length ? setStack(stack.slice(0, -1)) : router.back())}><Text style={styles.back}>‹ {stack.length ? stack[stack.length - 1].name : 'Back'}</Text></Pressable>
    {!stack.length && <>
      {rabbi.photoUrl ? <Image source={{ uri: apiUrl(rabbi.photoUrl) }} style={styles.photo} /> : <View style={styles.photo}><Text style={styles.initials}>{rabbi.name.slice(0, 2).toUpperCase()}</Text></View>}
      <Text style={styles.eyebrow}>RABBI PROFILE</Text><Text style={styles.title}>{rabbi.name}</Text>
      <Text style={styles.description}>{rabbi.description}</Text>
      {rabbi.biography ? <Text style={styles.body}>{rabbi.biography}</Text> : null}
    </>}
    {stack.length > 0 && <Text style={styles.title}>{stack[stack.length - 1].name}</Text>}

    {levelLoading && <View style={styles.loadingInline}><ActivityIndicator color={design.colors.accent} /></View>}
    {levelError && <View style={styles.loadingInline}><Text style={styles.error}>{levelError}</Text><Pressable accessibilityRole="button" onPress={() => setLevelRetry((value) => value + 1)}><Text style={styles.back}>Try again</Text></Pressable></View>}

    {!levelLoading && !levelError && showFolders && <>
      <Text style={styles.heading}>{childFolders.length} {childFolders.length === 1 ? 'Folder' : 'Folders'}</Text>
      <View style={styles.folderGrid}>
        {childFolders.map((folder) => (
          <Pressable key={folder.id} onPress={() => setStack([...stack, folder])} style={styles.folderCard}>
            <Text style={styles.folderIcon}>◉</Text>
            <Text numberOfLines={2} style={styles.folderName}>{folder.name}</Text>
          </Pressable>
        ))}
      </View>
    </>}

    {!levelLoading && !levelError && !showFolders && <>
      <Text style={styles.heading}>{recordings.length} {recordings.length === 1 ? 'Shiur' : 'Shiurim'}</Text>
      {recordings.map((recording) => {
        const listenerRecording = toListenerRecording(recording);
        const active = activeRecording?.id === recording.id;
        const skipSeconds = getShiurSkipSeconds(listenerRecording);
        const recordingTitle = normalizeRecordingTitle(recording.title);
        return <View key={recording.id} style={styles.recording}>
          <Pressable accessibilityRole="link" onPress={() => router.push(`/recordings/${recording.id}` as never)} style={styles.recordingArtwork}>{recording.coverUrl || recording.rabbiPhotoUrl || rabbi.photoUrl ? <Image source={{ uri: apiUrl(recording.coverUrl || recording.rabbiPhotoUrl || rabbi.photoUrl || '') }} style={StyleSheet.absoluteFill} /> : <Text style={styles.artworkFallback}>SHIUR</Text>}</Pressable>
          <View style={styles.recordingCopy}><Pressable accessibilityRole="link" onPress={() => router.push(`/recordings/${recording.id}` as never)}>          <Text style={styles.recordingTitle}>{recordingTitle}</Text></Pressable><Text style={styles.recordingMeta}>{recording.category || 'Torah'}{recording.durationSeconds && recording.durationSeconds > 0 ? ` · ${formatDuration(recording.durationSeconds)}` : ''}</Text></View>
          {skipSeconds !== null && <Pressable onPress={() => { if (active) { player.seekTo(skipSeconds); if (!status.playing) player.play(); } else play(listenerRecording, recordings.map(toListenerRecording), skipSeconds); }} style={styles.skip}><Text style={styles.skipText}>Skip to Shiur</Text></Pressable>}
          <Pressable accessibilityLabel={`${active && status.playing ? 'Pause' : 'Play'} ${recordingTitle}`} onPress={() => play(listenerRecording, recordings.map(toListenerRecording))} style={styles.play}><Text style={styles.playText}>{active && status.playing ? 'Ⅱ' : '▶'}</Text></Pressable>
        </View>;
      })}
      {!recordings.length && <Text style={styles.body}>No recordings are available yet.</Text>}
    </>}
  </ScrollView></SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { backgroundColor: design.colors.canvas, flex: 1 }, loading: { alignItems: 'center', backgroundColor: design.colors.canvas, flex: 1, justifyContent: 'center', padding: 24 },
  loadingInline: { alignItems: 'center', padding: 24 },
  container: { alignSelf: 'center', maxWidth: 1120, padding: 24, paddingTop: 40, paddingBottom: 230, width: '100%' }, back: { color: design.colors.accentInk, fontSize: 14, fontWeight: '700', marginBottom: 20 },
  photo: { alignItems: 'center', alignSelf: 'center', backgroundColor: design.colors.border, borderRadius: 100, height: 148, justifyContent: 'center', overflow: 'hidden', width: 148 },
  initials: { color: design.colors.accent, fontSize: 42, fontWeight: '800' }, eyebrow: { color: design.colors.accent, fontSize: 10, fontWeight: '800', letterSpacing: 1.5, marginTop: 22 },
  title: { color: design.colors.ink, fontFamily: design.editorialFont, fontSize: 38, fontWeight: '400', lineHeight: 46, letterSpacing: -1, marginTop: 12 }, description: { color: design.colors.muted, fontSize: 15, lineHeight: 23, marginTop: 10 },
  heading: { color: design.colors.ink, fontSize: 20, fontWeight: '800', marginTop: 28 }, body: { color: design.colors.muted, fontSize: 14, lineHeight: 22, marginTop: 12 },
  folderGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 14 },
  folderCard: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 16, borderWidth: 1, minHeight: 100, padding: 16, width: 200 },
  folderIcon: { color: design.colors.accent, fontSize: 20, fontWeight: '800' },
  folderName: { color: design.colors.ink, fontSize: 15, fontWeight: '700', marginTop: 10 },
  recording: { alignItems: 'center', backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 18, borderWidth: 1, flexDirection: 'row', marginTop: 12, padding: 18 },
  recordingArtwork: { alignItems: 'center', backgroundColor: design.colors.tint, borderRadius: 8, height: 58, justifyContent: 'center', overflow: 'hidden', width: 58 }, artworkFallback: { color: design.colors.accent, fontSize: 10, fontWeight: '800' },
  recordingCopy: { flex: 1, minWidth: 0 }, recordingTitle: { color: design.colors.ink, fontSize: 14, fontWeight: '700' }, recordingMeta: { color: design.colors.muted, fontSize: 11, marginTop: 5 },
  skip: { backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, marginRight: 8, paddingHorizontal: 9, paddingVertical: 7 }, skipText: { color: design.colors.accentInk, fontSize: 10, fontWeight: '800' },
  play: { alignItems: 'center', backgroundColor: design.colors.accent, borderRadius: 20, height: 40, justifyContent: 'center', width: 40 }, playText: { color: design.colors.surface, fontWeight: '800' }, error: { color: '#b42318', textAlign: 'center' },
});
function formatDuration(seconds: number) { return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`; }
