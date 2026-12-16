import { LinearGradient } from 'expo-linear-gradient';
import * as WebBrowser from 'expo-web-browser';
import { useEffect } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import Animated, { Easing, FadeInDown, useAnimatedProps, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { config } from '@/core/config';
import { useSession } from '@/core/auth/session';
import { ErrorBanner, Icon, PressableScale } from '@/design/components';
import { RISING_M } from '@/design/mark';
import { radius, space } from '@/design/tokens';
import { T } from '@/design/typography';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const M_LENGTH = 180;

/** The rising M draws itself in, an idea rising into a plan. */
function DrawnMark({ size }: { size: number }) {
  const progress = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    progress.set(reduceMotion ? 1 : withDelay(250, withTiming(1, { duration: 1400, easing: Easing.bezier(0.65, 0, 0.35, 1) })));
  }, [progress, reduceMotion]);
  const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: M_LENGTH * (1 - progress.value) }));
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Manifest">
      <AnimatedPath d={RISING_M} stroke="#FFFFFF" strokeWidth={11} strokeLinejoin="miter" strokeMiterlimit={10} fill="none" strokeDasharray={`${M_LENGTH} ${M_LENGTH}`} animatedProps={animatedProps} />
    </Svg>
  );
}

const FEATURES: { symbol: 'square.and.pencil' | 'play.rectangle.fill' | 'bubble.left.and.bubble.right.fill'; text: string }[] = [
  { symbol: 'square.and.pencil', text: 'Write or say an idea the moment you have it' },
  { symbol: 'play.rectangle.fill', text: 'Watch founders pitch their ideas in short videos' },
  { symbol: 'bubble.left.and.bubble.right.fill', text: 'Message them, with everything in sync on the web' },
];

export function SignInScreen() {
  const { signIn, continueAsGuest, isWorking, error, clearError } = useSession();
  const insets = useSafeAreaInsets();

  return (
    <View style={{ flex: 1, backgroundColor: '#050507' }}>
      <LinearGradient colors={['#0B1A33', '#050507']} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 0.7 }} style={{ position: 'absolute', inset: 0 }} />
      <LinearGradient colors={['rgba(41,151,255,0.32)', 'rgba(41,151,255,0.08)', 'transparent']} locations={[0, 0.35, 0.7]} start={{ x: 1, y: 0 }} end={{ x: 0.1, y: 0.75 }} style={{ position: 'absolute', inset: 0 }} />

      <View style={{ flex: 1, paddingHorizontal: space.xxl, paddingTop: insets.top + 72, justifyContent: 'space-between', paddingBottom: insets.bottom + space.xl }}>
        <View style={{ gap: space.xxl }}>
          <DrawnMark size={84} />
          <Animated.View entering={FadeInDown.delay(500).duration(700)} style={{ gap: space.m }}>
            <T variant="hero" tone="inverse" style={{ fontSize: 46, lineHeight: 50 }}>
              Start with a thought. See where it takes you.
            </T>
            <T variant="body" tone="inverse" style={{ opacity: 0.65 }}>
              Write it the way you’d tell a friend, then find out whether it’s worth pursuing.
            </T>
          </Animated.View>
          <Animated.View entering={FadeInDown.delay(800).duration(700)} style={{ gap: space.l }}>
            {FEATURES.map((f) => (
              <View key={f.text} style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
                <View style={{ width: 34, height: 34, borderRadius: 10, borderCurve: 'continuous', backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={f.symbol} size={15} color="#7CC0FF" />
                </View>
                <T variant="subhead" tone="inverse" style={{ flex: 1, opacity: 0.85 }}>
                  {f.text}
                </T>
              </View>
            ))}
          </Animated.View>
        </View>

        <Animated.View entering={FadeInDown.delay(1100).duration(700)} style={{ gap: space.m }}>
          {error ? <ErrorBanner message={error} onRetry={clearError} /> : null}
          <PressableScale
            onPress={() => void signIn()}
            disabled={isWorking}
            accessibilityLabel="Continue to sign in or create an account"
            style={{ height: 56, borderRadius: radius.card, borderCurve: 'continuous', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }}>
            {isWorking ? (
              <ActivityIndicator color="#1D1D1F" />
            ) : (
              <>
                <T variant="headline" style={{ color: '#1D1D1F' }}>
                  Continue
                </T>
                <Icon name="arrow.right" size={15} color="#1D1D1F" />
              </>
            )}
          </PressableScale>
          <PressableScale
            onPress={() => void continueAsGuest()}
            disabled={isWorking}
            accessibilityLabel="Try Manifest as a guest"
            style={{ height: 52, borderRadius: radius.card, borderCurve: 'continuous', backgroundColor: 'rgba(255,255,255,0.10)', alignItems: 'center', justifyContent: 'center' }}>
            <T variant="headline" tone="inverse">
              Try it as a guest
            </T>
          </PressableScale>
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: space.l, marginTop: space.s }}>
            <Pressable accessibilityRole="link" onPress={() => void WebBrowser.openBrowserAsync(`${config.baseURL}/legal/terms`)}>
              <T variant="caption" tone="inverse" style={{ opacity: 0.5 }}>
                Terms
              </T>
            </Pressable>
            <Pressable accessibilityRole="link" onPress={() => void WebBrowser.openBrowserAsync(`${config.baseURL}/legal/privacy`)}>
              <T variant="caption" tone="inverse" style={{ opacity: 0.5 }}>
                Privacy
              </T>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </View>
  );
}
