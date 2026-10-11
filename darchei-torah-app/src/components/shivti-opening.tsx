import * as SplashScreen from 'expo-splash-screen';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const INTRO_STORAGE_KEY = 'shivti-opening-seen';
const verse = 'שִׁבְתִּי בְּבֵית ה׳ כָּל יְמֵי חַיַּי';
const translation = 'That I may dwell in the house of Hashem all the days of my life.';

function hasSeenOpening() {
  return typeof window !== 'undefined' && window.sessionStorage.getItem(INTRO_STORAGE_KEY) === '1';
}

function markOpeningSeen() {
  if (typeof window !== 'undefined') window.sessionStorage.setItem(INTRO_STORAGE_KEY, '1');
}

export function AnimatedSplashOverlay() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(() => !hasSeenOpening());
  const [reducedMotion, setReducedMotion] = useState(false);
  const opacity = useRef(new Animated.Value(1)).current;
  const backgroundOpacity = useRef(new Animated.Value(0)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.96)).current;
  const verseOpacity = useRef(new Animated.Value(0)).current;
  const translationOpacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReducedMotion);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReducedMotion);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let mounted = true;
    const finish = () => {
      if (!mounted) return;
      SplashScreen.hideAsync().finally(() => {
        if (!mounted) return;
        const duration = reducedMotion ? 180 : 850;
        Animated.timing(opacity, { toValue: 0, duration, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(({ finished }) => {
          if (finished && mounted) {
            markOpeningSeen();
            setVisible(false);
          }
        });
      });
    };
    SplashScreen.hideAsync().finally(() => {
      if (!mounted) return;
      if (reducedMotion) {
        backgroundOpacity.setValue(1);
        logoOpacity.setValue(1);
        verseOpacity.setValue(1);
        translationOpacity.setValue(1);
        finish();
        return;
      }
      Animated.parallel([
        Animated.timing(backgroundOpacity, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.sequence([
          Animated.delay(220),
          Animated.parallel([
            Animated.timing(logoOpacity, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
            Animated.spring(logoScale, { toValue: 1, damping: 18, stiffness: 75, mass: 1, useNativeDriver: true }),
          ]),
        ]),
        Animated.sequence([
          Animated.delay(720),
          Animated.timing(verseOpacity, { toValue: 1, duration: 850, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.delay(1280),
          Animated.timing(translationOpacity, { toValue: 1, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        ]),
      ]).start();
      const timer = setTimeout(finish, 2750);
      return () => clearTimeout(timer);
    });
    return () => { mounted = false; };
  }, [backgroundOpacity, logoOpacity, logoScale, opacity, reducedMotion, translationOpacity, verseOpacity, visible]);

  if (!visible) return null;
  const compact = width < 420;
  return (
    <Animated.View accessibilityViewIsModal style={[styles.overlay, { opacity }]}>
      <Animated.View style={[styles.atmosphere, { opacity: backgroundOpacity }]}>
        <View style={styles.centerGlow} />
        <View style={[styles.arch, styles.archOne]} />
        <View style={[styles.arch, styles.archTwo]} />
        <View style={[styles.arch, styles.archThree]} />
        <View style={[styles.particle, styles.particleOne]} />
        <View style={[styles.particle, styles.particleTwo]} />
        <View style={[styles.particle, styles.particleThree]} />
      </Animated.View>
      <View style={[styles.content, { paddingTop: Math.max(insets.top + 12, 36), paddingBottom: Math.max(insets.bottom + 16, 30) }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Skip Shivti opening" onPress={() => { opacity.setValue(0); markOpeningSeen(); setVisible(false); }} style={styles.skip}>
          <Text style={styles.skipText}>SKIP</Text>
        </Pressable>
        <View style={styles.composition}>
          <Animated.View style={{ opacity: logoOpacity, transform: [{ scale: logoScale }] }}>
            <Image accessibilityLabel="Shivti" contentFit="contain" source={require('@/assets/images/shivti-logo.png')} style={[styles.logo, compact && styles.logoCompact]} />
          </Animated.View>
          <Animated.View style={{ opacity: verseOpacity }}>
            <Text accessibilityRole="text" style={[styles.verse, compact && styles.verseCompact]}>{verse}</Text>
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
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: '#071326', elevation: 100, zIndex: 1000 },
  atmosphere: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  centerGlow: { backgroundColor: '#173c69', borderRadius: 500, height: 520, left: '50%', marginLeft: -260, marginTop: -260, opacity: 0.24, position: 'absolute', top: '50%', width: 520 },
  arch: { borderColor: '#6c9bc8', borderRadius: 500, borderWidth: 1, opacity: 0.1, position: 'absolute' },
  archOne: { height: 520, left: '50%', marginLeft: -260, marginTop: -260, top: '50%', width: 520 },
  archTwo: { height: 700, left: '50%', marginLeft: -350, marginTop: -350, top: '50%', transform: [{ rotate: '45deg' }], width: 700 },
  archThree: { height: 880, left: '50%', marginLeft: -440, marginTop: -440, top: '50%', transform: [{ rotate: '45deg' }], width: 880 },
  particle: { backgroundColor: '#d9eaff', borderRadius: 4, height: 3, opacity: 0.45, position: 'absolute', width: 3 },
  particleOne: { left: '22%', top: '29%' },
  particleTwo: { right: '20%', top: '38%' },
  particleThree: { bottom: '27%', left: '72%' },
  content: { alignItems: 'center', flex: 1, justifyContent: 'space-between', paddingHorizontal: 24 },
  skip: { alignSelf: 'flex-end', borderColor: '#6c9bc8', borderRadius: 18, borderWidth: 1, minHeight: 44, paddingHorizontal: 16, paddingVertical: 12 },
  skipText: { color: '#cfe1f5', fontSize: 11, fontWeight: '700', letterSpacing: 1.4 },
  composition: { alignItems: 'center', justifyContent: 'center', maxWidth: 820, width: '100%' },
  logo: { height: 108, marginBottom: 38, width: 220 },
  logoCompact: { height: 82, marginBottom: 28, width: 180 },
  verse: { color: '#fff9ec', fontFamily: 'serif', fontSize: 34, lineHeight: 58, textAlign: 'center', writingDirection: 'rtl' },
  verseCompact: { fontSize: 25, lineHeight: 44 },
  translationBlock: { alignItems: 'center', marginTop: 25, maxWidth: 560 },
  translation: { color: '#c9d6e6', fontFamily: 'serif', fontSize: 16, lineHeight: 25, textAlign: 'center' },
  translationCompact: { fontSize: 14, lineHeight: 21 },
  reference: { color: '#7fa1c5', fontSize: 10, fontWeight: '700', letterSpacing: 2, marginTop: 14 },
  arrival: { color: '#7898bc', fontSize: 9, fontWeight: '700', letterSpacing: 2, textAlign: 'center' },
});
