import { publicDesign as design } from '@/constants/public-design';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { PublicHeader } from '@/components/public-site';
import { ContributorFooter } from '@/components/contributor-footer';
import { getShiurSkipSeconds, useListenerActions, useListenerLibrary, useListenerPlayback, type ListenerRecording } from '@/components/listener-provider';
import { getInstantListenerRecordings, loadListenerRecordings } from '@/lib/public-recordings';
import { subscribeCatalogUpdate } from '@/lib/instant-catalog';

type SavedNoteEntry = {
  id: string;
  recordingId: string;
  storageKey: string;
  kind: 'note' | 'bookmark';
  text: string;
  timeSec?: number;
  edition?: string;
  createdAt?: number;
};

function readSavedNotesAndBookmarks(): SavedNoteEntry[] {
  if (Platform.OS !== 'web' || typeof localStorage === 'undefined') return [];
  const entries: SavedNoteEntry[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (key.startsWith('shivti:notes:')) {
        const recordingId = key.slice('shivti:notes:'.length);
        const raw = localStorage.getItem(key);
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) {
          parsed.forEach((n: any, idx: number) => {
            const text = typeof n === 'string' ? n : String(n?.text || n?.note || n?.body || '').trim();
            if (!text) return;
            const timeSec = typeof n?.startSec === 'number' ? n.startSec : (typeof n?.time === 'number' ? n.time : (typeof n?.sec === 'number' ? n.sec : undefined));
            entries.push({
              id: `${key}:${n?.id || idx}`,
              recordingId,
              storageKey: key,
              kind: 'note',
              text,
              timeSec,
              createdAt: typeof n?.createdAt === 'number' ? n.createdAt : undefined,
            });
          });
        }
      } else if (key.startsWith('shivti:reader:2:') && key.endsWith(':bookmark')) {
        const raw = localStorage.getItem(key);
        const value = raw !== null ? Number(raw) : -1;
        if (!Number.isFinite(value) || value < 0) continue;
        const inner = key.slice('shivti:reader:2:'.length, -':bookmark'.length);
        const lastColon = inner.lastIndexOf(':');
        const recordingId = lastColon > 0 ? inner.slice(0, lastColon) : inner;
        const edition = lastColon > 0 ? inner.slice(lastColon + 1) : 'spoken';
        entries.push({
          id: key,
          recordingId,
          storageKey: key,
          kind: 'bookmark',
          text: edition === 'spoken' ? `Saved transcript bookmark` : `Saved ${edition.toUpperCase()} written shiur bookmark`,
          timeSec: edition === 'spoken' ? value : undefined,
          edition,
        });
      }
    }
  } catch {
    // Ignore storage read errors.
  }
  return entries.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export default function FavoritesScreen() {
  const { favorites, learnedSet } = useListenerLibrary();
  const { toggleFavorite, toggleLearned, play, seekTo, resumePlayback } = useListenerActions();
  const { activeRecording, isPlaying } = useListenerPlayback();
  const [recordings, setRecordings] = useState<ListenerRecording[]>(() => getInstantListenerRecordings());
  const [loading, setLoading] = useState(() => !getInstantListenerRecordings().length);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'favorites' | 'notes'>('favorites');
  const [savedItems, setSavedItems] = useState<SavedNoteEntry[]>([]);
  const [copyStatus, setCopyStatus] = useState('Copy All');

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
  useEffect(() => {
    if (Platform.OS === 'web') setSavedItems(readSavedNotesAndBookmarks());
  }, [activeTab]);

  const recordingById = useMemo(() => new Map(recordings.map((r) => [r.id, r])), [recordings]);
  const items = useMemo(() => {
    const favSet = new Set(favorites);
    return recordings.filter((recording) => favSet.has(recording.id));
  }, [favorites, recordings]);

  const buildMarkdownExport = () => {
    const lines = ['# Shivti Chazara Bookmarks & Personal Notes', ''];
    for (const item of savedItems) {
      const rec = recordingById.get(item.recordingId);
      const heading = rec ? `${rec.title} — ${rec.speaker}` : item.recordingId;
      const ts = typeof item.timeSec === 'number' && item.timeSec > 0 ? ` (${formatDuration(item.timeSec)})` : '';
      lines.push(`## ${heading}${ts}`);
      lines.push(`- **Type:** ${item.kind === 'bookmark' ? 'Bookmark' : 'Note'}`);
      lines.push(`- ${item.text}`);
      lines.push(`- Link: https://shivti3.vercel.app/recordings/${encodeURIComponent(item.recordingId)}${typeof item.timeSec === 'number' && item.timeSec > 0 ? `?t=${Math.floor(item.timeSec)}&study=transcript` : ''}`);
      lines.push('');
    }
    return lines.join('\n');
  };

  const exportMarkdown = () => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || !savedItems.length) return;
    const blob = new Blob([buildMarkdownExport()], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'shivti-chazara-notes.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const copyAllNotes = async () => {
    if (Platform.OS !== 'web' || !savedItems.length) return;
    try {
      await navigator.clipboard.writeText(buildMarkdownExport());
      setCopyStatus('✓ Copied');
      setTimeout(() => setCopyStatus('Copy All'), 2200);
    } catch {
      setCopyStatus('Unable to copy');
      setTimeout(() => setCopyStatus('Copy All'), 2200);
    }
  };

  const removeSavedEntry = (entry: SavedNoteEntry) => {
    if (Platform.OS !== 'web' || typeof localStorage === 'undefined') return;
    try {
      if (entry.kind === 'bookmark') {
        localStorage.removeItem(entry.storageKey);
      } else {
        const raw = localStorage.getItem(entry.storageKey);
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) {
          const next = parsed.filter((n: any, idx: number) => `${entry.storageKey}:${n?.id || idx}` !== entry.id);
          localStorage.setItem(entry.storageKey, JSON.stringify(next));
        }
      }
      setSavedItems(readSavedNotesAndBookmarks());
    } catch {
      // Ignore storage errors.
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <PublicHeader />
        <Text style={styles.eyebrow}>YOUR LIBRARY</Text>
        <Text style={styles.title}>Library</Text>
        <View style={styles.tabs}>
          <Pressable onPress={() => setActiveTab('favorites')} style={[styles.tab, activeTab === 'favorites' && styles.tabActive]}>
            <Text style={[styles.tabText, activeTab === 'favorites' && styles.tabTextActive]}>Favorites</Text>
          </Pressable>
          <Pressable onPress={() => setActiveTab('notes')} style={[styles.tab, activeTab === 'notes' && styles.tabActive]}>
            <Text style={[styles.tabText, activeTab === 'notes' && styles.tabTextActive]}>
              Notes &amp; Bookmarks{savedItems.length ? ` (${savedItems.length})` : ''}
            </Text>
          </Pressable>
          <Link href="/recent" asChild>
            <Pressable style={styles.tab}><Text style={styles.tabText}>Recently Played</Text></Pressable>
          </Link>
        </View>

        {activeTab === 'notes' ? (
          <View style={{ marginTop: 18 }}>
            {savedItems.length > 0 && Platform.OS === 'web' && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
                <Pressable accessibilityRole="button" onPress={exportMarkdown} style={styles.exportPrimary}>
                  <Text style={styles.exportPrimaryText}>↓ Export Notes (.md)</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={() => void copyAllNotes()} style={styles.exportSecondary}>
                  <Text style={styles.exportSecondaryText}>{copyStatus}</Text>
                </Pressable>
              </View>
            )}
            {savedItems.length === 0 ? (
              <Text style={styles.empty}>No bookmarks or personal notes yet. Open any shiur transcript in the Study Reader to add a bookmark or chazara note — they’ll appear here for review and export.</Text>
            ) : (
              savedItems.map((entry) => {
                const rec = recordingById.get(entry.recordingId);
                const href = `/recordings/${encodeURIComponent(entry.recordingId)}${typeof entry.timeSec === 'number' && entry.timeSec > 0 ? `?t=${Math.floor(entry.timeSec)}&study=transcript` : ''}`;
                return (
                  <View key={entry.id} style={styles.row}>
                    <View style={styles.copy}>
                      <Text style={styles.noteKind}>
                        {entry.kind === 'bookmark' ? 'BOOKMARK' : 'PERSONAL NOTE'}
                        {typeof entry.timeSec === 'number' && entry.timeSec > 0 ? ` · ${formatDuration(entry.timeSec)}` : ''}
                      </Text>
                      <Link href={href as never} asChild>
                        <Pressable accessibilityRole="link">
                          <Text style={styles.recordingTitle}>{rec ? rec.title : entry.recordingId}</Text>
                        </Pressable>
                      </Link>
                      {rec && <Text style={styles.meta}>{rec.speaker}{rec.category ? ` · ${rec.category}` : ''}</Text>}
                      <Text style={styles.noteBody}>{entry.text}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 8 }}>
                      <Link href={href as never} asChild>
                        <Pressable accessibilityRole="link" style={styles.skip}>
                          <Text style={styles.skipText}>
                            {typeof entry.timeSec === 'number' && entry.timeSec > 0 ? `Jump ${formatDuration(entry.timeSec)}` : 'Open →'}
                          </Text>
                        </Pressable>
                      </Link>
                      <Pressable accessibilityRole="button" onPress={() => removeSavedEntry(entry)}>
                        <Text style={styles.removeText}>Remove</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        ) : loading ? (
          <ActivityIndicator color={design.colors.accent} style={styles.loading} />
        ) : error ? (
          <View style={styles.errorPanel}>
            <Text style={styles.error}>{error}</Text>
            <Pressable onPress={load} style={styles.retry}><Text style={styles.retryText}>Try again</Text></Pressable>
          </View>
        ) : items.length === 0 ? (
          <Text style={styles.empty}>Favorite recordings will appear here.</Text>
        ) : (
          items.map((recording) => {
            const skipSeconds = getShiurSkipSeconds(recording);
            const active = activeRecording?.id === recording.id;
            const learned = learnedSet.has(recording.id);
            return (
              <View key={recording.id} style={styles.row}>
                {recording.coverUrl ? <Image source={{ uri: recording.coverUrl }} style={styles.artwork} transition={0} /> : <View style={[styles.artwork, styles.artworkFallback]} />}
                <View style={styles.copy}>
                  <Text style={styles.recordingTitle}>{recording.title}</Text>
                  <Text style={styles.meta}>{recording.speaker} · {recording.category}{recording.durationSeconds && recording.durationSeconds > 0 ? ` · ${formatDuration(recording.durationSeconds)}` : ''}</Text>
                </View>
                <Pressable accessibilityRole="button" onPress={() => toggleLearned(recording.id)} style={[styles.skip, learned && { backgroundColor: '#127d77', borderColor: '#127d77' }]}>
                  <Text style={[styles.skipText, learned && { color: '#ffffff' }]}>{learned ? '✓ Learned' : 'Mark learned'}</Text>
                </Pressable>
                {skipSeconds !== null && (
                  <Pressable onPress={() => { if (active) { seekTo(skipSeconds); if (!isPlaying) resumePlayback(); } else play(recording, items, skipSeconds); }} style={styles.skip}>
                    <Text style={styles.skipText}>Skip to Shiur</Text>
                  </Pressable>
                )}
                <Pressable onPress={() => toggleFavorite(recording.id)}><Text style={styles.star}>★</Text></Pressable>
                <Pressable onPress={() => play(recording, items)} style={styles.play}>
                  <Text style={styles.playText}>{active && isPlaying ? 'Ⅱ' : '▶'}</Text>
                </Pressable>
              </View>
            );
          })
        )}
        <ContributorFooter />
      </ScrollView>
    </SafeAreaView>
  );
}
function formatDuration(seconds: number) { return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`; }
const styles = StyleSheet.create({
  safe: { backgroundColor: design.colors.canvas, flex: 1 },
  container: { alignSelf: 'center', maxWidth: 1120, paddingHorizontal: 22, paddingTop: 18, paddingBottom: 230, width: '100%' },
  eyebrow: { color: design.colors.accent, fontSize: 10, fontWeight: '800', letterSpacing: 1.5, marginTop: 24 },
  title: { color: design.colors.ink, fontFamily: design.editorialFont, fontSize: 38, fontWeight: '400', letterSpacing: -1, lineHeight: 46, marginTop: 10 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 18 },
  tab: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 8 },
  tabActive: { backgroundColor: design.colors.accent, borderColor: design.colors.accent },
  tabText: { color: design.colors.muted, fontSize: 13, fontWeight: '700' },
  tabTextActive: { color: design.colors.surface },
  loading: { marginTop: 40 },
  empty: { color: design.colors.muted, marginTop: 32, lineHeight: 22 },
  errorPanel: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 12, borderWidth: 1, marginTop: 24, padding: 16 },
  error: { color: '#8f2d2d', lineHeight: 20 },
  retry: { alignSelf: 'flex-start', backgroundColor: design.colors.accent, borderRadius: 8, marginTop: 12, paddingHorizontal: 12, paddingVertical: 9 },
  retryText: { color: design.colors.surface, fontWeight: '800' },
  row: { alignItems: 'center', backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 18, borderWidth: 1, flexDirection: 'row', gap: 12, marginTop: 14, padding: 18 },
  artwork: { backgroundColor: design.colors.tint, borderRadius: 8, height: 52, width: 52 },
  artworkFallback: { opacity: 0.65 },
  copy: { flex: 1, minWidth: 0 },
  recordingTitle: { color: design.colors.ink, fontSize: 14, fontWeight: '700' },
  meta: { color: design.colors.muted, fontSize: 11, marginTop: 5 },
  noteKind: { color: design.colors.accentInk, fontSize: 10, fontWeight: '800', letterSpacing: 0.8, marginBottom: 4 },
  noteBody: { color: design.colors.ink, fontSize: 13, lineHeight: 19, marginTop: 8 },
  removeText: { color: design.colors.muted, fontSize: 11, fontWeight: '600' },
  exportPrimary: { backgroundColor: '#127d77', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
  exportPrimaryText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  exportSecondary: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
  exportSecondaryText: { color: design.colors.accentInk, fontSize: 13, fontWeight: '700' },
  skip: { backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 6 },
  skipText: { color: design.colors.accentInk, fontSize: 9, fontWeight: '800' },
  star: { color: design.colors.accent, fontSize: 21 },
  play: { alignItems: 'center', backgroundColor: design.colors.accent, borderRadius: 20, height: 40, justifyContent: 'center', width: 40 },
  playText: { color: design.colors.surface, fontWeight: '800' },
});
