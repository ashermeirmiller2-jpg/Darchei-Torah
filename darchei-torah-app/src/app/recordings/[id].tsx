import { triggerDownload } from '@/lib/download-recording';
import { publicDesign as design } from '@/constants/public-design';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { PublicHeader } from '@/components/public-site';
import { ContributorFooter } from '@/components/contributor-footer';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useListenerActions, useListenerLibrary, useListenerPlayback } from '@/components/listener-provider';
import { normalizeRecordingTitle } from '@/lib/recording-title';
import { recordingFolderLabel, safeRecordingTimestamp, toListenerRecording } from '@/lib/public-recordings';
import { useThemeMode } from '@/lib/theme-mode';
import { recordingBrowseHref, RecordingRabbiLabel, RecordingTopicLabel, type RecordingBrowseMetadata } from '@/components/recording-browse-metadata';
import { apiUrl } from '@/lib/api';
import { ShiurStudy, usePlayShiurForStudy, useShiurStudy } from '@/components/shiur-study';
import { hasFullTranscript } from '@/lib/generated-transcript-availability';
import { formatChapterTime, loadShiurInsights, loadShiurSourcesByRecording, type ShiurChapter, type ShiurRelatedItem, type ShiurSourceRef, type ShiurSummary } from '@/lib/shiur-insights';
import { SourceReaderModal } from '@/components/source-reader-modal';
import { getInstantHome } from '@/lib/instant-catalog';
import { fetchPublicJson, getCachedPublicJson } from '@/lib/public-api-cache';
import { warmAudioAtPosition, warmAudioBatch, warmAudioSource } from '@/lib/audio-player';
import { getInstantRecordingDetails, subscribeCatalogUpdate } from '@/lib/instant-catalog';

type Recording = RecordingBrowseMetadata & {
  id: string;
  name: string;
  title?: string;
  streamUrl: string;
  hotlineId?: string | null;
  shiurNumber?: string | null;
  coverUrl?: string | null;
  rabbiPhotoUrl?: string | null;
  recordedDateLabel?: string | null;
  durationSeconds?: number | null;
  description?: string;
  shiurStartSeconds?: number | null;
  shiurStartSource?: 'automatic' | 'manual' | null;
  shiurStartConfidence?: number | null;
  shiurSkipEnabled?: boolean;
};


export default function RecordingDetailsPage() {
  const { id, study, t, end } = useLocalSearchParams<{ id?: string; study?: string; t?: string; end?: string }>();
  const startAtParam = typeof t === 'string' && /^\d+(\.\d+)?$/.test(t) ? Math.max(0, Math.floor(Number(t))) : 0;
  const endAtParam = typeof end === 'string' && /^\d+(\.\d+)?$/.test(end) ? Math.max(0, Math.floor(Number(end))) : 0;
  const storyRange = endAtParam > startAtParam ? { startSec: startAtParam, endSec: endAtParam } : undefined;
  const validId = typeof id === 'string' && /^[-A-Za-z0-9_:]{1,180}$/.test(id) ? id : null;
  const router = useRouter();
  const { play, playAll, toggleFavorite, toggleLearned, addToQueue, seekTo, resumePlayback } = useListenerActions();
  const { activeRecording, isPlaying } = useListenerPlayback();
  const { isFavorite, isLearned, learnedSet, positions } = useListenerLibrary();
  const playForStudy = usePlayShiurForStudy();
  const studyController = useShiurStudy();
  const [details, setDetails] = useState<{recording:Recording;related:Recording[]} | null>(() => (validId ? getInstantRecordingDetails(validId) : null));
  const [failedId, setFailedId] = useState<string | null>(null);
  const [slowId, setSlowId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const recording = details && details.recording.id === validId ? details.recording : null;
  const related = recording ? details?.related ?? [] : [];
  useEffect(() => {
    if (Platform.OS !== 'web' || !validId) return;
    if (recording) {
      if (startAtParam > 0) {
        warmAudioAtPosition(toListenerRecording(recording).source, startAtParam, recording.durationSeconds ?? undefined);
      } else {
        warmAudioSource(toListenerRecording(recording).source, 'auto');
      }
      if (related.length) warmAudioBatch(related.slice(0, 4).map((r) => toListenerRecording(r).source), { decodeLimit: 1, headLimit: 4 });
      return;
    }
    if (!validId.startsWith('torahanytime-') && !validId.startsWith('lakewood-')) {
      warmAudioSource(apiUrl(`/api/recordings/${encodeURIComponent(validId)}`), 'auto');
    }
  }, [validId, recording?.id, related.length]);
  useEffect(() => subscribeCatalogUpdate(() => {
    if (validId) setDetails((prev) => (prev && prev.recording.id === validId ? prev : getInstantRecordingDetails(validId)));
  }), [validId]);
  useEffect(() => {
    if (!validId) return;
    const instant = getInstantRecordingDetails(validId);
    setDetails(instant);
    let current = true;
    setSlowId(null);
    setFailedId(null);
    const slowTimer = setTimeout(() => { if (current) setSlowId(validId); }, 10000);
    fetchPublicJson<{ recording?: Recording; related?: Recording[] }>(`/api/recording-details/${encodeURIComponent(validId)}`, 60_000)
      .then((data) => {
        if (data.recording?.id !== validId) throw Error('Recording details unavailable');
        if (current) setDetails({ recording: data.recording, related: Array.isArray(data.related) ? data.related : [] });
      })
      .catch(() => { if (current && !instant) setFailedId(validId); })
      .finally(() => clearTimeout(slowTimer));
    return () => { current = false; clearTimeout(slowTimer); };
  }, [validId, attempt]);
  const autoStartedRef = useRef<string | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || !recording || startAtParam <= 0) return;
    const key = `${recording.id}:${startAtParam}`;
    if (autoStartedRef.current === key) return;
    autoStartedRef.current = key;
    const list = [toListenerRecording(recording), ...related.map(toListenerRecording)];
    play(list[0], list, startAtParam);
  }, [recording, related, startAtParam, play]);
  const [themeMode] = useThemeMode();
  const [chapters, setChapters] = useState<ShiurChapter[]>([]);
  const [vecRelated, setVecRelated] = useState<Array<{ recording: Recording; crossRabbi: boolean; sim: number }>>([]);
  const [shiurSummary, setShiurSummary] = useState<ShiurSummary | null>(null);
  const [onlineSources, setOnlineSources] = useState<ShiurSourceRef[]>([]);
  const [activeSource, setActiveSource] = useState<ShiurSourceRef | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || !validId) return;
    let active = true;
    void loadShiurInsights().then((bundle) => {
      if (!active) return;
      setChapters(bundle.chapters[validId] || []);
      setShiurSummary(bundle.summaries[validId] || null);
      const recs = getInstantHome<{ recordings?: Recording[] }>()?.recordings || [];
      const byId = new Map(recs.map((r) => [r.id, r]));
      const items: ShiurRelatedItem[] = bundle.related[validId] || [];
      const resolved = items
        .map((it) => {
          const rec = byId.get(it.id);
          return rec ? { recording: rec, crossRabbi: it.crossRabbi, sim: it.sim } : null;
        })
        .filter((x): x is { recording: Recording; crossRabbi: boolean; sim: number } => Boolean(x));
      setVecRelated(resolved);
    });
    void loadShiurSourcesByRecording().then((byRec) => {
      if (!active) return;
      setOnlineSources(Array.isArray(byRec[validId]) ? byRec[validId] : []);
    });
    return () => { active = false; };
  }, [validId]);

  const cleanRelated = (() => {
    const raw = (related || []).filter((item) => {
      if (!item || item.id === recording?.id) return false;
      const dur = Number(item.durationSeconds);
      if (dur > 0 && dur < 15) return false;
      return true;
    });
    const curCat = (recording?.category || '').trim().toLowerCase();
    const sameCat = curCat ? raw.filter((item) => (item.category || '').trim().toLowerCase() === curCat) : [];
    const pool = sameCat.length >= 2 ? sameCat : raw;
    return [...pool].sort((a, b) => {
      const tb = safeRecordingTimestamp((b as any).recordingDate || (b as any).englishDate);
      const ta = safeRecordingTimestamp((a as any).recordingDate || (a as any).englishDate);
      return tb - ta || a.id.localeCompare(b.id);
    });
  })();
  const cleanVecRelated = [...vecRelated].filter(({ recording: item }) => {
    const dur = Number(item.durationSeconds);
    return !(dur > 0 && dur < 15);
  }).sort((a, b) => b.sim - a.sim || a.recording.id.localeCompare(b.recording.id));
  const seriesNav = (() => {
    if (!recording) return { prev: null as Recording | null, next: null as Recording | null, label: '', siblings: [] as Recording[], learnedCount: 0, totalCount: 0 };
    const homeRecs = getInstantHome<{ recordings?: Recording[] }>()?.recordings || [];
    const curCat = (recording.category || '').trim().toLowerCase();
    const curRabbi = (recording.rabbiId || recording.rabbiName || '').trim().toLowerCase();
    const siblings = homeRecs.filter((r) => {
      if (!r || !r.id) return false;
      const dur = Number(r.durationSeconds);
      if (dur > 0 && dur < 15) return false;
      const sameCat = curCat && (r.category || '').trim().toLowerCase() === curCat;
      const sameRabbi = curRabbi && ((r.rabbiId || '').trim().toLowerCase() === curRabbi || (r.rabbiName || '').trim().toLowerCase() === curRabbi);
      return sameCat && sameRabbi;
    });
    if (siblings.length < 2) return { prev: null as Recording | null, next: null as Recording | null, label: '', siblings: [] as Recording[], learnedCount: 0, totalCount: 0 };
    siblings.sort((a, b) => {
      const ta = safeRecordingTimestamp((a as any).recordingDate || (a as any).englishDate);
      const tb = safeRecordingTimestamp((b as any).recordingDate || (b as any).englishDate);
      if (ta && tb && ta !== tb) return ta - tb;
      return normalizeRecordingTitle(a.title).localeCompare(normalizeRecordingTitle(b.title), undefined, { numeric: true, sensitivity: 'base' });
    });
    const idx = siblings.findIndex((r) => r.id === recording.id);
    if (idx < 0) return { prev: null as Recording | null, next: null as Recording | null, label: '' };
    return {
      prev: idx > 0 ? siblings[idx - 1] : null,
      next: idx < siblings.length - 1 ? siblings[idx + 1] : null,
      label: `${idx + 1} of ${siblings.length}`,
      siblings,
      learnedCount: siblings.filter((s) => learnedSet.has(s.id)).length,
      totalCount: siblings.length,
    };
  })();
  const title = normalizeRecordingTitle(recording?.title) || 'Recording';
  const queuedSet = recording ? [toListenerRecording(recording), ...related.map(toListenerRecording)] : [];
  const startStudyAudio = () => {
    if (!validId) return;
    if (queuedSet[0]) { playForStudy(queuedSet[0], queuedSet); return; }
    const saved = getCachedPublicJson<{recordings?:Recording[]}>('/api/home?summary=1',true)?.recordings?.find(item=>item.id===validId);
    if (saved) { playForStudy(toListenerRecording(saved)); return; }
    const known = activeRecording?.id===validId ? activeRecording : toListenerRecording({
      id: validId, name: 'Recording', title: 'Recording',
      streamUrl: `/api/recordings/${encodeURIComponent(validId)}`,
    });
    playForStudy(known);
  };
  const skipSeconds = recording && typeof recording.shiurStartSeconds === 'number' && recording.shiurStartSeconds > 0 && recording.shiurSkipEnabled !== false ? recording.shiurStartSeconds : null;
  const [shareLabel, setShareLabel] = useState('↗ Share');
  const shareRecording = async () => {
    if (!recording) return;
    const savedAt = Math.floor(positions[recording.id] || 0);
    const at = activeRecording?.id === recording.id && savedAt > 5 ? savedAt : startAtParam;
    const path = `/recordings/${encodeURIComponent(recording.id)}${at > 0 ? `?t=${at}${hasFullTranscript(recording.id) ? '&study=transcript' : ''}` : ''}`;
    const url = Platform.OS === 'web' && typeof window !== 'undefined' ? `${window.location.origin}${path}` : `https://shivti3.vercel.app${path}`;
    const text = `${title}${recording.rabbiName ? ` — ${recording.rabbiName}` : ''}${at > 0 ? ` (from ${formatDuration(at)})` : ''}`;
    try {
      const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
      if (nav?.share) { await nav.share({ title: text, text, url }); return; }
      if (nav?.clipboard?.writeText) { await nav.clipboard.writeText(`${text}\n${url}`); }
      else if (typeof window !== 'undefined') { window.prompt('Copy this link:', url); return; }
      setShareLabel('✓ Link copied');
      setTimeout(() => setShareLabel('↗ Share'), 2500);
    } catch { /* user dismissed the share sheet */ }
  };
  const showSkipButton = skipSeconds !== null && activeRecording?.id !== recording?.id;
  const coverUrl = recording?.coverUrl || recording?.rabbiPhotoUrl;
  const coverImage = coverUrl ? <Image contentFit="cover" contentPosition="top" source={{ uri: apiUrl(coverUrl) }} style={StyleSheet.absoluteFill} transition={0} /> : <Text style={styles.coverFallback}>SHIUR</Text>;
  const portraitHref = Platform.OS === 'web' && recording && recording.rabbiName && coverUrl && coverUrl === recording.rabbiPhotoUrl ? recordingBrowseHref('rabbis', recording.rabbiId) : undefined;
  return <SafeAreaView style={styles.safe}><ScrollView contentContainerStyle={styles.container}>
    <PublicHeader />
    {recording && (
      <View accessibilityLabel="Breadcrumbs" style={styles.breadcrumbs}>
        <Link href="/" asChild><Pressable accessibilityRole="link"><Text style={styles.crumbLink}>Home</Text></Pressable></Link>
        {recording.category && (
          <>
            <Text style={styles.crumbSep}>›</Text>
            <Link href={((recording.categoryId ? `/categories/${encodeURIComponent(recording.categoryId)}` : `/search?q=${encodeURIComponent(recording.category)}`) as never)} asChild>
              <Pressable accessibilityRole="link"><Text style={styles.crumbLink}>{recording.category}</Text></Pressable>
            </Link>
          </>
        )}
        {recording.rabbiName && recording.rabbiId && (
          <>
            <Text style={styles.crumbSep}>›</Text>
            <Link href={`/rabbis/${encodeURIComponent(recording.rabbiId)}` as never} asChild>
              <Pressable accessibilityRole="link"><Text style={styles.crumbLink}>{recording.rabbiName}</Text></Pressable>
            </Link>
          </>
        )}
        <Text style={styles.crumbSep}>›</Text>
        <Text numberOfLines={1} style={styles.crumbCurrent}>{shiurSummary?.title || title}</Text>
      </View>
    )}
    {recording ? <>{portraitHref ? <Link href={portraitHref as never} asChild><Pressable accessibilityRole="link" accessibilityLabel={`Browse shiurim by ${recording.rabbiName}`} style={styles.cover}>{coverImage}</Pressable></Link> : <View style={styles.cover}>{coverImage}</View>}<Text style={styles.eyebrow}>RECORDING</Text><Text style={styles.title}>{shiurSummary?.title || title}</Text>{shiurSummary?.subtitle && <Text style={styles.summarySub}>{shiurSummary.subtitle}</Text>}<RecordingTopicLabel recording={recording} style={styles.folderLabel} /><RecordingRabbiLabel recording={recording} style={styles.meta} suffix={recording.durationSeconds && recording.durationSeconds > 0 ? ` · ${formatDuration(recording.durationSeconds)}` : ''} />{recording.hotlineId && <View style={styles.hotline}><Text style={styles.hotlineText}>Hotline ID · {recording.hotlineId}#</Text><Text style={styles.hotlineHint}>From the hotline menu, enter this ID and press #. You can also wait three seconds after the last digit.</Text></View>}{recording.description && <Text style={styles.description}>{recording.description}</Text>}</> : <View style={styles.detailsState}>
      <Text style={styles.eyebrow}>RECORDING</Text>
      <Text style={styles.title}>Recording</Text>
      {!validId || failedId === validId ? <>
        <Text accessibilityLiveRegion="polite" style={styles.description}>{validId ? 'Recording details are temporarily unavailable.' : 'This recording link isn’t valid.'}</Text>
        <View style={styles.stateActions}>
          {Platform.OS === 'web' && validId && slowId === validId && <Pressable accessibilityRole="button" onPress={() => triggerDownload(validId)} style={styles.secondary}><Text style={styles.secondaryText}>↓ Download audio</Text></Pressable>}
          {!!validId && <Pressable accessibilityRole="button" onPress={() => { setFailedId(null); setAttempt(n => n + 1); }} style={styles.secondary}><Text style={styles.secondaryText}>Retry recording details</Text></Pressable>}
          <Link href="/" asChild><Pressable accessibilityRole="link" style={styles.secondary}><Text style={styles.secondaryText}>Back to Shivti</Text></Pressable></Link>
        </View>
      </> : <View accessibilityRole="progressbar" accessibilityLabel="Loading recording details" style={styles.detailLoader}><ActivityIndicator color="#2d6cdf" /><Text style={styles.meta}>Loading recording details…</Text></View>}
    </View>}
    <View style={styles.actions}>{recording && <><Pressable accessibilityRole="button" onPress={() => { play(toListenerRecording(recording), queuedSet, startAtParam > 0 ? startAtParam : undefined); if (Platform.OS === 'web' && startAtParam > 0 && hasFullTranscript(recording.id)) { studyController.open({ recordingId: recording.id, title, rabbi: recording.rabbiName || undefined, rabbiHref: recordingBrowseHref('rabbis', recording.rabbiId), storyRange, onPlay: startStudyAudio }); } }} style={styles.primary}><Text style={styles.primaryText}>{startAtParam > 0 ? `▶  Play from ${formatDuration(startAtParam)}` : '▶  Play recording'}</Text></Pressable><Pressable accessibilityRole="button" accessibilityState={{ selected: isLearned(recording.id) }} onPress={() => toggleLearned(recording.id)} style={[styles.secondary, isLearned(recording.id) && { backgroundColor: '#127d77', borderColor: '#127d77' }]}><Text style={[styles.secondaryText, isLearned(recording.id) && { color: '#ffffff' }]}>{isLearned(recording.id) ? '✓ Learned' : '○ Mark as Learned'}</Text></Pressable><Pressable accessibilityRole="button" accessibilityState={{ selected: isFavorite(recording.id) }} onPress={() => toggleFavorite(recording.id)} style={styles.secondary}><Text style={styles.secondaryText}>{isFavorite(recording.id) ? '★ Saved' : '☆ Save'}</Text></Pressable><Pressable accessibilityRole="button" onPress={() => addToQueue(toListenerRecording(recording))} style={styles.secondary}><Text style={styles.secondaryText}>＋ Queue</Text></Pressable><Pressable accessibilityRole="button" onPress={() => triggerDownload(recording.id)} style={styles.secondary}><Text style={styles.secondaryText}>↓ Download</Text></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Share this shiur" onPress={() => void shareRecording()} style={styles.secondary}><Text style={styles.secondaryText}>{shareLabel}</Text></Pressable></>}
      {Platform.OS === 'web' && validId && (recording || !validId.startsWith('torahanytime-')) && <ShiurStudy key={validId} recordingId={validId} title={title} rabbi={recording?.rabbiName || undefined} rabbiHref={recordingBrowseHref('rabbis', recording?.rabbiId)} storyRange={storyRange} startOpen={study === 'transcript' || startAtParam > 0} onPlay={startStudyAudio} />}
    </View>{recording && showSkipButton && <Pressable accessibilityRole="button" accessibilityLabel={`Skip to shiur at ${Math.floor(skipSeconds / 60)}:${String(Math.floor(skipSeconds % 60)).padStart(2, '0')}`} onPress={() => { if (activeRecording?.id === recording.id) { seekTo(skipSeconds); if (!isPlaying) resumePlayback(); } else { play(toListenerRecording(recording), queuedSet, skipSeconds); } }} style={styles.skipButton}><Text style={styles.skipButtonText}>{`Skip to Shiur · ${Math.floor(skipSeconds / 60)}:${String(Math.floor(skipSeconds % 60)).padStart(2, '0')}`}</Text></Pressable>}
    {recording && (seriesNav.prev || seriesNav.next) && (
      <View style={{ marginTop: 18, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 180 }}>
            <View style={{ flex: 1, maxWidth: 220, height: 7, borderRadius: 999, backgroundColor: design.colors.tint, overflow: 'hidden' }}>
              <View style={{ width: `${seriesNav.totalCount ? Math.round((seriesNav.learnedCount / seriesNav.totalCount) * 100) : 0}%`, height: '100%', backgroundColor: '#127d77', borderRadius: 999 }} />
            </View>
            <Text style={styles.seriesNavCount}>{seriesNav.learnedCount} / {seriesNav.totalCount} learned · {seriesNav.label}</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => playAll(seriesNav.siblings.map(toListenerRecording))}
            style={{ backgroundColor: design.colors.tint, borderColor: design.colors.border, borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 }}
          >
            <Text style={{ color: design.colors.accentInk, fontSize: 12, fontWeight: '700' }}>▶ Play series (auto-play next)</Text>
          </Pressable>
        </View>
        <View style={[styles.seriesNavRow, { marginTop: 0 }]}>
          {seriesNav.prev ? (
            <Link href={`/recordings/${encodeURIComponent(seriesNav.prev.id)}` as never} asChild>
              <Pressable accessibilityRole="link" style={styles.seriesNavBtn}>
                <Text style={styles.seriesNavLabel}>‹ Previous in series</Text>
                <Text numberOfLines={1} style={styles.seriesNavTitle}>{normalizeRecordingTitle(seriesNav.prev.title)}</Text>
              </Pressable>
            </Link>
          ) : <View style={{ flex: 1 }} />}
          {seriesNav.next ? (
            <Link href={`/recordings/${encodeURIComponent(seriesNav.next.id)}` as never} asChild>
              <Pressable accessibilityRole="link" style={styles.seriesNavBtnNext}>
                <Text style={styles.seriesNavLabel}>Next in series ›</Text>
                <Text numberOfLines={1} style={styles.seriesNavTitle}>{normalizeRecordingTitle(seriesNav.next.title)}</Text>
              </Pressable>
            </Link>
          ) : <View style={{ flex: 1 }} />}
        </View>
      </View>
    )}
    {Platform.OS === 'web' && recording && chapters.length > 0 && (
      <View style={styles.chaptersBox}>
        <Text style={styles.chaptersHeading}>Chapters</Text>
        <View style={styles.chaptersList}>
          {chapters.map((ch, idx) => (
            <Pressable
              key={`${ch.startSec}-${idx}`}
              accessibilityRole="button"
              onPress={() => {
                play(toListenerRecording(recording), queuedSet, ch.startSec);
                if (hasFullTranscript(recording.id)) {
                  studyController.open({ recordingId: recording.id, title, rabbi: recording.rabbiName || undefined, rabbiHref: recordingBrowseHref('rabbis', recording.rabbiId), onPlay: startStudyAudio });
                }
              }}
              style={styles.chapterPill}
            >
              <Text style={styles.chapterTime}>{formatChapterTime(ch.startSec)}</Text>
              <Text style={styles.chapterLabel}>{ch.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    )}
    {Platform.OS === 'web' && recording && onlineSources.length > 0 && (
      <View style={styles.chaptersBox}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <Text style={[styles.chaptersHeading, { marginBottom: 0 }]}>Mareh Mekomos (Verified on Sefaria)</Text>
          <Link href={'/search' as never} asChild>
            <Pressable accessibilityRole="link"><Text style={{ color: design.colors.accentInk, fontSize: 12, fontWeight: '700' }}>Search sources →</Text></Pressable>
          </Link>
        </View>
        <View style={styles.chaptersList}>
          {onlineSources.map((src, idx) => (
            <View key={`${src.ref}-${idx}`} style={[styles.chapterPill, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open ${src.label} with interlinear translation`}
                onPress={() => setActiveSource(src)}
                style={{ flex: 1, minWidth: 160 }}
              >
                <Text style={{ color: '#086368', fontWeight: '700', fontSize: 13.5 }}>{src.label}</Text>
                <Text style={{ color: design.colors.muted, fontSize: 11.5, marginTop: 1 }}>
                  {src.ref} · Tap for translation &amp; interlinear
                </Text>
              </Pressable>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ color: design.colors.muted, fontSize: 11.5 }}>{src.category}</Text>
                {typeof src.startSec === 'number' && src.startSec > 0 && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      play(toListenerRecording(recording), queuedSet, src.startSec);
                      if (hasFullTranscript(recording.id)) {
                        studyController.open({ recordingId: recording.id, title, rabbi: recording.rabbiName || undefined, rabbiHref: recordingBrowseHref('rabbis', recording.rabbiId), onPlay: startStudyAudio });
                      }
                    }}
                  >
                    <Text style={styles.chapterTime}>{formatChapterTime(src.startSec)}</Text>
                  </Pressable>
                )}
              </View>
            </View>
          ))}
        </View>
      </View>
    )}
    {(cleanVecRelated.length > 0 || cleanRelated.length > 0) && (
      <>
        <Text style={styles.heading}>{cleanVecRelated.length > 0 ? 'Related shiurim (by topic)' : 'Related recordings'}</Text>
        {(cleanVecRelated.length > 0
          ? cleanVecRelated.map(({ recording: item, crossRabbi }) => (
            <View key={item.id} style={styles.related}>
              <Link href={`/recordings/${encodeURIComponent(item.id)}` as never} asChild>
                <Pressable accessibilityRole="link">
                  <Text style={styles.relatedTitle}>{normalizeRecordingTitle(item.title)}</Text>
                </Pressable>
              </Link>
              <View style={styles.relatedBadgeRow}>
                <Text style={styles.relatedBadge}>{crossRabbi ? 'Cross-Rabbi match' : 'Similar topic'}</Text>
                <RecordingRabbiLabel recording={item} style={styles.relatedMetaInline} suffix={item.durationSeconds && item.durationSeconds > 0 ? ` · ${formatDuration(item.durationSeconds)}` : ''} />
              </View>
            </View>
          ))
          : cleanRelated.map((item) => Platform.OS === 'web' ? <View key={item.id} style={styles.related}><Link href={`/recordings/${encodeURIComponent(item.id)}` as never} asChild><Pressable accessibilityRole="link"><Text style={styles.relatedTitle}>{normalizeRecordingTitle(item.title)}</Text></Pressable></Link><RecordingTopicLabel recording={item} style={styles.folderLabel} /><RecordingRabbiLabel recording={item} style={styles.relatedMeta} suffix={item.durationSeconds && item.durationSeconds > 0 ? ` · ${formatDuration(item.durationSeconds)}` : ''} /></View> : <Pressable key={item.id} onPress={() => router.push(`/recordings/${item.id}` as never)} style={styles.related}>  <Text style={styles.relatedTitle}>{normalizeRecordingTitle(item.title)}</Text><Text style={styles.folderLabel}>{recordingFolderLabel(item)}</Text><Text style={styles.relatedMeta}>{item.rabbiName || 'Shivti'}{item.durationSeconds && item.durationSeconds > 0 ? ` · ${formatDuration(item.durationSeconds)}` : ''}</Text></Pressable>))}
      </>
    )}
    <ContributorFooter /></ScrollView>
    {Platform.OS === 'web' && activeSource && (
      <SourceReaderModal
        source={activeSource}
        theme={themeMode === 'dark' ? 'night' : 'day'}
        onJumpToTime={recording ? (sec) => {
          play(toListenerRecording(recording), queuedSet, sec);
          if (hasFullTranscript(recording.id)) {
            studyController.open({ recordingId: recording.id, title, rabbi: recording.rabbiName || undefined, rabbiHref: recordingBrowseHref('rabbis', recording.rabbiId), onPlay: startStudyAudio });
          }
        } : undefined}
        onClose={() => setActiveSource(null)}
      />
    )}
    </SafeAreaView>;}
  function formatDuration(seconds: number) { return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`; }
  const styles = StyleSheet.create({ breadcrumbs: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 12, marginBottom: 4 }, crumbLink: { color: design.colors.accentInk, fontSize: 13, fontWeight: '600' }, crumbSep: { color: design.colors.muted, fontSize: 13 }, crumbCurrent: { color: design.colors.muted, fontSize: 13, fontWeight: '600', flexShrink: 1 }, seriesNavRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginTop: 18 }, seriesNavBtn: { flex: 1, minWidth: 160, backgroundColor: design.colors.surface, borderColor: design.colors.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, gap: 2 }, seriesNavBtnNext: { flex: 1, minWidth: 160, alignItems: 'flex-end', backgroundColor: design.colors.surface, borderColor: design.colors.border, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, gap: 2 }, seriesNavLabel: { color: design.colors.accentInk, fontSize: 11.5, fontWeight: '700', letterSpacing: 0.2 }, seriesNavTitle: { color: design.colors.ink, fontSize: 13.5, fontWeight: '600' }, seriesNavCount: { color: design.colors.muted, fontSize: 12, fontWeight: '700' }, hotline: { marginTop: 16, padding: 14, borderRadius: 12, backgroundColor: design.colors.tint, borderColor: design.colors.border, borderWidth: 1 }, hotlineText: { color: design.colors.accentInk, fontWeight: '700', fontSize: 14 }, hotlineHint: { color: design.colors.muted, fontSize: 12, marginTop: 4, lineHeight: 18 }, safe: { backgroundColor: design.colors.canvas, flex: 1 }, detailsState: { paddingVertical: 14 }, detailLoader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18 }, stateActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }, container: { alignSelf: 'center', maxWidth: 1120, paddingHorizontal: 22, paddingTop: 18, paddingBottom: 230, width: '100%' }, cover: { alignSelf: 'center', backgroundColor: design.colors.tint, borderRadius: 26, height: 280, marginTop: 24, marginBottom: 24, maxWidth: 280, overflow: 'hidden', width: '100%' }, coverFallback: { color: design.colors.accent, fontSize: 28, fontWeight: '800', textAlign: 'center', marginTop: 100 }, eyebrow: { color: design.colors.accent, fontSize: 10, fontWeight: '800' , letterSpacing: 1.5 }, title: { color: design.colors.ink, fontFamily: design.editorialFont, fontSize: 36, fontWeight: '400', letterSpacing: -0.8, lineHeight: 45, marginTop: 12 }, folderLabel: { color: design.colors.accentInk, fontSize: 12, fontWeight: '700', marginTop: 4 }, meta: { color: design.colors.accent, marginTop: 8 }, date: { color: design.colors.muted, fontSize: 13, marginTop: 6 }, description: { color: design.colors.muted, fontSize: 15, lineHeight: 23, marginTop: 22 }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 26 }, primary: { backgroundColor: design.colors.accent, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 14 }, primaryText: { color: design.colors.surface, fontWeight: '800' }, secondary: { borderColor: design.colors.border, borderRadius: 10, borderWidth: 1, backgroundColor: design.colors.surface, paddingHorizontal: 15, paddingVertical: 12 }, secondaryText: { color: design.colors.ink, fontWeight: '700' }, skipButton: { backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, marginTop: 18, paddingHorizontal: 16, paddingVertical: 10 }, skipButtonText: { color: design.colors.accentInk, fontSize: 12, fontWeight: '800', letterSpacing: 0.2 }, heading: { color: design.colors.ink, fontSize: 20, fontWeight: '800', marginTop: 34 }, related: { borderBottomColor: design.colors.border, borderBottomWidth: 1, paddingVertical: 14 }, relatedTitle: { color: design.colors.ink, fontWeight: '700' }, relatedMeta: { color: design.colors.muted, fontSize: 12, marginTop: 4 }, summarySub: { color: design.colors.muted, fontSize: 16, lineHeight: 24, marginTop: 8 }, chaptersBox: { marginTop: 22, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: design.colors.border, backgroundColor: design.colors.surface }, chaptersHeading: { color: design.colors.ink, fontSize: 14, fontWeight: '800', marginBottom: 10, letterSpacing: 0.3 }, chaptersList: { gap: 7 }, chapterPill: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: design.colors.canvas, borderWidth: 1, borderColor: design.colors.border }, chapterTime: { color: design.colors.accentInk, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'], minWidth: 42 }, chapterLabel: { color: design.colors.ink, fontSize: 13.5, fontWeight: '600', flex: 1 }, relatedBadgeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 5 }, relatedBadge: { color: design.colors.accentInk, backgroundColor: design.colors.tint, fontSize: 10.5, fontWeight: '800', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 }, relatedMetaInline: { color: design.colors.muted, fontSize: 12 } });
