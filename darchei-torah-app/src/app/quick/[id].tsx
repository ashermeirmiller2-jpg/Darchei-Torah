// Shivti Quick player — ISOLATED side project (branch shivti-quick).
// Plays the ORIGINAL audio but auto-skips cut ranges. No existing player touched.
import { useEffect, useRef, useState } from 'react';
import { Link, useLocalSearchParams } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { QUICK_SHIURIM } from '@/lib/shivti-quick-data';

function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Direct to Cloudflare Worker audio cache (free, unmetered bandwidth; never Vercel).
function audioUrl(id: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host.endsWith('.vercel.app') || host === 'shivtitorah.com' || host === 'www.shivtitorah.com') {
      return `https://shivti-audio.ashermiller.workers.dev/stream?id=${encodeURIComponent(id)}`;
    }
  }
  return `https://darchei-torah.onrender.com/api/recordings/${encodeURIComponent(id)}`;
}

export default function ShivtiQuickPlayerPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const shiur = QUICK_SHIURIM.find((s) => s.id === id);
  const audioRef = useRef<any>(null);
  const [playing, setPlaying] = useState(false);
  const [quickPos, setQuickPos] = useState(0);
  const [section, setSection] = useState(0);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  if (!shiur) {
    return (
      <View style={styles.inner}>
        <Text style={styles.title}>Not in the Shivti Quick pilot.</Text>
        <Link href="/quick" style={styles.link}>
          ← All Quick shiurim
        </Link>
      </View>
    );
  }

  const ranges = shiur.keepRanges;

  const ensureAudio = () => {
    if (audioRef.current) return audioRef.current;
    const audio = new (globalThis as any).Audio(audioUrl(shiur.id));
    audio.preload = 'auto';
    audio.addEventListener('timeupdate', () => {
      const t = audio.currentTime;
      // Find current keep-range; if inside a cut, jump to next keep start.
      let acc = 0;
      for (let i = 0; i < ranges.length; i++) {
        const [s, e] = ranges[i];
        if (t < s) {
          audio.currentTime = s;
          setSection(i);
          setQuickPos(acc);
          return;
        }
        if (t <= e) {
          setSection(i);
          setQuickPos(acc + (t - s));
          return;
        }
        acc += e - s;
      }
      audio.pause();
      setPlaying(false);
      setQuickPos(shiur.quickSeconds);
    });
    audio.addEventListener('ended', () => setPlaying(false));
    audioRef.current = audio;
    return audio;
  };

  const toggle = () => {
    if (Platform.OS !== 'web') return;
    const audio = ensureAudio();
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      if (audio.currentTime < ranges[0][0] || audio.currentTime >= ranges[ranges.length - 1][1]) {
        audio.currentTime = ranges[0][0];
      }
      void audio.play();
      setPlaying(true);
    }
  };

  const jumpToSection = (i: number) => {
    if (Platform.OS !== 'web') return;
    const audio = ensureAudio();
    audio.currentTime = ranges[i][0];
    void audio.play();
    setPlaying(true);
  };

  const saved = Math.round((1 - shiur.quickSeconds / shiur.originalSeconds) * 100);

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.inner}>
      <Link href="/quick" style={styles.link}>
        ← Shivti Quick
      </Link>
      <Text style={styles.title}>{shiur.title}</Text>
      <Text style={styles.rabbi}>
        {shiur.rabbi} · {fmt(shiur.originalSeconds)} → {fmt(shiur.quickSeconds)} ({saved}% shorter)
      </Text>
      <Text style={styles.cut}>Cut out: {shiur.cutSummary}</Text>

      <Pressable style={styles.playBtn} onPress={toggle} accessibilityLabel={playing ? 'Pause' : 'Play Quick version'}>
        <Text style={styles.playText}>{playing ? '⏸ Pause' : '▶ Play Quick version'}</Text>
      </Pressable>
      <Text style={styles.pos}>
        {fmt(quickPos)} / {fmt(shiur.quickSeconds)} · section {section + 1} of {ranges.length}
      </Text>
      <View style={styles.barTrack}>
        <View
          style={[styles.barFill, { width: `${Math.min(100, (quickPos / shiur.quickSeconds) * 100)}%` }]}
        />
      </View>

      <Text style={styles.h2}>Kept sections</Text>
      {ranges.map(([s, e], i) => (
        <Pressable key={i} style={[styles.section, i === section && styles.sectionActive]} onPress={() => jumpToSection(i)}>
          <Text style={styles.sectionText}>
            {i + 1}. {fmt(s)} – {fmt(e)} in the original ({fmt(e - s)})
          </Text>
        </Pressable>
      ))}

      <Link href={`/recordings/${shiur.id}`} style={[styles.link, { marginTop: 16 }]}>
        Hear the full original →
      </Link>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#f8fafc' },
  inner: { padding: 20, maxWidth: 760, width: '100%', alignSelf: 'center', gap: 10 },
  link: { fontSize: 15, fontWeight: '700', color: '#1d4ed8' },
  title: { fontSize: 24, fontWeight: '800', color: '#0f172a' },
  rabbi: { fontSize: 15, color: '#475569' },
  cut: { fontSize: 14, lineHeight: 20, color: '#64748b' },
  playBtn: {
    backgroundColor: '#0f172a',
    borderRadius: 999,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 8,
  },
  playText: { color: '#ffffff', fontSize: 17, fontWeight: '800' },
  pos: { fontSize: 14, color: '#475569', textAlign: 'center' },
  barTrack: { height: 8, borderRadius: 999, backgroundColor: '#e2e8f0', overflow: 'hidden' },
  barFill: { height: 8, backgroundColor: '#16a34a' },
  h2: { fontSize: 17, fontWeight: '800', color: '#0f172a', marginTop: 12 },
  section: {
    backgroundColor: '#ffffff',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  sectionActive: { borderColor: '#16a34a', backgroundColor: '#f0fdf4' },
  sectionText: { fontSize: 14, color: '#0f172a' },
});
