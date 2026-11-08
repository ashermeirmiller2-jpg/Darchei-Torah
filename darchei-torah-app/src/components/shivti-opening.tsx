import * as SplashScreen from 'expo-splash-screen';
import { Image } from 'expo-image';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// A new version lets returning visitors see the replacement once per session.
const STORAGE_KEY = 'shivti-coaster-opening-v1';
const RINGS = 10;

export function AnimatedSplashOverlay() {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  const timeline = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const rings = useRef(Array.from({ length: RINGS }, () => new Animated.Value(0))).current;
  const closing = useRef(false);
  const finish = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    try { window.sessionStorage.setItem(STORAGE_KEY, '1'); } catch { /* Storage is optional. */ }
    Animated.timing(fade, { toValue: 0, duration: 220, useNativeDriver: true }).start(({ finished }) => {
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
    // A fixed deadline ensures an interrupted animation cannot block the site.
    const deadline = setTimeout(finish, reduceMotion ? 850 : 3400);
    if (reduceMotion) { timeline.setValue(1); return () => clearTimeout(deadline); }
    timeline.setValue(0);
    const flight = Animated.timing(timeline, { toValue: 1, duration: 2900, easing: Easing.linear, useNativeDriver: true });
    const loops = rings.map((ring, index) => {
      ring.setValue(0);
      return Animated.sequence([
        Animated.delay(index * 72),
        Animated.loop(Animated.sequence([
          Animated.timing(ring, { toValue: 1, duration: 720, easing: Easing.in(Easing.quad), useNativeDriver: true }),
          Animated.timing(ring, { toValue: 0, duration: 0, useNativeDriver: true }),
        ])),
      ]);
    });
    loops.forEach((loop) => loop.start());
    flight.start(({ finished }) => { if (finished) finish(); });
    return () => { clearTimeout(deadline); flight.stop(); loops.forEach((loop) => loop.stop()); };
  }, [finish, reduceMotion, rings, timeline, visible]);

  if (!visible) return null;
  const interpolate = (inputRange: number[], outputRange: number[]) => timeline.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  const size = Math.max(width, height) * 1.7;
  const reveal = interpolate([0, 0.63, 0.77, 1], [0, 0, 1, 1]);
  return (
    <Animated.View testID="shivti-coaster-opening" accessibilityViewIsModal style={[styles.overlay, { opacity: fade }]}>
      {!reduceMotion && <Animated.View pointerEvents="none" style={[styles.world, {
        opacity: interpolate([0, 0.08, 0.62, 0.78], [0, 1, 1, 0]),
        transform: [
          { perspective: 850 },
          { translateX: interpolate([0, 0.2, 0.38, 0.55, 0.72], [0, -width * 0.22, width * 0.24, -width * 0.12, 0]) },
          { translateY: interpolate([0, 0.22, 0.4, 0.58, 0.72], [height * 0.14, -height * 0.18, height * 0.2, -height * 0.08, 0]) },
          { rotate: timeline.interpolate({ inputRange: [0, 0.2, 0.39, 0.57, 0.72], outputRange: ['0deg', '-24deg', '30deg', '-16deg', '0deg'], extrapolate: 'clamp' }) },
        ],
      }]}>
        {rings.map((ring, index) => <Animated.View key={index} style={[styles.portal, {
          width: size, height: size * 0.66, borderRadius: size * 0.16,
          borderColor: index % 3 === 0 ? '#d3b77f' : '#43c4c4',
          opacity: ring.interpolate({ inputRange: [0, 0.12, 0.65, 1], outputRange: [0, 0.65, 0.85, 0] }),
          transform: [
            { scale: ring.interpolate({ inputRange: [0, 1], outputRange: [0.015, 2.4] }) },
            { rotate: `${index % 2 === 0 ? 7 : -7}deg` },
          ],
        }]}>
          <View style={styles.railLeft} /><View style={styles.railRight} />
        </Animated.View>)}
      </Animated.View>}
      <Animated.View pointerEvents="none" style={[styles.destination, { opacity: reveal, transform: [{ scale: interpolate([0.63, 0.78, 0.88, 1], [0.66, 1.06, 1, 1]) }] }]}>
        <View style={styles.halo} />
        <Image accessibilityLabel="Shivti" contentFit="contain" source={require('@/assets/images/shivti-logo.png')} style={[styles.logo, { width: Math.min(width * 0.6, 300) }]} />
        <View style={styles.rule} />
        <Text style={styles.verse}>שִׁבְתִּי בְּבֵית ה׳ כָּל יְמֵי חַיַּי</Text>
        <Text style={styles.tagline}>A HOME FOR TORAH</Text>
      </Animated.View>
      <View pointerEvents="none" style={[styles.letterbox, { top: 0, height: Math.min(height * 0.075, 64) }]} />
      <View pointerEvents="none" style={[styles.letterbox, { bottom: 0, height: Math.min(height * 0.075, 64) }]} />
      <Pressable accessibilityRole="button" accessibilityLabel="Skip Shivti opening" onPress={finish} style={[styles.skip, { top: Math.max(insets.top + 12, 22) }]}><Text style={styles.skipText}>SKIP INTRO  ›</Text></Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: '#030d18', zIndex: 1000, elevation: 100, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  world: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  portal: { position: 'absolute', borderWidth: 2, backgroundColor: 'transparent', shadowColor: '#43c4c4', shadowOpacity: 0.55, shadowRadius: 14 },
  railLeft: { position: 'absolute', bottom: 0, left: '25%', width: 2, height: '25%', backgroundColor: '#c8b68c' },
  railRight: { position: 'absolute', bottom: 0, right: '25%', width: 2, height: '25%', backgroundColor: '#c8b68c' },
  destination: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, width: '100%' },
  halo: { position: 'absolute', width: 260, height: 260, borderRadius: 130, backgroundColor: '#0d555f', opacity: 0.2, shadowColor: '#168e94', shadowRadius: 80, shadowOpacity: 0.5 },
  logo: { height: 130 },
  rule: { backgroundColor: '#c4a46c', width: 44, height: 1, marginTop: 24, marginBottom: 19 },
  verse: { color: '#f8edd8', fontFamily: 'serif', fontSize: 24, lineHeight: 38, textAlign: 'center', writingDirection: 'rtl' },
  tagline: { color: '#9ab8bb', fontSize: 10, fontWeight: '700', letterSpacing: 3, marginTop: 15, textAlign: 'center' },
  letterbox: { position: 'absolute', left: 0, right: 0, backgroundColor: '#02070d' },
  skip: { position: 'absolute', right: 22, minHeight: 44, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 999, borderWidth: 1, borderColor: '#4b6375', backgroundColor: '#071725' },
  skipText: { color: '#d4e5e7', fontSize: 10, letterSpacing: 1.5, fontWeight: '700' },
});
