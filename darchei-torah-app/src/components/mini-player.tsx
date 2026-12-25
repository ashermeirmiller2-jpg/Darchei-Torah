import { triggerDownload } from '@/lib/download-recording';
import { recordingBrowseHref, RecordingRabbiLabel } from '@/components/recording-browse-metadata';
import { useShiurStudy } from '@/components/shiur-study';
import { hasFullTranscript } from '@/lib/generated-transcript-availability';
import { publicDesign as design } from '@/constants/public-design';
import { Image } from 'expo-image';
import { usePathname } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View, Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import { normalizeRecordingTitle } from '@/lib/recording-title';
import { getShiurSkipSeconds, useListener } from '@/components/listener-provider';
import { SeekBar } from '@/components/seek-bar';
import { SleepTimerControls } from '@/components/sleep-timer-controls';
import { PublicIcon } from '@/components/public-icon';
import { classifyLomdusRole, formatChapterTime, isGemaraShiur, loadShiurInsights, type ShiurChapter } from '@/lib/shiur-insights';

const neutralCover = require('@/assets/shiur-covers/fallback.png');

function formatTime(value: number) {
  if (!Number.isFinite(value) || value <= 0) return '0:00';
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60);
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

type LightMapEntry = { savedPct: number; cutExamples: number; keepSegments: Array<[number, number]> };

function getQuickDuration(segs: Array<[number, number]>): number {
  return segs.reduce((sum, [s, e]) => sum + Math.max(0, e - s), 0);
}

function toQuickTime(originalTime: number, segs: Array<[number, number]>): number {
  let acc = 0;
  for (let i = 0; i < segs.length; i++) {
    const [s, e] = segs[i];
    if (originalTime <= s) return acc;
    if (originalTime <= e) return acc + (originalTime - s);
    acc += Math.max(0, e - s);
  }
  return acc;
}

function toOriginalTime(quickTime: number, segs: Array<[number, number]>): number {
  if (!segs.length) return quickTime;
  let remaining = Math.max(0, quickTime);
  for (let i = 0; i < segs.length; i++) {
    const [s, e] = segs[i];
    const len = Math.max(0, e - s);
    if (remaining <= len) return s + remaining;
    remaining -= len;
  }
  return segs[segs.length - 1][1];
}

let cachedLightMap: Map<string, LightMapEntry> | null = null;
let lightPending: Promise<Map<string, LightMapEntry>> | null = null;
function loadLightMap(): Promise<Map<string, LightMapEntry>> {
  if (cachedLightMap) return Promise.resolve(cachedLightMap);
  if (lightPending) return lightPending;
  lightPending = fetch('/shivti-light.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      const m = new Map<string, LightMapEntry>();
      for (const it of d?.items || []) {
        if (it?.id && it?.hasAudioSkip && Array.isArray(it.keepSegments) && it.keepSegments.length > 1) {
          m.set(it.id, { savedPct: Number(it.savedPct || 0), cutExamples: Number(it.cutExamples || 0), keepSegments: it.keepSegments });
        }
      }
      cachedLightMap = m;
      return m;
    })
    .catch(() => new Map<string, LightMapEntry>());
  return lightPending;
}

export function MiniPlayer() {
  const pathname = usePathname();
  const study = useShiurStudy();
  const {
    activeRecording,
    status,
    positions,
    openFullPlayer,
    player,
    queue,
    next,
    previous,
    toggleFavorite,
    isFavorite,
    addToQueue,
    removeFromQueue,
    clearQueue,
    shuffle,
    toggleShuffle,
    repeatMode,
    setRepeatMode,
    playbackRate,
    setPlaybackRate,
    play,
    seekBy,
    resumeFromSavedPosition,
  } = useListener();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [artFailed, setArtFailed] = useState(false);
  useEffect(() => { setArtFailed(false); }, [activeRecording?.id, activeRecording?.coverUrl]);
  const [chapters, setChapters] = useState<ShiurChapter[]>([]);
  const [lightEntry, setLightEntry] = useState<LightMapEntry | null>(null);
  const [lightModeOn, setLightModeOn] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'web' || !activeRecording?.id) { setLightEntry(null); setLightModeOn(false); return; }
    let active = true;
    void loadLightMap().then((m) => { if (active) setLightEntry(m.get(activeRecording.id) || null); });
    return () => { active = false; };
  }, [activeRecording?.id]);
  useEffect(() => {
    if (Platform.OS !== 'web' || !lightModeOn || !lightEntry || !status.playing) return;
    const segs = lightEntry.keepSegments;
    const timer = setInterval(() => {
      const t = player.currentTime;
      for (let i = 0; i < segs.length; i++) {
        const [s, e] = segs[i];
        if (t < s - 0.15) {
          void player.seekTo(s);
          return;
        }
        if (t >= s - 0.15 && t <= e + 0.15) return;
      }
      const last = segs[segs.length - 1];
      if (last && t > last[1] + 0.2) player.pause();
    }, 280);
    return () => clearInterval(timer);
  }, [lightModeOn, lightEntry, status.playing, player]);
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
  useEffect(() => {
    if (status.playing || (activeRecording?.id && study.selectedId === activeRecording.id)) setDismissed(null);
  }, [status.playing, activeRecording?.id, study.selectedId]);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [hydrated, setHydrated] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [dockHeight, setDockHeight] = useState(140);

  useEffect(() => {
    if (!expanded || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [expanded]);

  useEffect(() => setHydrated(true), []);

  const upNext = useMemo(() => queue.filter((item) => item.id !== activeRecording?.id), [activeRecording?.id, queue]);

  const quickDuration = useMemo(
    () => (lightModeOn && lightEntry ? getQuickDuration(lightEntry.keepSegments) : 0),
    [lightModeOn, lightEntry]
  );
  const useQuickTimeline = lightModeOn && lightEntry !== null && quickDuration > 0;
  const displayDuration = useQuickTimeline ? quickDuration : status.duration;
  const displayCurrentTime =
    useQuickTimeline && lightEntry ? toQuickTime(status.currentTime, lightEntry.keepSegments) : status.currentTime;
  const handleSeek = (seconds: number) => {
    const target = useQuickTimeline && lightEntry ? toOriginalTime(seconds, lightEntry.keepSegments) : seconds;
    void player.seekTo(target);
  };

  // Hide the mini-player dock on the full-screen player route so it never covers player controls.
  if (!activeRecording || dismissed === activeRecording.id || pathname === '/player') return null;

  const isDesktop = hydrated && Platform.OS === 'web' && width >= 980;
  const shiurSkipSeconds = getShiurSkipSeconds(activeRecording);
  const showSkipToShiur =
    shiurSkipSeconds !== null && status.currentTime < shiurSkipSeconds - 1 && (status.duration <= 0 || status.duration > shiurSkipSeconds);
  const savedPosition = Number(positions[activeRecording.id]);
  const canContinue =
    Number.isFinite(savedPosition) &&
    savedPosition > status.currentTime + 5 &&
    savedPosition > 5 &&
    (status.duration <= 0 || savedPosition < status.duration - 5);
  const transcriptAvailable = Platform.OS === 'web' && hasFullTranscript(activeRecording.id);
  const title = normalizeRecordingTitle(activeRecording.title);
  const favorite = isFavorite(activeRecording.id);

  const openPanel = () => {
    if (isDesktop) {
      setExpanded((current) => !current);
      return;
    }
    openFullPlayer();
  };

  const openTranscript = (event?: { stopPropagation?: () => void }) => {
    event?.stopPropagation?.();
    setExpanded(false);
    study.open({
      recordingId: activeRecording.id,
      title: title || 'Recording',
      rabbi: activeRecording.speaker || undefined,
      rabbiHref: recordingBrowseHref('rabbis', activeRecording.rabbiId),
    });
  };

  const cycleRate = (event?: { stopPropagation?: () => void }) => {
    event?.stopPropagation?.();
    const rates = [1, 1.25, 1.5, 2];
    const nextRate = rates[(rates.indexOf(playbackRate) + 1) % rates.length] ?? 1;
    setPlaybackRate(nextRate);
  };

  const dockTree = (
    <>
      <View
        onLayout={(event) => setDockHeight(event.nativeEvent.layout.height)}
        testID="listening-dock"
        style={[
          styles.container,
          isDesktop && styles.containerDesktop,
          Platform.OS === 'web' && ({ pointerEvents: 'auto' } as any),
          { paddingBottom: Math.max(10, insets.bottom) },
        ]}
      >
        <View style={styles.topRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={isDesktop ? 'Toggle Now Playing panel' : 'Open full-screen player'}
            onPress={openPanel}
            style={styles.identity}
          >
            <View style={styles.art}>
              {activeRecording.coverUrl && !artFailed ? (
                <Image onError={() => setArtFailed(true)} source={{ uri: activeRecording.coverUrl }} style={StyleSheet.absoluteFill} />
              ) : (
                <Image source={neutralCover} style={styles.mark} />
              )}
            </View>
            <View style={styles.copy}>
              <Text style={styles.dockEyebrow}>SHIVTI · {status.playing ? 'LISTENING' : 'PAUSED'}</Text>
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
              <RecordingRabbiLabel
                recording={{ rabbiId: activeRecording.rabbiId, rabbiName: activeRecording.speaker }}
                style={styles.speaker}
                numberOfLines={1}
              />
            </View>
          </Pressable>

          {isDesktop && (
            <View style={styles.desktopCenterControls}>
              <Pressable accessibilityRole="button" accessibilityLabel="Previous recording" onPress={previous} style={styles.seekControl}>
                <PublicIcon name="previous" color={design.colors.onNavy} size={14} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Rewind 15 seconds" onPress={() => seekBy(-15)} style={styles.seekControl}>
                <Text style={styles.seekControlText}>↶ 15s</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={status.playing ? 'Pause' : 'Play'}
                onPress={() => (status.playing ? player.pause() : player.play())}
                style={styles.playDesktop}
              >
                <PublicIcon name={status.playing ? 'pause' : 'play'} color="#fff" size={20} filled={!status.playing} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Forward 30 seconds" onPress={() => seekBy(30)} style={styles.seekControl}>
                <Text style={styles.seekControlText}>↷ 30s</Text>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Next recording" onPress={next} style={styles.seekControl}>
                <PublicIcon name="next" color={design.colors.onNavy} size={14} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Playback speed ${playbackRate}x. Press to change speed.`}
                onPress={cycleRate}
                style={styles.seekControl}
              >
                <Text style={styles.seekControlText}>{playbackRate}x</Text>
              </Pressable>
              {lightEntry && (
                <View style={{ alignItems: 'center', gap: 2 }}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ checked: lightModeOn }}
                    accessibilityLabel="Shivti Quick — skips dead air, tangents, and extra examples"
                    onPress={() => setLightModeOn((v) => !v)}
                    {...(Platform.OS === 'web' ? { title: `Shivti Quick: skips dead air, tangents & extra examples (${lightEntry.savedPct}% shorter)` } : {})}
                    style={[styles.seekControl, lightModeOn && { backgroundColor: '#159b95', borderColor: '#49b4af' }]}
                  >
                    <Text style={[styles.seekControlText, lightModeOn && { color: '#fff' }]}>
                      {lightModeOn ? '⚡ Shivti Quick ON' : '⚡ Shivti Quick'}
                    </Text>
                  </Pressable>
                  <Text style={{ fontSize: 10, color: lightModeOn ? '#7ce3d0' : '#9bb2c5', maxWidth: 160, textAlign: 'center', lineHeight: 12 }}>
                    {lightModeOn
                      ? `Skipping extra parts (${lightEntry.savedPct}% shorter)`
                      : `Skips extra parts (${lightEntry.savedPct}% shorter)`}
                  </Text>
                </View>
              )}
              {canContinue && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Continue where you left off at ${formatTime(savedPosition)}`}
                  onPress={resumeFromSavedPosition}
                  style={styles.resumeButtonCompact}
                >
                  <Text style={styles.resumeText}>Continue · {formatTime(savedPosition)}</Text>
                </Pressable>
              )}
            </View>
          )}

          <View style={styles.rightControls}>
            {isDesktop ? (
              <>
                {transcriptAvailable && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Open full-screen transcript for ${title}`}
                    onPress={openTranscript}
                    style={styles.expand}
                  >
                    <Text style={styles.expandText}>Transcript</Text>
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={favorite ? 'Remove from favorites' : 'Add to favorites'}
                  onPress={() => toggleFavorite(activeRecording.id)}
                  style={[styles.seekControl, favorite && styles.seekControlActive]}
                >
                  <PublicIcon name="star" color={favorite ? '#fff' : design.colors.onNavy} size={15} filled={favorite} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded }}
                  onPress={() => setExpanded((current) => !current)}
                  style={styles.expand}
                >
                  <Text style={styles.expandText}>{expanded ? 'Minimize' : 'Now Playing'}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close player and pause audio"
                  onPress={() => {
                    player.pause();
                    setExpanded(false);
                    setDismissed(activeRecording.id);
                  }}
                  style={styles.dockCloseButton}
                >
                  <Text style={styles.dockCloseText}>×</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open full-screen player"
                  onPress={openFullPlayer}
                  style={styles.mobileExpandPill}
                >
                  <Text style={styles.mobileExpandText}>⌃</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close player and pause audio"
                  onPress={(e: any) => {
                    e?.stopPropagation?.();
                    player.pause();
                    setExpanded(false);
                    setDismissed(activeRecording.id);
                  }}
                  style={styles.dockCloseButton}
                >
                  <Text style={styles.dockCloseText}>×</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={status.playing ? 'Pause' : 'Play'}
                  onPress={(e: any) => {
                    e?.stopPropagation?.();
                    status.playing ? player.pause() : player.play();
                  }}
                  style={styles.play}
                >
                  <PublicIcon name={status.playing ? 'pause' : 'play'} color="#fff" size={22} filled={!status.playing} />
                </Pressable>
              </>
            )}
          </View>
        </View>

        <SeekBar currentTime={displayCurrentTime} duration={displayDuration} onSeek={handleSeek} style={styles.progress} />
        <View style={styles.dockTimes}>
          <Text style={styles.dockTime}>{formatTime(displayCurrentTime)}</Text>
          {chapters.length > 0 && activeChapterIdx >= 0 && (
            <View style={styles.dockChapterRow}>
              {prevChapter && (
                <Pressable accessibilityRole="button" accessibilityLabel="Previous chapter" onPress={() => { void player.seekTo(prevChapter.startSec); player.play(); }} style={styles.dockChapterBtn}>
                  <Text style={styles.dockChapterBtnText}>‹</Text>
                </Pressable>
              )}
              <Pressable accessibilityRole="button" onPress={() => setExpanded(true)} style={styles.dockChapterLabelWrap}>
                <Text numberOfLines={1} style={styles.dockChapterLabel}>
                  Ch {activeChapterIdx + 1}/{chapters.length}: {chapters[activeChapterIdx].label}
                </Text>
              </Pressable>
              {nextChapter && (
                <Pressable accessibilityRole="button" accessibilityLabel={`Next chapter: ${nextChapter.label}`} onPress={() => { void player.seekTo(nextChapter.startSec); player.play(); }} style={styles.dockChapterBtn}>
                  <Text style={styles.dockChapterBtnText}>Next Ch ›</Text>
                </Pressable>
              )}
            </View>
          )}
          <Text style={styles.dockTime}>{formatTime(displayDuration)}</Text>
        </View>

        {!isDesktop && (
          <View style={styles.secondaryControls}>
            <View style={styles.seekControls}>
              {[-15, 30].map((seconds) => (
                <Pressable
                  accessibilityRole="button"
                  key={seconds}
                  accessibilityLabel={`${seconds < 0 ? 'Rewind' : 'Forward'} ${Math.abs(seconds)} seconds`}
                  onPress={(e: any) => {
                    e?.stopPropagation?.();
                    seekBy(seconds);
                  }}
                  style={styles.seekControl}
                >
                  <Text style={styles.seekControlText}>
                    {seconds < 0 ? '↶' : '↷'} {Math.abs(seconds)}s
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Playback speed ${playbackRate}x. Press to change speed.`}
              onPress={cycleRate}
              style={styles.seekControl}
            >
              <Text style={styles.seekControlText}>{playbackRate}x</Text>
            </Pressable>
            {lightEntry && (
              <View style={{ alignItems: 'center', gap: 1 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ checked: lightModeOn }}
                  accessibilityLabel="Shivti Quick — skips dead air, tangents, and extra examples"
                  onPress={(e: any) => {
                    e?.stopPropagation?.();
                    setLightModeOn((v) => !v);
                  }}
                  style={[styles.seekControl, lightModeOn && { backgroundColor: '#159b95', borderColor: '#49b4af' }]}
                >
                  <Text style={[styles.seekControlText, lightModeOn && { color: '#fff' }]}>
                    {lightModeOn ? '⚡ Quick ON' : '⚡ Shivti Quick'}
                  </Text>
                </Pressable>
                <Text style={{ fontSize: 9, color: lightModeOn ? '#7ce3d0' : '#9bb2c5' }}>
                  Skips extra ({lightEntry.savedPct}% shorter)
                </Text>
              </View>
            )}
            {canContinue && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Continue where you left off at ${formatTime(savedPosition)}`}
                onPress={(e: any) => {
                  e?.stopPropagation?.();
                  resumeFromSavedPosition();
                }}
                style={styles.resumeButtonCompact}
              >
                <Text style={styles.resumeText}>Continue · {formatTime(savedPosition)}</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>

      {isDesktop && expanded && (
        <View pointerEvents="box-none" style={[styles.panelAnchor, { bottom: Math.max(118, dockHeight + 22) }]}>
          <ScrollView
            testID="now-playing-panel"
            style={[styles.panel, Platform.OS === 'web' && ({ pointerEvents: 'auto' } as any), { maxHeight: Math.max(240, height - dockHeight - 44) }]}
            contentContainerStyle={styles.panelContent}
            showsVerticalScrollIndicator
          >
            <View style={styles.panelHeader}>
              <View>
                <Text style={styles.panelEyebrow}>YOUR LISTENING SPACE</Text>
                <Text style={styles.panelTitle}>Now Playing</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close Now Playing" onPress={() => setExpanded(false)} style={styles.closeButton}>
                <Text style={styles.closeText}>×</Text>
              </Pressable>
            </View>

            <View style={styles.panelTopSummary}>
              <View style={styles.panelArtWrap}>
                {activeRecording.coverUrl && !artFailed ? (
                  <Image onError={() => setArtFailed(true)} source={{ uri: activeRecording.coverUrl }} style={styles.panelArt} />
                ) : (
                  <Image source={neutralCover} style={styles.panelLogo} />
                )}
              </View>
              <View style={styles.panelMetaCopy}>
                <Text style={styles.panelRecordingTitle} numberOfLines={2}>
                  {title}
                </Text>
                <RecordingRabbiLabel
                  recording={{ rabbiId: activeRecording.rabbiId, rabbiName: activeRecording.speaker }}
                  style={styles.panelSpeaker}
                  suffix={
                    useQuickTimeline
                      ? ` · ${formatTime(quickDuration)}`
                      : activeRecording.durationSeconds && activeRecording.durationSeconds > 0
                        ? ` · ${formatTime(activeRecording.durationSeconds)}`
                        : ''
                  }
                  onNavigate={() => setExpanded(false)}
                />
              </View>
            </View>

            <SeekBar currentTime={displayCurrentTime} duration={displayDuration} onSeek={handleSeek} style={styles.seekBar} />

            <View style={styles.timesRow}>
              <Text style={styles.timeText}>{formatTime(displayCurrentTime)}</Text>
              <Text style={styles.timeText}>{formatTime(displayDuration)}</Text>
            </View>

            {showSkipToShiur && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Skip to shiur at ${formatTime(shiurSkipSeconds)}`}
                onPress={() => {
                  player.seekTo(shiurSkipSeconds);
                  if (!status.playing) player.play();
                }}
                style={styles.skipButton}
              >
                <Text style={styles.skipButtonText}>{`Skip to Shiur · ${formatTime(shiurSkipSeconds)}`}</Text>
              </Pressable>
            )}

            <View style={styles.panelControls}>
              <Pressable accessibilityRole="button" accessibilityLabel="Previous recording" onPress={previous} style={styles.controlButton}>
                <PublicIcon name="previous" />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={status.playing ? 'Pause' : 'Play'}
                onPress={() => (status.playing ? player.pause() : player.play())}
                style={styles.primaryControl}
              >
                <PublicIcon name={status.playing ? 'pause' : 'play'} color="#fff" size={24} filled={!status.playing} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Next recording" onPress={next} style={styles.controlButton}>
                <PublicIcon name="next" />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
                onPress={toggleShuffle}
                style={[styles.controlButton, shuffle && styles.controlButtonActive]}
              >
                <Text style={styles.controlButtonText}>⇄</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={repeatMode === 'off' ? 'Enable repeat' : 'Disable repeat'}
                onPress={() => setRepeatMode(repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off')}
                style={[styles.controlButton, repeatMode !== 'off' && styles.controlButtonActive]}
              >
                <Text style={styles.controlButtonText}>↻</Text>
              </Pressable>
            </View>

            {canContinue && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Continue where you left off at ${formatTime(savedPosition)}`}
                onPress={resumeFromSavedPosition}
                style={styles.resumeButton}
              >
                <Text style={styles.resumeText}>Continue where you left off · {formatTime(savedPosition)}</Text>
              </Pressable>
            )}

            <View style={styles.panelSleep}>
              <Text style={styles.rateLabel}>Sleep</Text>
              <SleepTimerControls compact />
            </View>

            <View style={styles.panelActionGrid}>
              <Pressable accessibilityRole="button" onPress={() => toggleFavorite(activeRecording.id)} style={styles.actionChip}>
                <Text style={styles.actionChipText}>{favorite ? '★ Saved' : '☆ Save'}</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => triggerDownload(activeRecording.id)} style={styles.actionChip}>
                <Text style={styles.actionChipText}>↓ Download</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => addToQueue(activeRecording)} style={styles.actionChip}>
                <Text style={styles.actionChipText}>＋ Queue</Text>
              </Pressable>
              {transcriptAvailable && (
                <Pressable accessibilityRole="button" onPress={openTranscript} style={[styles.actionChip, styles.actionChipAccent]}>
                  <Text style={[styles.actionChipText, styles.actionChipAccentText]}>Transcript</Text>
                </Pressable>
              )}
            </View>

            <View style={styles.rateRow}>
              <Text style={styles.rateLabel}>Speed</Text>
              <View style={styles.speedOptions}>
                {[1, 1.25, 1.5, 2].map((rate) => (
                  <Pressable
                    accessibilityRole="button"
                    key={rate}
                    onPress={() => setPlaybackRate(rate)}
                    style={[styles.speedOption, playbackRate === rate && styles.speedOptionActive]}
                  >
                    <Text style={[styles.speedOptionText, playbackRate === rate && styles.speedOptionTextActive]}>{rate}x</Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {chapters.length > 0 && (
              <View style={styles.chaptersPanel}>
                <View style={styles.queueSectionHeader}>
                  <Text style={styles.queueSectionTitle}>Chapters ({chapters.length})</Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {prevChapter && (
                      <Pressable accessibilityRole="button" onPress={() => { void player.seekTo(prevChapter.startSec); player.play(); }} style={styles.chapterStepBtn}>
                        <Text style={styles.chapterStepText}>‹ Prev</Text>
                      </Pressable>
                    )}
                    {nextChapter && (
                      <Pressable accessibilityRole="button" onPress={() => { void player.seekTo(nextChapter.startSec); player.play(); }} style={styles.chapterStepBtn}>
                        <Text style={styles.chapterStepText}>Next ›</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
                {isGemaraShiur(activeRecording) && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginBottom: 8 }}>
                    {(['Kasha / Terutz', 'Rishonim', 'Lamdanut / Chakira', 'Halacha L\'Maaseh', 'Maaseh / Story', 'Gemara Pshat'] as const).map((role) => {
                      const hit = chapters.find((ch) => classifyLomdusRole(ch.label) === role);
                      if (!hit) return null;
                      return (
                        <Pressable
                          key={role}
                          accessibilityRole="button"
                          accessibilityLabel={`Jump to ${role} at ${formatChapterTime(hit.startSec)}`}
                          onPress={() => { void player.seekTo(hit.startSec); player.play(); }}
                          style={styles.chapterStepBtn}
                        >
                          <Text style={styles.chapterStepText}>{role} · {formatChapterTime(hit.startSec)}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
                <ScrollView style={{ maxHeight: 150 }} showsVerticalScrollIndicator={false}>
                  {chapters.map((ch, idx) => {
                    const isCurrent = idx === activeChapterIdx;
                    const lomdusRole = isGemaraShiur(activeRecording) ? classifyLomdusRole(ch.label) : null;
                    return (
                      <Pressable
                        key={`${ch.startSec}-${idx}`}
                        accessibilityRole="button"
                        onPress={() => { void player.seekTo(ch.startSec); player.play(); }}
                        style={[styles.chapterRow, isCurrent && styles.chapterRowActive]}
                      >
                        <Text style={[styles.chapterRowTime, isCurrent && styles.chapterRowTimeActive]}>{formatChapterTime(ch.startSec)}</Text>
                        <Text numberOfLines={1} style={[styles.chapterRowLabel, isCurrent && styles.chapterRowLabelActive]}>
                          {lomdusRole && lomdusRole !== 'Overview' ? `[${lomdusRole}] ${ch.label}` : ch.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            <View style={styles.queueSectionHeader}>
              <Text style={styles.queueSectionTitle}>Up Next</Text>
              {queue.length > 1 && (
                <Pressable accessibilityRole="button" onPress={clearQueue}>
                  <Text style={styles.clearQueueText}>Clear</Text>
                </Pressable>
              )}
            </View>

            {upNext.length ? (
              <ScrollView style={styles.queueList} showsVerticalScrollIndicator={false}>
                {upNext.map((recording) => (
                  <View key={recording.id} style={styles.queueItem}>
                    <Pressable accessibilityRole="button" onPress={() => play(recording, queue)} style={styles.queueInfo}>
                      <Text style={styles.queueTitle}>{normalizeRecordingTitle(recording.title)}</Text>
                      <RecordingRabbiLabel
                        recording={{ rabbiId: recording.rabbiId, rabbiName: recording.speaker }}
                        style={styles.queueSpeaker}
                        numberOfLines={1}
                      />
                    </Pressable>
                    <Pressable accessibilityRole="button" onPress={() => removeFromQueue(recording.id)} style={styles.queueRemove}>
                      <Text style={styles.queueRemoveText}>×</Text>
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            ) : (
              <Text style={styles.emptyText}>No queued recordings.</Text>
            )}
          </ScrollView>
        </View>
      )}
    </>
  );

  if (Platform.OS === 'web' && hydrated && typeof document !== 'undefined') {
    return createPortal(
      <div
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          zIndex: 1000,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        {dockTree}
      </div>,
      document.body
    );
  }
  return dockTree;
}

const styles = StyleSheet.create({
  dockEyebrow: { color: '#b8dcd4', fontSize: 9, fontWeight: '700', letterSpacing: 1.8, marginBottom: 3, textAlign: 'left' },
  panelEyebrow: { color: design.colors.accentInk, fontSize: 9, fontWeight: '700', letterSpacing: 1.7 },
  dockTimes: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 },
  dockTime: { color: design.colors.onNavy, fontSize: 10, fontVariant: ['tabular-nums'] },
  container: {
    backgroundColor: '#102b45',
    borderColor: '#3b5668',
    borderRadius: 24,
    borderWidth: 1,
    alignSelf: 'center',
    bottom: 14,
    alignItems: 'stretch',
    paddingHorizontal: 18,
    paddingTop: 12,
    position: 'absolute',
    maxWidth: 1180,
    width: '96%',
    zIndex: 1000,
    shadowColor: '#071c30',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.28,
    shadowRadius: 32,
  },
  containerDesktop: { paddingHorizontal: 22, paddingTop: 12 },
  topRow: { alignItems: 'center', flexDirection: 'row', gap: 12, minHeight: 46, width: '100%' },
  identity: { alignItems: 'center', flex: 1, flexDirection: 'row', minWidth: 0 },
  art: { alignItems: 'center', backgroundColor: design.colors.tint, borderRadius: 12, height: 46, justifyContent: 'center', overflow: 'hidden', width: 46 },
  mark: { height: 28, resizeMode: 'contain', width: 28 },
  copy: { alignItems: 'flex-start', flex: 1, minWidth: 0, marginLeft: 12 },
  title: { color: '#f5f8ff', fontSize: 13, fontWeight: '700', textAlign: 'left', width: '100%' },
  speaker: { color: design.colors.onNavy, fontSize: 11, marginTop: 2, textAlign: 'left' },
  desktopCenterControls: { alignItems: 'center', flexDirection: 'row', gap: 6, justifyContent: 'center' },
  rightControls: { alignItems: 'center', flexDirection: 'row', gap: 6 },
  play: { alignItems: 'center', backgroundColor: design.colors.accent, borderColor: '#49b4af', borderWidth: 1, borderRadius: 999, height: 44, justifyContent: 'center', width: 44 },
  playDesktop: { alignItems: 'center', backgroundColor: design.colors.accent, borderColor: '#49b4af', borderWidth: 1, borderRadius: 999, height: 40, justifyContent: 'center', width: 40 },
  expand: { backgroundColor: design.colors.navyRaised, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  expandText: { color: design.colors.onNavy, fontSize: 11, fontWeight: '700' },
  mobileExpandPill: { alignItems: 'center', backgroundColor: design.colors.navyRaised, borderRadius: 999, height: 36, justifyContent: 'center', width: 36 },
  mobileExpandText: { color: design.colors.onNavy, fontSize: 16, fontWeight: '800' },
  dockCloseButton: { alignItems: 'center', borderRadius: 999, height: 36, justifyContent: 'center', width: 36 },
  dockCloseText: { color: design.colors.onNavy, fontSize: 22, lineHeight: 24 },
  progress: { backgroundColor: '#345065', borderRadius: 999, height: 6, marginTop: 10, width: '100%' },
  secondaryControls: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center', paddingBottom: 2, paddingTop: 6, width: '100%' },
  seekControls: { alignItems: 'center', flexDirection: 'row', gap: 5, justifyContent: 'center' },
  seekControl: { alignItems: 'center', backgroundColor: design.colors.navyRaised, borderColor: design.colors.navyRaised, borderRadius: 999, borderWidth: 1, justifyContent: 'center', minHeight: 36, minWidth: 36, paddingHorizontal: 11, paddingVertical: 6 },
  seekControlActive: { backgroundColor: design.colors.accent, borderColor: '#49b4af' },
  seekControlText: { color: design.colors.onNavy, fontSize: 11, fontWeight: '800' },
  resumeButtonCompact: { backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 5 },
  resumeButton: { alignSelf: 'center', backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, marginTop: 8, paddingHorizontal: 11, paddingVertical: 6 },
  resumeText: { color: design.colors.accentInk, fontSize: 11, fontWeight: '800' },
  panelAnchor: { position: 'absolute', right: 24, bottom: 150, zIndex: 1010 },
  panel: { backgroundColor: '#fcfdfc', borderColor: '#cfddd9', borderRadius: 26, borderWidth: 1, width: 396, shadowColor: '#102b45', shadowOffset: { width: 0, height: 18 }, shadowOpacity: 0.2, shadowRadius: 40 },
  panelContent: { padding: 18 },
  panelHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 },
  panelTitle: { color: design.colors.ink, fontFamily: design.editorialFont, fontSize: 22, fontWeight: '400', marginTop: 2 },
  closeButton: { alignItems: 'center', justifyContent: 'center', backgroundColor: design.colors.tint, borderRadius: 999, width: 38, height: 38 },
  closeText: { color: design.colors.accentInk, fontSize: 22 },
  panelTopSummary: { alignItems: 'center', flexDirection: 'row', gap: 14, marginBottom: 14 },
  panelArtWrap: { alignItems: 'center', justifyContent: 'center', backgroundColor: design.colors.tint, borderColor: '#dce9e3', borderWidth: 1, borderRadius: 16, width: 76, height: 76, overflow: 'hidden', flexShrink: 0 },
  panelArt: { height: '100%', width: '100%' },
  panelLogo: { height: 52, resizeMode: 'contain', width: 52 },
  panelMetaCopy: { flex: 1, minWidth: 0 },
  panelRecordingTitle: { color: design.colors.ink, fontSize: 17, fontWeight: '700', lineHeight: 22, letterSpacing: -0.3, textAlign: 'left' },
  panelSpeaker: { color: design.colors.muted, fontSize: 12.5, lineHeight: 18, marginTop: 4, textAlign: 'left' },
  seekBar: { backgroundColor: design.colors.border, borderRadius: 999, height: 7, marginTop: 4, overflow: 'hidden' },
  timesRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  timeText: { color: design.colors.muted, fontSize: 11.5 },
  skipButton: { alignSelf: 'center', backgroundColor: design.colors.tint, borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, marginTop: 10, paddingHorizontal: 14, paddingVertical: 7 },
  skipButtonText: { color: design.colors.accentInk, fontSize: 12, fontWeight: '800', letterSpacing: 0.2 },
  panelControls: { alignItems: 'center', flexDirection: 'row', justifyContent: 'center', marginTop: 12, gap: 10 },
  controlButton: { alignItems: 'center', backgroundColor: design.colors.tint, borderRadius: 999, height: 40, justifyContent: 'center', width: 40 },
  controlButtonText: { color: design.colors.accentInk, fontSize: 17, fontWeight: '700' },
  controlButtonActive: { backgroundColor: design.colors.mint, borderColor: design.colors.accent, borderWidth: 1 },
  primaryControl: { alignItems: 'center', backgroundColor: design.colors.accent, borderRadius: 999, height: 54, justifyContent: 'center', width: 54 },
  panelActionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 14 },
  actionChip: { alignItems: 'center', flex: 1, minWidth: 74, backgroundColor: design.colors.tint, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 9 },
  actionChipAccent: { backgroundColor: '#086864' },
  actionChipText: { color: design.colors.accentInk, fontSize: 11.5, fontWeight: '700' },
  actionChipAccentText: { color: '#ffffff' },
  rateRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', gap: 10, marginTop: 12, width: '100%' },
  panelSleep: { alignItems: 'center', flexDirection: 'row', gap: 8, justifyContent: 'center', marginTop: 10 },
  rateLabel: { color: design.colors.ink, fontSize: 12, fontWeight: '700' },
  speedOptions: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  speedOption: { borderColor: design.colors.border, borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 5 },
  speedOptionActive: { backgroundColor: design.colors.accent, borderColor: design.colors.accent },
  speedOptionText: { color: design.colors.accentInk, fontSize: 11, fontWeight: '700' },
  speedOptionTextActive: { color: design.colors.surface },
  queueSectionHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', borderTopColor: design.colors.border, borderTopWidth: 1, paddingTop: 12, marginTop: 14 },
  queueSectionTitle: { color: design.colors.ink, fontSize: 14, fontWeight: '800' },
  clearQueueText: { color: design.colors.accent, fontSize: 12, fontWeight: '700' },
  queueList: { maxHeight: 140, marginTop: 6 },
  queueItem: { alignItems: 'center', borderBottomColor: design.colors.tint, borderBottomWidth: 1, flexDirection: 'row', paddingVertical: 7 },
  queueInfo: { flex: 1 },
  queueTitle: { color: design.colors.ink, fontSize: 12.5, fontWeight: '700' },
  queueSpeaker: { color: design.colors.muted, fontSize: 11, marginTop: 2 },
  queueRemove: { alignItems: 'center', justifyContent: 'center', width: 36, height: 36 },
  queueRemoveText: { color: design.colors.accent, fontSize: 18, fontWeight: '700' },
  emptyText: { color: design.colors.muted, fontSize: 12, marginTop: 8 },
  dockChapterRow: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginHorizontal: 8, minWidth: 0 },
  dockChapterLabelWrap: { flexShrink: 1, minWidth: 0 },
  dockChapterLabel: { color: '#b8dcd4', fontSize: 11, fontWeight: '600' },
  dockChapterBtn: { backgroundColor: '#1f4463', borderColor: '#3a6282', borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  dockChapterBtnText: { color: '#e6f5f2', fontSize: 10.5, fontWeight: '700' },
  chaptersPanel: { marginTop: 10, paddingTop: 8, borderTopColor: '#e2ece8', borderTopWidth: 1 },
  chapterStepBtn: { backgroundColor: design.colors.tint, borderColor: design.colors.border, borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  chapterStepText: { color: design.colors.accentInk, fontSize: 11, fontWeight: '700' },
  chapterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 8 },
  chapterRowActive: { backgroundColor: design.colors.tint },
  chapterRowTime: { color: design.colors.muted, fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'], minWidth: 38 },
  chapterRowTimeActive: { color: design.colors.accentInk },
  chapterRowLabel: { color: design.colors.ink, fontSize: 12.5, flex: 1 },
  chapterRowLabelActive: { color: design.colors.accentInk, fontWeight: '700' },
});
