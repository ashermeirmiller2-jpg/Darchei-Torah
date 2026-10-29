import { Image } from 'expo-image';
import { usePathname } from 'expo-router';
import { Pressable, StyleSheet, Text, View, Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEffect, useState } from 'react';

import { normalizeRecordingTitle } from '@/lib/recording-title';
import { PLAYBACK_RATES, useListener } from '@/components/listener-provider';
import { RangeSlider } from '@/components/slider';
import { SeekBar } from '@/components/seek-bar';
import { SleepTimerControls } from '@/components/sleep-timer-controls';

const neutralCover = require('@/assets/shiur-covers/fallback.png');

function formatTime(value: number) {
  if (!Number.isFinite(value) || value <= 0) return '0:00';
  return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
}

function SpeedOptions({ selected, onSelect }: { selected: number; onSelect: (rate: number) => void }) {
  return <View style={styles.speedOptions}>{PLAYBACK_RATES.map((rate) => (
    <Pressable key={rate} onPress={() => onSelect(rate)} style={[styles.speedOption, selected === rate && styles.speedOptionActive]}>
      <Text style={[styles.speedOptionText, selected === rate && styles.speedOptionTextActive]}>{rate.toFixed(1)}x</Text>
    </Pressable>
  ))}</View>;
}

export function MiniPlayer() {
  const { activeRecording, status, positions, player, previous, next, seekBy, playbackRate, setPlaybackRate, openFullPlayer, resumeFromSavedPosition } = useListener();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);
  const [volume, setVolume] = useState(1);
  const [volumeSupported, setVolumeSupported] = useState(true);

  useEffect(() => {
    setVolume(Number.isFinite(player.volume) ? player.volume : 1);
  }, [player]);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const userAgent = navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && navigator.maxTouchPoints > 1);
    setVolumeSupported(!isIOS);
  }, []);

  if (!activeRecording || pathname === '/player') return null;
  const compact = width < 960;
  const savedPosition = Number(positions[activeRecording.id]);
  const canContinue = Number.isFinite(savedPosition) && savedPosition > status.currentTime + 5 && savedPosition > 5 && (status.duration <= 0 || savedPosition < status.duration - 5);
  const title = normalizeRecordingTitle(activeRecording.title);
  const changeVolume = (value: number) => {
    if (!volumeSupported) return;
    player.volume = value;
    setVolume(value);
  };
  const togglePlay = () => (status.playing ? player.pause() : player.play());

  return (
    <View style={[styles.container, { paddingBottom: Math.max(8, insets.bottom) }]}>
      <View style={[styles.barRow, compact && styles.barRowCompact]}>
        <Pressable accessibilityLabel="Open full-screen player" onPress={openFullPlayer} style={styles.identity}>
          <View style={styles.art}>
            {activeRecording.coverUrl ? <Image source={{ uri: activeRecording.coverUrl }} style={StyleSheet.absoluteFill} /> : <Image source={neutralCover} style={styles.mark} />}
          </View>
          <View style={styles.copy}>
            <Text adjustsFontSizeToFit minimumFontScale={0.72} numberOfLines={1} style={styles.title}>{title}</Text>
            <Text style={styles.speaker} numberOfLines={1}>{activeRecording.speaker}</Text>
          </View>
        </Pressable>
        <View style={[styles.transportGroup, compact && styles.transportGroupCompact]}>
          <View style={styles.transport}>
            <Pressable accessibilityLabel="Previous recording" onPress={previous} style={styles.transportButton}><Text style={styles.transportText}>⏮</Text></Pressable>
            <Pressable accessibilityLabel="Rewind 15 seconds" onPress={() => seekBy(-15)} style={styles.transportButton}><Text style={styles.transportText}>↶15</Text></Pressable>
            <Pressable accessibilityLabel={status.playing ? 'Pause' : 'Play'} onPress={togglePlay} style={styles.play}>
              <Text style={styles.playText}>{status.playing ? 'Ⅱ' : '▶'}</Text>
            </Pressable>
            <Pressable accessibilityLabel="Forward 15 seconds" onPress={() => seekBy(15)} style={styles.transportButton}><Text style={styles.transportText}>↷15</Text></Pressable>
            <Pressable accessibilityLabel="Next recording" onPress={next} style={styles.transportButton}><Text style={styles.transportText}>⏭</Text></Pressable>
          </View>
          {!compact && <View style={styles.progressRow}>
            <Text style={styles.timeText}>{formatTime(status.currentTime)}</Text>
            <SeekBar currentTime={status.currentTime} duration={status.duration} onSeek={(seconds) => void player.seekTo(seconds)} style={styles.progress} />
            <Text style={styles.timeText}>{formatTime(status.duration)}</Text>
          </View>}
        </View>
        {!compact && volumeSupported && <View style={styles.volumeControl}>
          <Text style={styles.utilityLabel}>Volume</Text>
          <RangeSlider accessibilityLabel="Volume" value={volume} min={0} max={1} step={0.05} onChange={changeVolume} formatter={(value) => `${Math.round(value * 100)}%`} showValue trackStyle={styles.volumeTrack} fillStyle={styles.volumeFill} thumbStyle={styles.volumeThumb} valueStyle={styles.volumeValue} />
        </View>}
        <Pressable accessibilityLabel="Playback speed" onPress={() => setSpeedMenuOpen((open) => !open)} style={styles.speedButton}>
          <Text style={styles.speedButtonText}>{playbackRate.toFixed(1)}x⌄</Text>
        </Pressable>
        <Pressable accessibilityLabel="Expand full-screen player" onPress={openFullPlayer} style={styles.expandButton}>
          <Text style={styles.expandText}>⤢</Text>
        </Pressable>
      </View>
      {compact && <View style={[styles.progressRow, styles.progressRowCompact]}>
        <Text style={styles.timeText}>{formatTime(status.currentTime)}</Text>
        <SeekBar currentTime={status.currentTime} duration={status.duration} onSeek={(seconds) => void player.seekTo(seconds)} style={styles.progress} />
        <Text style={styles.timeText}>{formatTime(status.duration)}</Text>
        {volumeSupported && <View style={styles.mobileVolume}>
          <RangeSlider accessibilityLabel="Volume" value={volume} min={0} max={1} step={0.05} onChange={changeVolume} formatter={(value) => `${Math.round(value * 100)}%`} showValue trackStyle={styles.volumeTrack} fillStyle={styles.volumeFill} thumbStyle={styles.volumeThumb} valueStyle={styles.volumeValue} />
        </View>}
      </View>}
      <View style={[styles.utilityRow, compact && styles.utilityRowCompact]}>
        <SleepTimerControls compact />
        {canContinue && <Pressable accessibilityLabel={`Continue where you left off at ${formatTime(savedPosition)}`} onPress={resumeFromSavedPosition} style={styles.resumeButton}><Text style={styles.resumeText}>Continue · {formatTime(savedPosition)}</Text></Pressable>}
      </View>
      {speedMenuOpen && <View style={styles.speedMenu}>
        <SpeedOptions selected={playbackRate} onSelect={(rate) => { setPlaybackRate(rate); setSpeedMenuOpen(false); }} />
      </View>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: '#ffffff', borderTopColor: '#d9e3ee', borderTopWidth: 1, bottom: 0, left: 0, paddingHorizontal: 18, paddingTop: 7, position: 'absolute', right: 0, width: '100%', zIndex: 12, shadowColor: '#63758a', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.1, shadowRadius: 9 },
  barRow: { alignItems: 'center', flexDirection: 'row', gap: 14, minHeight: 48, width: '100%' },
  barRowCompact: { gap: 7 },
  identity: { alignItems: 'center', flex: 1, flexDirection: 'row', maxWidth: 280, minWidth: 100 },
  art: { alignItems: 'center', backgroundColor: '#edf5ff', borderRadius: 7, height: 42, justifyContent: 'center', overflow: 'hidden', width: 42 },
  mark: { height: 30, resizeMode: 'contain', width: 30 },
  copy: { flex: 1, marginLeft: 9, minWidth: 0 },
  title: { color: '#142950', fontSize: 12, fontWeight: '700' },
  speaker: { color: '#65768b', fontSize: 10, marginTop: 2 },
  transportGroup: { alignItems: 'center', flex: 1, gap: 2, minWidth: 210 },
  transportGroupCompact: { flexDirection: 'row', minWidth: 0 },
  transport: { alignItems: 'center', flexDirection: 'row', gap: 5, justifyContent: 'center' },
  transportButton: { alignItems: 'center', borderRadius: 20, height: 34, justifyContent: 'center', minWidth: 30, paddingHorizontal: 2 },
  transportText: { color: '#425673', fontSize: 11, fontWeight: '700' },
  play: { alignItems: 'center', backgroundColor: '#1d4ea8', borderRadius: 999, height: 36, justifyContent: 'center', width: 36 },
  playText: { color: '#ffffff', fontSize: 14, fontWeight: '800' },
  progressRow: { alignItems: 'center', flexDirection: 'row', gap: 8, minHeight: 16, width: '100%' },
  progressRowCompact: { flexWrap: 'wrap', marginTop: 3 },
  progress: { backgroundColor: '#dfeaf7', borderRadius: 999, flex: 1, height: 5, overflow: 'hidden' },
  timeText: { color: '#7d8ca3', fontSize: 9, minWidth: 28 },
  volumeControl: { alignItems: 'center', flexDirection: 'row', gap: 6, width: 132 },
  mobileVolume: { marginLeft: 6, width: 100 },
  utilityLabel: { color: '#7d8ca3', fontSize: 9 },
  volumeTrack: { backgroundColor: '#dfeaf7', borderRadius: 999, height: 5, marginTop: 2 },
  volumeFill: { backgroundColor: '#2d6cdf', borderRadius: 999, height: 5, top: 0 },
  volumeThumb: { backgroundColor: '#ffffff', borderColor: '#2d6cdf', borderRadius: 8, borderWidth: 2, height: 14, marginLeft: -7, top: -4, width: 14 },
  volumeValue: { color: '#65768b', fontSize: 9, fontWeight: '700' },
  speedButton: { alignItems: 'center', backgroundColor: '#f0f5fb', borderRadius: 5, justifyContent: 'center', minHeight: 30, paddingHorizontal: 8 },
  speedButtonText: { color: '#314b70', fontSize: 10, fontWeight: '700' },
  expandButton: { alignItems: 'center', height: 34, justifyContent: 'center', width: 34 },
  expandText: { color: '#425673', fontSize: 20 },
  utilityRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center', paddingBottom: 4, paddingTop: 4 },
  utilityRowCompact: { gap: 6 },
  resumeButton: { alignSelf: 'center', backgroundColor: '#edf8f5', borderRadius: 6, paddingHorizontal: 9, paddingVertical: 5 },
  resumeText: { color: '#14756c', fontSize: 10, fontWeight: '700' },
  speedMenu: { backgroundColor: '#ffffff', borderColor: '#d9e3ee', borderRadius: 8, borderWidth: 1, bottom: 105, maxWidth: 310, padding: 8, position: 'absolute', right: 54, width: '90%', zIndex: 30, shadowColor: '#243a5a', shadowOpacity: 0.14, shadowRadius: 12 },
  speedOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  speedOption: { alignItems: 'center', borderRadius: 5, minWidth: 43, paddingHorizontal: 5, paddingVertical: 6 },
  speedOptionActive: { backgroundColor: '#1d4ea8' },
  speedOptionText: { color: '#425673', fontSize: 10 },
  speedOptionTextActive: { color: '#ffffff', fontWeight: '700' },
});
