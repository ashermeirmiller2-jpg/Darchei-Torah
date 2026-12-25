import { triggerDownload } from '@/lib/download-recording';
import { recordingBrowseHref, RecordingRabbiLabel } from '@/components/recording-browse-metadata';
import { useShiurStudy } from '@/components/shiur-study';
import { hasFullTranscript } from '@/lib/generated-transcript-availability';
import { publicDesign as design } from '@/constants/public-design';
import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatChapterTime, loadShiurInsights, type ShiurChapter } from '@/lib/shiur-insights';

import { getShiurSkipSeconds, useListener } from '@/components/listener-provider';
import { SeekBar } from '@/components/seek-bar';
import { SleepTimerControls } from '@/components/sleep-timer-controls';
import { PublicIcon } from '@/components/public-icon';
import { normalizeRecordingTitle } from '@/lib/recording-title';

const neutralCover = require('@/assets/shiur-covers/fallback.png');

function format(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

export default function FullPlayer() {
  const router = useRouter();
  const study = useShiurStudy();
  const {
    activeRecording,
    status,
    positions,
    player,
    next,
    previous,
    shuffle,
    toggleShuffle,
    queue,
    play,
    seekTo,
    seekBy,
    repeatMode,
    setRepeatMode,
    playbackRate,
    playbackRateError,
    setPlaybackRate,
    isFavorite,
    toggleFavorite,
    removeFromQueue,
    clearQueue,
    addToQueue,
    savePosition,
    resumeFromSavedPosition,
  } = useListener();
  useFocusEffect(useCallback(() => () => savePosition(), [savePosition]));
  const [chapters, setChapters] = useState<ShiurChapter[]>([]);
  useEffect(() => {
    if (Platform.OS !== 'web' || !activeRecording?.id) { setChapters([]); return; }
    let active = true;
    void loadShiurInsights().then((b) => { if (active) setChapters(b.chapters[activeRecording.id] || []); });
    return () => { active = false; };
  }, [activeRecording?.id]);
  const activeChapterIdx = useMemo(() => {
    if (!chapters.length) return -1;
    let idx = 0;
    for (let i = 0; i < chapters.length; i++) {
      if (status.currentTime + 0.5 >= chapters[i].startSec) idx = i;
    }
    return idx;
  }, [chapters, status.currentTime]);
  const prevChapter = activeChapterIdx > 0 ? chapters[activeChapterIdx - 1] : null;
  const nextChapter = activeChapterIdx >= 0 && activeChapterIdx + 1 < chapters.length ? chapters[activeChapterIdx + 1] : null;

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/' as never);
  };

  if (!activeRecording) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.topHeader}>
          <Pressable accessibilityLabel="Back" onPress={goBack} style={styles.backBtn}>
            <Text style={styles.close}>‹ Back</Text>
          </Pressable>
        </View>
        <Text style={styles.empty}>Nothing is playing.</Text>
      </SafeAreaView>
    );
  }

  const title = normalizeRecordingTitle(activeRecording.title);
  const shiurSkipSeconds = getShiurSkipSeconds(activeRecording);
  const showSkipToShiur =
    shiurSkipSeconds !== null && status.currentTime < shiurSkipSeconds - 1 && (status.duration <= 0 || status.duration > shiurSkipSeconds);
  const savedPosition = Number(positions[activeRecording.id]);
  const canContinue =
    Number.isFinite(savedPosition) &&
    savedPosition > status.currentTime + 5 &&
    savedPosition > 5 &&
    (status.duration <= 0 || savedPosition < status.duration - 5);
  const upNext = queue.filter((recording) => recording.id !== activeRecording.id);
  const transcriptAvailable = Platform.OS === 'web' && hasFullTranscript(activeRecording.id);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <View style={styles.topHeader}>
          <Pressable accessibilityLabel="Close full-screen player" onPress={goBack} style={styles.backBtn}>
            <Text style={styles.close}>‹ Back</Text>
          </Pressable>
          <Text style={styles.topEyebrow}>NOW PLAYING</Text>
          {transcriptAvailable ? (
            <Pressable
              accessibilityLabel={`Open full-screen transcript for ${title}`}
              onPress={() =>
                study.open({
                  recordingId: activeRecording.id,
                  title: title || 'Recording',
                  rabbi: activeRecording.speaker || undefined,
                  rabbiHref: recordingBrowseHref('rabbis', activeRecording.rabbiId),
                })
              }
              style={styles.topTranscriptBtn}
            >
              <PublicIcon name="transcript" color="#fff" size={14} />
              <Text style={styles.topTranscriptText}>Transcript</Text>
            </Pressable>
          ) : (
            <View style={styles.topSpacer} />
          )}
        </View>

        <View style={styles.cover}>
          {activeRecording.coverUrl ? (
            <Image contentFit="cover" source={{ uri: activeRecording.coverUrl }} style={StyleSheet.absoluteFill} />
          ) : (
            <Image source={neutralCover} style={styles.mark} />
          )}
        </View>

        <Text style={styles.title}>{title}</Text>
        <RecordingRabbiLabel
          recording={{ rabbiId: activeRecording.rabbiId, rabbiName: activeRecording.speaker }}
          style={styles.speaker}
          suffix={activeRecording.durationSeconds && activeRecording.durationSeconds > 0 ? ` · ${format(activeRecording.durationSeconds)}` : ''}
        />

        <SeekBar currentTime={status.currentTime} duration={status.duration} onSeek={(seconds) => void seekTo(seconds)} style={styles.track} />

        <View style={styles.times}>
          <Text style={styles.timeText}>{format(status.currentTime)}</Text>
          <Text style={styles.timeText}>{format(status.duration)}</Text>
        </View>

        <View style={styles.controls}>
          <Pressable accessibilityLabel="Rewind 15 seconds" onPress={() => seekBy(-15)} style={styles.seekPill}>
            <Text style={styles.seekPillText}>↶ 15s</Text>
          </Pressable>
          <Pressable accessibilityLabel="Previous" onPress={previous} style={styles.controlButton}>
            <PublicIcon name="previous" size={18} />
          </Pressable>
          <Pressable
            accessibilityLabel={status.playing ? 'Pause' : 'Play'}
            onPress={() => (status.playing ? player.pause() : player.play())}
            style={styles.main}
          >
            <PublicIcon name={status.playing ? 'pause' : 'play'} color="#fff" size={26} filled={!status.playing} />
          </Pressable>
          <Pressable accessibilityLabel="Next" onPress={next} style={styles.controlButton}>
            <PublicIcon name="next" size={18} />
          </Pressable>
          <Pressable accessibilityLabel="Forward 30 seconds" onPress={() => seekBy(30)} style={styles.seekPill}>
            <Text style={styles.seekPillText}>↷ 30s</Text>
          </Pressable>
        </View>

        {canContinue && (
          <Pressable
            accessibilityLabel={`Continue where you left off at ${format(savedPosition)}`}
            onPress={resumeFromSavedPosition}
            style={styles.resumeButton}
          >
            <Text style={styles.resumeText}>Continue where you left off · {format(savedPosition)}</Text>
          </Pressable>
        )}

        {showSkipToShiur && (
          <Pressable
            accessibilityLabel={`Skip to shiur at ${format(shiurSkipSeconds)}`}
            onPress={() => {
              seekTo(shiurSkipSeconds);
              if (!status.playing) player.play();
            }}
            style={styles.skipButton}
          >
            <Text style={styles.skipButtonText}>{`Skip to Shiur · ${format(shiurSkipSeconds)}`}</Text>
          </Pressable>
        )}

        <View style={styles.actions}>
          <Pressable onPress={() => toggleFavorite(activeRecording.id)} style={styles.actionChip}>
            <Text style={styles.action}>{isFavorite(activeRecording.id) ? '★ Saved' : '☆ Save'}</Text>
          </Pressable>
          <Pressable onPress={() => addToQueue(activeRecording)} style={styles.actionChip}>
            <Text style={styles.action}>＋ Queue</Text>
          </Pressable>
          <Pressable onPress={() => triggerDownload(activeRecording.id)} style={styles.actionChip}>
            <Text style={styles.action}>↓ Download</Text>
          </Pressable>
          <Pressable onPress={toggleShuffle} style={[styles.actionChip, shuffle && styles.actionChipActive]}>
            <Text style={styles.action}>{shuffle ? '↝ Shuffle on' : '↝ Shuffle'}</Text>
          </Pressable>
          <Pressable
            onPress={() => setRepeatMode(repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off')}
            style={[styles.actionChip, repeatMode !== 'off' && styles.actionChipActive]}
          >
            <Text style={styles.action}>↻ {repeatMode === 'off' ? 'Repeat' : `Repeat ${repeatMode}`}</Text>
          </Pressable>
        </View>

        <View style={styles.rateRow}>
          <Text style={styles.rateLabel}>Speed</Text>
          <View style={styles.speedOptions}>
            {[1, 1.25, 1.5, 2].map((rate) => (
              <Pressable
                key={rate}
                onPress={() => setPlaybackRate(rate)}
                style={[styles.speedChip, playbackRate === rate && styles.speedChipActive]}
              >
                <Text style={[styles.speedChipText, playbackRate === rate && styles.speedChipTextActive]}>{rate}x</Text>
              </Pressable>
            ))}
          </View>
        </View>
        {playbackRateError ? <Text style={styles.rateError}>{playbackRateError}</Text> : null}

        <View style={styles.sleepWrap}>
          <SleepTimerControls />
        </View>

        {chapters.length > 0 && (
          <View style={styles.chaptersCard}>
            <View style={styles.chaptersHeader}>
              <Text style={styles.chaptersTitle}>Chapters ({chapters.length})</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {prevChapter && (
                  <Pressable accessibilityRole="button" onPress={() => { void seekTo(prevChapter.startSec); player.play(); }} style={styles.chapterNavBtn}>
                    <Text style={styles.chapterNavText}>‹ Prev Ch</Text>
                  </Pressable>
                )}
                {nextChapter && (
                  <Pressable accessibilityRole="button" onPress={() => { void seekTo(nextChapter.startSec); player.play(); }} style={styles.chapterNavBtn}>
                    <Text style={styles.chapterNavText}>Next Ch ›</Text>
                  </Pressable>
                )}
              </View>
            </View>
            {chapters.map((ch, idx) => {
              const isCurrent = idx === activeChapterIdx;
              return (
                <Pressable
                  key={`${ch.startSec}-${idx}`}
                  accessibilityRole="button"
                  onPress={() => { void seekTo(ch.startSec); player.play(); }}
                  style={[styles.chapterRow, isCurrent && styles.chapterRowActive]}
                >
                  <Text style={[styles.chapterTime, isCurrent && styles.chapterTimeActive]}>{formatChapterTime(ch.startSec)}</Text>
                  <Text numberOfLines={1} style={[styles.chapterLabel, isCurrent && styles.chapterLabelActive]}>{ch.label}</Text>
                </Pressable>
              );
            })}
          </View>
        )}

        <View style={styles.queueHeader}>
          <Text style={styles.queueTitle}>Up Next</Text>
          {queue.length > 1 && (
            <Pressable onPress={clearQueue}>
              <Text style={styles.action}>Clear queue</Text>
            </Pressable>
          )}
        </View>

        {upNext.length ? (
          upNext.map((recording) => (
            <View key={recording.id} style={styles.queueItem}>
              <Pressable onPress={() => play(recording, queue)} style={styles.queueCopy}>
                <Text style={styles.queueText}>{normalizeRecordingTitle(recording.title)}</Text>
                <RecordingRabbiLabel
                  recording={{ rabbiId: recording.rabbiId, rabbiName: recording.speaker }}
                  style={styles.queueSpeaker}
                  suffix={recording.durationSeconds && recording.durationSeconds > 0 ? ` · ${format(recording.durationSeconds)}` : ''}
                />
              </Pressable>
              <Pressable accessibilityLabel={`Remove ${recording.title} from queue`} onPress={() => removeFromQueue(recording.id)}>
                <Text style={styles.action}>×</Text>
              </Pressable>
            </View>
          ))
        ) : (
          <Text style={styles.emptyText}>No queued recordings.</Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { backgroundColor: design.colors.canvas, flex: 1 },
  container: { alignItems: 'center', alignSelf: 'center', maxWidth: 560, padding: 20, paddingTop: 16, paddingBottom: 72, width: '100%' },
  topHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginBottom: 18, width: '100%' },
  backBtn: { backgroundColor: design.colors.tint, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  close: { color: design.colors.accentInk, fontSize: 14, fontWeight: '700' },
  topEyebrow: { color: design.colors.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1.6 },
  topTranscriptBtn: { alignItems: 'center', backgroundColor: design.colors.accent, borderRadius: 999, flexDirection: 'row', gap: 6, paddingHorizontal: 12, paddingVertical: 8 },
  topTranscriptText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  topSpacer: { width: 72 },
  cover: { alignItems: 'center', backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 24, borderWidth: 1, height: 176, justifyContent: 'center', overflow: 'hidden', width: 176 },
  mark: { height: 70, resizeMode: 'contain', width: 70 },
  title: { color: design.colors.ink, fontFamily: design.editorialFont, fontSize: 24, fontWeight: '400', lineHeight: 31, letterSpacing: -0.5, marginTop: 18, textAlign: 'center', width: '100%' },
  speaker: { color: design.colors.accent, fontSize: 14, marginTop: 6, textAlign: 'center' },
  track: { backgroundColor: design.colors.border, borderRadius: 999, height: 9, marginTop: 22, overflow: 'hidden', width: '100%' },
  times: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 7, width: '100%' },
  timeText: { color: design.colors.muted, fontSize: 12, fontVariant: ['tabular-nums'] },
  controls: { alignItems: 'center', flexDirection: 'row', gap: 12, justifyContent: 'center', marginTop: 18 },
  controlButton: { alignItems: 'center', backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, height: 42, justifyContent: 'center', width: 42 },
  seekPill: { alignItems: 'center', backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, height: 38, justifyContent: 'center', paddingHorizontal: 11 },
  seekPillText: { color: design.colors.accentInk, fontSize: 12, fontWeight: '800' },
  main: { alignItems: 'center', backgroundColor: design.colors.accent, borderRadius: 999, height: 64, justifyContent: 'center', width: 64 },
  resumeButton: { backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, marginTop: 14, paddingHorizontal: 14, paddingVertical: 9 },
  resumeText: { color: design.colors.accentInk, fontSize: 12, fontWeight: '800', textAlign: 'center' },
  skipButton: { backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, marginTop: 12, paddingHorizontal: 14, paddingVertical: 8 },
  skipButtonText: { color: design.colors.accentInk, fontSize: 12, fontWeight: '800', letterSpacing: 0.2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginTop: 20 },
  actionChip: { backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 9 },
  actionChipActive: { backgroundColor: design.colors.mint, borderColor: design.colors.accent },
  action: { color: design.colors.accentInk, fontSize: 12, fontWeight: '700' },
  rateRow: { alignItems: 'center', alignSelf: 'stretch', backgroundColor: design.colors.surface, borderColor: design.colors.border, borderRadius: 16, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', marginTop: 18, paddingHorizontal: 14, paddingVertical: 10 },
  rateLabel: { color: design.colors.ink, fontSize: 13, fontWeight: '700' },
  speedOptions: { flexDirection: 'row', gap: 6 },
  speedChip: { borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, justifyContent: 'center', minHeight: 36, paddingHorizontal: 12, paddingVertical: 6 },
  speedChipActive: { backgroundColor: design.colors.accent, borderColor: design.colors.accent },
  speedChipText: { color: design.colors.accentInk, fontSize: 12, fontWeight: '700' },
  speedChipTextActive: { color: '#fff' },
  rateError: { alignSelf: 'stretch', color: '#8f2d2d', fontSize: 12, marginTop: 8 },
  sleepWrap: { alignSelf: 'stretch', marginTop: 6 },
  queueHeader: { alignSelf: 'stretch', alignItems: 'center', borderTopColor: design.colors.border, borderTopWidth: 1, flexDirection: 'row', justifyContent: 'space-between', marginTop: 24, paddingTop: 16 },
  queueTitle: { color: design.colors.ink, fontSize: 18, fontWeight: '800' },
  queueItem: { alignItems: 'center', alignSelf: 'stretch', borderBottomColor: design.colors.border, borderBottomWidth: 1, flexDirection: 'row', gap: 10, paddingVertical: 12 },
  queueCopy: { flex: 1 },
  queueText: { color: design.colors.ink, fontSize: 13, fontWeight: '700' },
  queueSpeaker: { color: design.colors.muted, fontSize: 11, marginTop: 4 },
  emptyText: { alignSelf: 'flex-start', color: design.colors.muted, marginTop: 10 },
  empty: { color: design.colors.muted, margin: 30 },
  chaptersCard: { width: '100%', backgroundColor: design.colors.surface, borderColor: design.colors.border, borderWidth: 1, borderRadius: 16, padding: 14, marginTop: 18, gap: 4 },
  chaptersHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  chaptersTitle: { color: design.colors.ink, fontSize: 14, fontWeight: '800' },
  chapterNavBtn: { backgroundColor: design.colors.tint, borderColor: design.colors.border, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  chapterNavText: { color: design.colors.accentInk, fontSize: 11.5, fontWeight: '700' },
  chapterRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7, paddingHorizontal: 8, borderRadius: 9 },
  chapterRowActive: { backgroundColor: design.colors.tint },
  chapterTime: { color: design.colors.muted, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'], minWidth: 40 },
  chapterTimeActive: { color: design.colors.accentInk },
  chapterLabel: { color: design.colors.ink, fontSize: 13, flex: 1 },
  chapterLabelActive: { color: design.colors.accentInk, fontWeight: '700' },
});
