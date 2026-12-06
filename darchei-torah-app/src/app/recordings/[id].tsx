import { publicDesign as design } from '@/constants/public-design';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useListener } from '@/components/listener-provider';
import { normalizeRecordingTitle } from '@/lib/recording-title';
import { recordingFolderLabel, toListenerRecording, type RecordingFolderMetadata } from '@/lib/public-recordings';
import { apiUrl } from '@/lib/api';
import { ShiurStudy } from '@/components/shiur-study';

type Recording = RecordingFolderMetadata & {
  id: string;
  name: string;
  title?: string;
  streamUrl: string;
  hotlineId?: string | null;
  shiurNumber?: string | null;
  coverUrl?: string | null;
  rabbiPhotoUrl?: string | null;
  rabbiName?: string | null;
  recordedDateLabel?: string | null;
  durationSeconds?: number | null;
  description?: string;
  shiurStartSeconds?: number | null;
  shiurStartSource?: 'automatic' | 'manual' | null;
  shiurStartConfidence?: number | null;
  shiurSkipEnabled?: boolean;
};

function triggerDownload(recordingId: string, title: string) {
  if (typeof document === 'undefined') return;
  const anchor = document.createElement('a');
  anchor.href = apiUrl(`/api/recordings/${encodeURIComponent(recordingId)}/download`);
  anchor.target = '_blank';
  anchor.rel = 'noopener';
  anchor.download = `${(title || 'shivti-recording').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase()}.mp3`;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

export default function RecordingDetailsPage() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const { play, isFavorite, toggleFavorite, addToQueue, activeRecording, status, seekTo, player } = useListener();
  const [recording, setRecording] = useState<Recording | null>(null);
  const [related, setRelated] = useState<Recording[]>([]);
  useEffect(() => { fetch(apiUrl(`/api/recording-details/${encodeURIComponent(id || '')}`)).then((response) => response.json()).then((payload: { recording?: Recording; related?: Recording[] }) => { setRecording(payload.recording || null); setRelated(payload.related || []); }).catch(() => setRecording(null)); }, [id]);
  if (!recording) return <View style={styles.loading}><ActivityIndicator color="#2d6cdf" /></View>;
  const title = normalizeRecordingTitle(recording.title);
  const queuedSet = [toListenerRecording(recording), ...related.map(toListenerRecording)];
  const skipSeconds = typeof recording.shiurStartSeconds === 'number' && recording.shiurStartSeconds > 0 && recording.shiurSkipEnabled !== false ? recording.shiurStartSeconds : null;
  const showSkipButton = skipSeconds !== null && status.currentTime < skipSeconds - 1 && (status.duration <= 0 || status.duration > skipSeconds);
  return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.container}><View style={styles.cover}>{recording.coverUrl || recording.rabbiPhotoUrl ? <Image contentFit="cover" source={{ uri: apiUrl(recording.coverUrl || recording.rabbiPhotoUrl || '') }} style={StyleSheet.absoluteFill} /> : <Text style={styles.coverFallback}>SHIUR</Text>}</View><Text style={styles.eyebrow}>RECORDING</Text><Text style={styles.title}>{title}</Text><Text style={styles.folderLabel}>{recordingFolderLabel(recording)}</Text><Text style={styles.meta}>{recording.rabbiName || 'Shivti'}{recording.durationSeconds && recording.durationSeconds > 0 ? ` · ${formatDuration(recording.durationSeconds)}` : ''}</Text>{recording.hotlineId && <View style={styles.hotline}><Text style={styles.hotlineText}>Hotline ID · {recording.hotlineId}#</Text><Text style={styles.hotlineHint}>From the hotline menu, enter this ID and press #. You can also wait three seconds after the last digit.</Text></View>}{recording.description && <Text style={styles.description}>{recording.description}</Text>}<View style={styles.actions}><Pressable onPress={() => play(toListenerRecording(recording), queuedSet)} style={styles.primary}><Text style={styles.primaryText}>▶  Play recording</Text></Pressable><Pressable onPress={() => toggleFavorite(recording.id)} style={styles.secondary}><Text style={styles.secondaryText}>{isFavorite(recording.id) ? '★ Saved' : '☆ Save'}</Text></Pressable><Pressable onPress={() => addToQueue(toListenerRecording(recording))} style={styles.secondary}><Text style={styles.secondaryText}>＋ Queue</Text></Pressable><Pressable onPress={() => triggerDownload(recording.id, title)} style={styles.secondary}><Text style={styles.secondaryText}>↓ Download</Text></Pressable></View>{showSkipButton && <Pressable accessibilityLabel={`Skip to shiur at ${Math.floor(skipSeconds / 60)}:${String(Math.floor(skipSeconds % 60)).padStart(2, '0')}`} onPress={() => { if (activeRecording?.id === recording.id) { seekTo(skipSeconds); if (!status.playing) player.play(); } else { play(toListenerRecording(recording), queuedSet, skipSeconds); } }} style={styles.skipButton}><Text style={styles.skipButtonText}>{`Skip to Shiur · ${Math.floor(skipSeconds / 60)}:${String(Math.floor(skipSeconds % 60)).padStart(2, '0')}`}</Text></Pressable>}{Platform.OS === 'web' && <ShiurStudy recordingId={recording.id} playing={activeRecording?.id === recording.id && status.playing} position={() => activeRecording?.id === recording.id ? player.currentTime : Number.NaN} seek={(seconds) => { if (activeRecording?.id === recording.id) { seekTo(seconds); if (!status.playing) player.play(); } else { play(toListenerRecording(recording), queuedSet, seconds); } }} />}{related.length > 0 && <><Text style={styles.heading}>Related recordings</Text>{related.map((item) => <Pressable key={item.id} onPress={() => router.push(`/recordings/${item.id}` as never)} style={styles.related}>  <Text style={styles.relatedTitle}>{normalizeRecordingTitle(item.title)}</Text><Text style={styles.folderLabel}>{recordingFolderLabel(item)}</Text><Text style={styles.relatedMeta}>{item.rabbiName || 'Shivti'}{item.durationSeconds && item.durationSeconds > 0 ? ` · ${formatDuration(item.durationSeconds)}` : ''}</Text></Pressable>)}</>}</ScrollView></SafeAreaView>;}
  function formatDuration(seconds: number) { return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`; }
  const styles = StyleSheet.create({ hotline: { marginTop: 16, padding: 14, borderRadius: 12, backgroundColor: design.colors.tint, borderColor: design.colors.border, borderWidth: 1 }, hotlineText: { color: design.colors.accentInk, fontWeight: '700', fontSize: 14 }, hotlineHint: { color: design.colors.muted, fontSize: 12, marginTop: 4, lineHeight: 18 }, safe: { backgroundColor: design.colors.canvas, flex: 1 }, loading: { alignItems: 'center', backgroundColor: design.colors.canvas, flex: 1, justifyContent: 'center' }, container: { alignSelf: 'center', maxWidth: 880, padding: 24, paddingTop: 44, paddingBottom: 230, width: '100%' }, cover: { alignSelf: 'center', backgroundColor: design.colors.tint, borderRadius: 26, height: 280, marginBottom: 24, maxWidth: 360, overflow: 'hidden', width: '100%' }, coverFallback: { color: design.colors.accent, fontSize: 28, fontWeight: '800', textAlign: 'center', marginTop: 100 }, eyebrow: { color: design.colors.accent, fontSize: 10, fontWeight: '800' , letterSpacing: 1.5 }, title: { color: design.colors.ink, fontFamily: design.editorialFont, fontSize: 36, fontWeight: '400', letterSpacing: -0.8, lineHeight: 45, marginTop: 12 }, folderLabel: { color: design.colors.accentInk, fontSize: 12, fontWeight: '700', marginTop: 4 }, meta: { color: design.colors.accent, marginTop: 8 }, date: { color: design.colors.muted, fontSize: 13, marginTop: 6 }, description: { color: design.colors.muted, fontSize: 15, lineHeight: 23, marginTop: 22 }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 26 }, primary: { backgroundColor: design.colors.accent, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 14 }, primaryText: { color: design.colors.surface, fontWeight: '800' }, secondary: { borderColor: design.colors.border, borderRadius: 10, borderWidth: 1, backgroundColor: design.colors.surface, paddingHorizontal: 15, paddingVertical: 12 }, secondaryText: { color: design.colors.ink, fontWeight: '700' }, skipButton: { backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, marginTop: 18, paddingHorizontal: 16, paddingVertical: 10 }, skipButtonText: { color: design.colors.accentInk, fontSize: 12, fontWeight: '800', letterSpacing: 0.2 }, heading: { color: design.colors.ink, fontSize: 20, fontWeight: '800', marginTop: 34 }, related: { borderBottomColor: design.colors.border, borderBottomWidth: 1, paddingVertical: 14 }, relatedTitle: { color: design.colors.ink, fontWeight: '700' }, relatedMeta: { color: design.colors.muted, fontSize: 12, marginTop: 4 } });
