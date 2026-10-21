import * as SplashScreen from 'expo-splash-screen';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, useWindowDimensions, View, type DimensionValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const INTRO_STORAGE_KEY = 'shivti-opening-seen';
const READY_EVENT = 'shivti-opening-ready';
const verse = 'שִׁבְתִּי בְּבֵית ה׳ כָּל יְמֵי חַיַּי';
const translation = 'That I may dwell in the house of Hashem all the days of my life.';

export function notifyOpeningReady() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(READY_EVENT));
}

function hasSeenOpening() {
  try {
    return typeof window !== 'undefined' && window.sessionStorage.getItem(INTRO_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function markOpeningSeen() {
  try {
    if (typeof window !== 'undefined') window.sessionStorage.setItem(INTRO_STORAGE_KEY, '1');
  } catch {
    // Private browsing may deny session storage; the current mount can still finish normally.
  }
}

const streaks: Array<{ top: DimensionValue; left: DimensionValue; width: DimensionValue; rotate: string; delay: number }> = [
  { top: '18%', left: '-24%', width: '54%', rotate: '-14deg', delay: 0 },
  { top: '31%', left: '-16%', width: '42%', rotate: '-7deg', delay: 90 },
  { top: '69%', left: '-20%', width: '50%', rotate: '10deg', delay: 160 },
  { top: '82%', left: '72%', width: '54%', rotate: '-12deg', delay: 60 },
  { top: '42%', left: '82%', width: '44%', rotate: '8deg', delay: 130 },
];

const frames: Array<{ top: DimensionValue; left: DimensionValue; width: DimensionValue; height: DimensionValue; rotate: string }> = [
  { top: '16%', left: '-14%', width: '128%', height: '68%', rotate: '-8deg' },
  { top: '24%', left: '-8%', width: '116%', height: '52%', rotate: '6deg' },
  { top: '34%', left: '4%', width: '92%', height: '32%', rotate: '-3deg' },
];

export function AnimatedSplashOverlay() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);
  const [openingChecked, setOpeningChecked] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const mounted = useRef(true);
  const ready = useRef(false);
  const sceneComplete = useRef(false);
  const startedAt = useRef(0);
  const exitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const opacity = useRef(new Animated.Value(1)).current;
  const travel = useRef(new Animated.Value(0)).current;
  const chamber = useRef(new Animated.Value(0)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(1.65)).current;
  const logoGlow = useRef(new Animated.Value(0)).current;
  const orbit = useRef(new Animated.Value(0)).current;
  const verseOpacity = useRef(new Animated.Value(0)).current;
  const verseShift = useRef(new Animated.Value(18)).current;
  const translationOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    setVisible(!hasSeenOpening());
    setOpeningChecked(true);
  }, []);

  const dismiss = () => {
    if (!mounted.current) return;
    if (exitTimer.current) clearTimeout(exitTimer.current);
    Animated.parallel([
      Animated.timing(opacity, { toValue: 0, duration: reducedMotion ? 160 : 620, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(chamber, { toValue: 1.18, duration: reducedMotion ? 160 : 620, easing: Easing.in(Easing.inOut(Easing.cubic)), useNativeDriver: true }),
    ]).start(({ finished }) => {
      if (finished && mounted.current) {
        markOpeningSeen();
        setVisible(false);
      }
    });
  };

  const requestDismiss = () => {
    if (sceneComplete.current || reducedMotion) dismiss();
    else {
      ready.current = true;
      if (!exitTimer.current) {
        const remaining = Math.max(0, 1650 - (Date.now() - startedAt.current));
        exitTimer.current = setTimeout(() => {
          exitTimer.current = null;
          dismiss();
        }, remaining);
      }
    }
  };

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReducedMotion);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!visible || typeof window === 'undefined') return;
    const onReady = () => {
      ready.current = true;
      requestDismiss();
    };
    window.addEventListener(READY_EVENT, onReady);
    return () => window.removeEventListener(READY_EVENT, onReady);
  }, [reducedMotion, visible]);

  useEffect(() => {
    if (!visible) return;
    mounted.current = true;
    startedAt.current = Date.now();
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    SplashScreen.hideAsync().finally(() => {
      if (!mounted.current) return;
      if (reducedMotion) {
        chamber.setValue(1);
        logoOpacity.setValue(1);
        logoScale.setValue(1);
        verseOpacity.setValue(1);
        translationOpacity.setValue(1);
        sceneComplete.current = true;
        if (ready.current) dismiss();
        else fallbackTimer = setTimeout(dismiss, 900);
        return;
      }

      Animated.sequence([
        Animated.timing(travel, { toValue: 1, duration: 1250, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(chamber, { toValue: 1, duration: 420, easing: Easing.out(Easing.poly(4)), useNativeDriver: true }),
      ]).start();
      Animated.sequence([
        Animated.delay(1060),
        Animated.parallel([
          Animated.timing(logoOpacity, { toValue: 1, duration: 580, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.spring(logoScale, { toValue: 1, damping: 14, stiffness: 105, mass: 0.8, useNativeDriver: true }),
          Animated.timing(logoGlow, { toValue: 1, duration: 500, useNativeDriver: true }),
        ]),
      ]).start();
      Animated.sequence([
        Animated.delay(2380),
        Animated.parallel([
          Animated.timing(verseOpacity, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.timing(verseShift, { toValue: 0, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        ]),
      ]).start();
      Animated.sequence([
        Animated.delay(3100),
        Animated.timing(translationOpacity, { toValue: 1, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]).start(({ finished }) => {
        if (!finished || !mounted.current) return;
        sceneComplete.current = true;
        if (ready.current) dismiss();
      });
      Animated.loop(Animated.timing(orbit, { toValue: 1, duration: 9000, easing: Easing.linear, useNativeDriver: true })).start();
      fallbackTimer = setTimeout(() => {
        sceneComplete.current = true;
        if (ready.current) dismiss();
      }, 5200);
    });
    return () => {
      mounted.current = false;
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (exitTimer.current) clearTimeout(exitTimer.current);
      [travel, chamber, logoOpacity, logoScale, logoGlow, orbit, verseOpacity, verseShift, translationOpacity, opacity].forEach((value) => value.stopAnimation());
    };
  }, [chamber, logoGlow, logoOpacity, logoScale, opacity, orbit, reducedMotion, translationOpacity, travel, verseOpacity, verseShift, visible]);

  if (!openingChecked || !visible) return null;
  const compact = width < 420;
  const travelScale = travel.interpolate({ inputRange: [0, 1], outputRange: [0.78, 1.08] });
  const travelShift = travel.interpolate({ inputRange: [0, 1], outputRange: [100, 0] });
  const chamberScale = chamber.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] });
  const orbitRotation = orbit.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  return (
    <Animated.View accessibilityViewIsModal style={[styles.overlay, { opacity }]}>
      <Animated.View style={[styles.environment, { transform: [{ scale: chamberScale }] }]}>
        <View style={styles.vignette} />
        <Animated.View style={[styles.corridor, { opacity: travel.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.8] }), transform: [{ perspective: 700 }, { scale: travelScale }, { translateX: travelShift }] }]}>
          {frames.map((frame) => <View key={`${frame.top}-${frame.left}`} style={[styles.frame, { top: frame.top, left: frame.left, width: frame.width, height: frame.height, transform: [{ rotate: frame.rotate }] }]} />)}
        </Animated.View>
        {streaks.map((streak) => (
          <Animated.View key={`${streak.top}-${streak.left}`} style={[styles.streak, { top: streak.top, left: streak.left, width: streak.width }, { opacity: travel.interpolate({ inputRange: [0, 1], outputRange: [0, 0.8] }), transform: [{ translateX: travel.interpolate({ inputRange: [0, 1], outputRange: [-180 - streak.delay, 260] }) }, { scaleX: travel.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1.35] }) }, { rotate: streak.rotate }] }]}>
            <View style={styles.streakCore} />
          </Animated.View>
        ))}
        <Animated.View style={[styles.horizon, { opacity: logoGlow }]} />
        <Animated.View style={[styles.orbit, styles.orbitBack, { opacity: logoOpacity, transform: [{ rotate: orbitRotation }, { scaleX: 1.65 }] }]} />
        <Animated.View style={[styles.orbit, styles.orbitFront, { opacity: logoOpacity, transform: [{ rotate: orbitRotation }, { scaleX: 1.65 }, { rotateX: '62deg' }] }]} />
      </Animated.View>
      <View style={[styles.content, { paddingTop: Math.max(insets.top + 12, 36), paddingBottom: Math.max(insets.bottom + 16, 30) }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Skip Shivti opening" onPress={dismiss} style={styles.skip}><Text style={styles.skipText}>SKIP</Text></Pressable>
        <View style={styles.composition}>
          <Animated.View style={{ opacity: logoOpacity, transform: [{ scale: logoScale }] }}>
            <View style={styles.logoHalo} />
            <Image accessibilityLabel="Shivti" contentFit="contain" source={require('@/assets/images/shivti-logo.png')} style={[styles.logo, compact && styles.logoCompact]} />
          </Animated.View>
          <Animated.View style={{ opacity: verseOpacity, transform: [{ translateY: verseShift }] }}>
            <Text accessibilityRole="text" style={[styles.verse, compact && styles.verseCompact]}>{verse}</Text>
            <View style={styles.verseSweep} />
          </Animated.View>
          <Animated.View style={[styles.translationBlock, { opacity: translationOpacity }]}>
            <Text style={[styles.translation, compact && styles.translationCompact]}>{translation}</Text>
            <Text style={styles.reference}>TEHILLIM · PSALMS 27:4</Text>
          </Animated.View>
        </View>
        <Text style={styles.arrival}>A HOME FOR TORAH LISTENING</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: '#030b18', elevation: 100, overflow: 'hidden', zIndex: 1000 },
  environment: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  vignette: { ...StyleSheet.absoluteFill, backgroundColor: '#071a30', opacity: 0.6 },
  corridor: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  frame: { borderColor: '#6d9ed0', borderWidth: 1, opacity: 0.24, position: 'absolute' },
  streak: { height: 1, position: 'absolute' },
  streakCore: { backgroundColor: '#d9edff', height: 1, shadowColor: '#8bc4ff', shadowOpacity: 0.9, shadowRadius: 8, width: '100%' },
  horizon: { backgroundColor: '#a9d5ff', borderRadius: 260, height: 330, opacity: 0.24, position: 'absolute', width: 330, shadowColor: '#55a9ff', shadowOpacity: 0.8, shadowRadius: 80 },
  orbit: { borderColor: '#b8ddff', borderRadius: 300, borderWidth: 1, height: 190, position: 'absolute', width: 300 },
  orbitBack: { opacity: 0.26 },
  orbitFront: { opacity: 0.5 },
  content: { alignItems: 'center', flex: 1, justifyContent: 'space-between', paddingHorizontal: 24 },
  skip: { alignSelf: 'flex-end', borderColor: '#6c9bc8', borderRadius: 18, borderWidth: 1, minHeight: 44, paddingHorizontal: 16, paddingVertical: 12 },
  skipText: { color: '#cfe1f5', fontSize: 11, fontWeight: '700', letterSpacing: 1.4 },
  composition: { alignItems: 'center', justifyContent: 'center', maxWidth: 820, width: '100%' },
  logoHalo: { backgroundColor: '#b8ddff', borderRadius: 120, height: 170, left: '50%', marginLeft: -85, marginTop: -31, opacity: 0.12, position: 'absolute', top: '50%', width: 170 },
  logo: { height: 108, marginBottom: 38, width: 220 },
  logoCompact: { height: 82, marginBottom: 28, width: 180 },
  verse: { color: '#fff9ec', fontFamily: 'serif', fontSize: 34, lineHeight: 58, textAlign: 'center', writingDirection: 'rtl' },
  verseCompact: { fontSize: 25, lineHeight: 44 },
  verseSweep: { backgroundColor: '#d9edff', height: 1, opacity: 0.4, position: 'absolute', right: 0, top: '52%', width: '100%' },
  translationBlock: { alignItems: 'center', marginTop: 25, maxWidth: 560 },
  translation: { color: '#c9d6e6', fontFamily: 'serif', fontSize: 16, lineHeight: 25, textAlign: 'center' },
  translationCompact: { fontSize: 14, lineHeight: 21 },
  reference: { color: '#7fa1c5', fontSize: 10, fontWeight: '700', letterSpacing: 2, marginTop: 14 },
  arrival: { color: '#7898bc', fontSize: 9, fontWeight: '700', letterSpacing: 2, textAlign: 'center' },
});
