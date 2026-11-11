import * as SplashScreen from 'expo-splash-screen';
import { Image } from 'expo-image';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { apiUrl } from '@/lib/api';
import { fetchPublicJson } from '@/lib/public-api-cache';

const STORAGE_KEY = 'shivti-rabbi-gallery-v3';
const OPENING_DURATION_MS = 7000;
const EXIT_FADE_MS = 200;
const logo = require('@/assets/images/shivti-logo.png');
type RabbiCover = { id: string; name: string; photoUrl?: string | null };

function RabbiArtwork({ rabbi }: { rabbi: RabbiCover }) {
  const [failed, setFailed] = useState(false);
  return failed || !rabbi.photoUrl ? <View style={styles.artFallback}><Image source={logo} contentFit="contain" style={{ width: '75%', height: '75%' }} /></View> : <Image accessibilityLabel={rabbi.name} source={{ uri: apiUrl(rabbi.photoUrl) }} cachePolicy="memory-disk" contentFit="cover" onError={() => setFailed(true)} style={StyleSheet.absoluteFillObject} />;
}

export function AnimatedSplashOverlay() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [covers, setCovers] = useState<RabbiCover[]>([]);
  useEffect(() => {
    let active = true;
    fetchPublicJson<{ rabbis?: RabbiCover[] }>('/api/home?summary=1')
      .then((data) => {
        if (active && data.rabbis) setCovers(data.rabbis);
      }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  const [visible, setVisible] = useState(false);
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  const timeline = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const closing = useRef(false);
  const finish = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    try { window.sessionStorage.setItem(STORAGE_KEY, '1'); } catch { /* Storage is optional. */ }
    Animated.timing(fade, { toValue: 0, duration: EXIT_FADE_MS, useNativeDriver: true }).start(({ finished }) => {
      if (finished) setVisible(false);
    });
  }, [fade]);

  useEffect(() => {
    let seen = false;
    try { seen = window.sessionStorage.getItem(STORAGE_KEY) === '1'; } catch { /* Native/private browsing. */ }
    setVisible(!seen);
    void SplashScreen.hideAsync().catch(() => undefined);
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => setReduceMotion(true));
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!visible || reduceMotion === null) return;
    const deadline = setTimeout(finish, OPENING_DURATION_MS - EXIT_FADE_MS);
    if (reduceMotion) { timeline.setValue(1); return () => clearTimeout(deadline); }
    timeline.setValue(0);
    const assembly = Animated.timing(timeline, { toValue: 1, duration: 3100, easing: Easing.linear, useNativeDriver: true });
    assembly.start();
    return () => { clearTimeout(deadline); assembly.stop(); };
  }, [finish, reduceMotion, timeline, visible]);

  if (!visible) return null;
  const interpolate = (inputRange: number[], outputRange: number[]) => timeline.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  const compact = width < 600;
  const short = height < 620;
  const gap = compact ? 6 : 10;
  const columns = Math.max(1, Math.min(covers.length, compact ? 4 : width < 900 ? 6 : 7));
  const rows = Math.max(1, Math.ceil(covers.length / columns));
  const cardWidth = Math.min(124, (Math.min(width, 1000) - 40 - (columns - 1) * gap) / columns);
  const cardHeight = Math.min(cardWidth * 1.25, (height * 0.46 - (rows - 1) * gap) / rows);
  return (
    <Animated.View testID="shivti-rabbi-gallery" accessibilityViewIsModal style={[styles.overlay, { opacity: fade }]}>
      <View pointerEvents="none" style={styles.composition}>
        <Text style={styles.eyebrow}>VOICES THAT INSPIRE.</Text>
        {covers.length > 0 && (
          <View style={[styles.gallery, { gap, marginVertical: short ? 12 : 20 }]}>
            {covers.map((rabbi, index) => {
              const start = 0.04 + (index / covers.length) * 0.20;
              return (
                <Animated.View key={rabbi.id} style={[styles.card, {
                  width: cardWidth,
                  height: cardHeight,
                  opacity: reduceMotion ? 1 : interpolate([start, start + 0.16], [0, 1]),
                  transform: [{ translateY: reduceMotion ? 0 : interpolate([start, start + 0.18], [8, 0]) }],
                }]}>
                  <RabbiArtwork rabbi={rabbi} />
                  <View style={styles.nameplate}><Text numberOfLines={2} style={styles.rabbiName}>{rabbi.name}</Text></View>
                </Animated.View>
              );
            })}
          </View>
        )}
        <Animated.View style={[styles.welcome, { opacity: reduceMotion ? 1 : interpolate([0.20, 0.4], [0, 1]) }]}>
          <Image accessibilityLabel="Shivti" source={logo} contentFit="contain" style={[styles.logo, { height: short ? 60 : 84 }]} />
          <Text style={styles.title}>Your seat at the shiur.</Text>
          <Text style={styles.subtitle}>Familiar voices. Fresh inspiration.</Text>
          <View style={styles.signature}><View style={styles.rule} /><Text style={styles.signatureText}>SHIVTI TORAH</Text><View style={styles.rule} /></View>
        </Animated.View>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Skip Shivti opening" onPress={finish} style={[styles.skip, { top: Math.max(insets.top + 12, 22) }]}><Text style={styles.skipText}>Start listening  ›</Text></Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: '#f1f5f1', zIndex: 1000, elevation: 100, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  composition: { alignItems: 'center', paddingHorizontal: 20, width: '100%', maxWidth: 1000 },
  eyebrow: { color: '#537772', fontSize: 10, letterSpacing: 3, fontWeight: '700', textAlign: 'center' },
  gallery: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  card: { borderRadius: 12, borderWidth: 2, borderColor: '#ffffff', backgroundColor: '#dfe9e5', overflow: 'hidden', shadowColor: '#183c3c', shadowOffset: { width: 0, height: 10 }, shadowRadius: 20, shadowOpacity: 0.18 },
  artFallback: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: '#e5eee8' },
  nameplate: { position: 'absolute', bottom: 0, left: 0, right: 0, minHeight: 28, paddingHorizontal: 3, paddingVertical: 3, backgroundColor: '#102b45ed', justifyContent: 'center' },
  rabbiName: { color: '#ffffff', fontSize: 10, lineHeight: 12, fontWeight: '600', textAlign: 'center' },
  welcome: { alignItems: 'center', width: '100%' },
  logo: { width: 184, marginBottom: 14 },
  title: { color: '#172c44', fontFamily: 'serif', fontSize: 30, lineHeight: 39, textAlign: 'center' },
  subtitle: { color: '#637286', fontSize: 13, lineHeight: 22, marginTop: 8, textAlign: 'center' },
  signature: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 24 },
  signatureText: { fontSize: 9, fontWeight: '700', letterSpacing: 2, color: '#64837d' },
  rule: { width: 32, height: 1, backgroundColor: '#b99b63' },
  skip: { position: 'absolute', right: 22, minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: '#cdded7', backgroundColor: '#ffffff' },
  skipText: { color: '#086368', fontSize: 12, fontWeight: '700' },
});
