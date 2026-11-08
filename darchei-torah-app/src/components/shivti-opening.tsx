import * as SplashScreen from 'expo-splash-screen';
import { Image } from 'expo-image';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const STORAGE_KEY = 'shivti-logo-puzzle-v1';
const logo = require('@/assets/images/shivti-logo.png');
const PIECES = Array.from({ length: 8 }, (_, index) => ({ column: index % 4, row: Math.floor(index / 4) }));

export function AnimatedSplashOverlay() {
  const insets = useSafeAreaInsets();
  const [visible, setVisible] = useState(false);
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);
  const timeline = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const closing = useRef(false);
  const finish = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    try { window.sessionStorage.setItem(STORAGE_KEY, '1'); } catch { /* Storage is optional. */ }
    Animated.timing(fade, { toValue: 0, duration: 200, useNativeDriver: true }).start(({ finished }) => {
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
    const deadline = setTimeout(finish, reduceMotion ? 700 : 2700);
    if (reduceMotion) { timeline.setValue(1); return () => clearTimeout(deadline); }
    timeline.setValue(0);
    const assembly = Animated.timing(timeline, { toValue: 1, duration: 2300, easing: Easing.linear, useNativeDriver: true });
    assembly.start(({ finished }) => { if (finished) finish(); });
    return () => { clearTimeout(deadline); assembly.stop(); };
  }, [finish, reduceMotion, timeline, visible]);

  if (!visible) return null;
  const interpolate = (inputRange: number[], outputRange: number[]) => timeline.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  return (
    <Animated.View testID="shivti-logo-puzzle" accessibilityViewIsModal style={[styles.overlay, { opacity: fade }]}>
      <View pointerEvents="none" style={styles.composition}>
        <Text style={styles.eyebrow}>A LITTLE MOMENT OF TORAH</Text>
        <View accessibilityLabel="Shivti" accessible style={styles.puzzle}>
          {reduceMotion ? <Image source={logo} contentFit="contain" style={styles.wholeLogo} /> : PIECES.map(({ column, row }, index) => {
            const start = 0.04 + index * 0.035;
            return <Animated.View key={index} style={[styles.tile, {
              left: column * 60, top: row * 60,
              opacity: interpolate([start, start + 0.16], [0, 1]),
              transform: [
                { translateX: interpolate([start, start + 0.22], [(column - 1.5) * 10, 0]) },
                { translateY: interpolate([start, start + 0.22], [row === 0 ? -14 : 14, 0]) },
              ],
            }]}><Image accessible={false} source={logo} contentFit="contain" style={[styles.wholeLogo, { left: -column * 60, top: -row * 60 }]} /></Animated.View>;
          })}
        </View>
        <View style={styles.notes}>
          {[0, 1, 2, 3, 4].map((index) => <Animated.View key={index} style={[styles.note, {
            backgroundColor: index % 2 === 0 ? '#087f83' : '#bb975c',
            height: [10, 18, 26, 18, 10][index],
            opacity: interpolate([0.35, 0.5, 1], [0, 1, 1]),
            transform: [{ scaleY: interpolate([0.38 + index * 0.025, 0.56 + index * 0.025, 0.75, 1], [0.3, 1.12, 1, 1]) }],
          }]} />)}
        </View>
        <Animated.View style={{ opacity: interpolate([0.38, 0.58], [0, 1]) }}>
          <Text style={styles.title}>Great learning starts small.</Text>
          <Text style={styles.subtitle}>One shiur. A world of inspiration.</Text>
        </Animated.View>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Skip Shivti opening" onPress={finish} style={[styles.skip, { top: Math.max(insets.top + 12, 22) }]}><Text style={styles.skipText}>Start listening  ›</Text></Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: '#f5f8f5', zIndex: 1000, elevation: 100, alignItems: 'center', justifyContent: 'center' },
  composition: { alignItems: 'center', paddingHorizontal: 24, width: '100%' },
  eyebrow: { color: '#617a78', fontSize: 9, letterSpacing: 2, fontWeight: '700', marginBottom: 36, textAlign: 'center' },
  puzzle: { width: 240, height: 120 },
  tile: { position: 'absolute', width: 60, height: 60, overflow: 'hidden' },
  wholeLogo: { position: 'absolute', width: 240, height: 120 },
  notes: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, height: 30, marginTop: 28, marginBottom: 24 },
  note: { width: 5, borderRadius: 3 },
  title: { color: '#172c44', fontFamily: 'serif', fontSize: 25, lineHeight: 34, textAlign: 'center' },
  subtitle: { color: '#637286', fontSize: 13, lineHeight: 22, marginTop: 8, textAlign: 'center' },
  skip: { position: 'absolute', right: 22, minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 999, borderWidth: 1, borderColor: '#cdded7', backgroundColor: '#ffffff' },
  skipText: { color: '#086368', fontSize: 12, fontWeight: '700' },
});
