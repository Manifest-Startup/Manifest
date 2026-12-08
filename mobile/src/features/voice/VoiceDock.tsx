import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import Animated, { cancelAnimation, Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withRepeat, withSpring, withTiming } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/design/components';
import { haptics } from '@/design/haptics';
import { T } from '@/design/typography';

import type { LiveContext } from './liveSession';
import { useLiveVoice } from './useLiveVoice';

const BLUE = '#0A84FF';
const EDGE = ['#0A84FF', '#5AC8FA', '#FFFFFF', '#9BE7FF', '#0A84FF'] as const;

/** The 1.5 pt iridescent edge, turning once every five seconds like the web dock. */
function Edge() {
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.set(withRepeat(withTiming(360, { duration: 5000, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(turn);
  }, [turn]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }));
  return (
    <View style={[StyleSheet.absoluteFill, styles.edgeClip]} pointerEvents="none">
      <Animated.View style={[styles.edgeSpin, style]}>
        <LinearGradient colors={EDGE} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
  );
}

function Orb({ level, active }: { level: number; active: boolean }) {
  const scale = useSharedValue(1);
  useEffect(() => {
    scale.set(withSpring(active ? 1 + level * 0.7 : 1, { damping: 14, stiffness: 220 }));
  }, [active, level, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <Animated.View style={[styles.orb, style]}>
      <LinearGradient colors={['#64D2FF', BLUE]} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 8 }]} />
    </Animated.View>
  );
}

function Listening({ label }: { label: string }) {
  return (
    <View style={styles.listening} accessibilityLiveRegion="polite">
      <View style={styles.dot} />
      <T variant="subhead" weight="600" style={{ color: '#FFFFFF' }}>
        {label}
      </T>
    </View>
  );
}

export interface VoiceDockProps {
  /** Where the person is, so Manifest knows which idea "this" means. */
  context: LiveContext;
  /** Dictation state from `useDictation`, owned by the screen that receives the text. */
  dictation?: { listening: boolean; level: number; start: () => void; stop: () => void };
  /** Used instead of dictation where there is no note open (the list starts a new one). */
  onMic?: () => void;
  /** True inside a screen with a keyboard, so the dock rides above it. */
  keyboard?: boolean;
}

/**
 * The voice dock, as on the web (NoteDictationOrb): a black capsule in the bottom-right
 * corner with the microphone for dictation and the blue orb for talking to Manifest.
 */
export function VoiceDock({ context, dictation, onMic, keyboard }: VoiceDockProps) {
  const live = useLiveVoice();
  const insets = useSafeAreaInsets();
  const dictating = !!dictation?.listening;

  const mic = () => {
    haptics.tap();
    if (live.active) live.stop();
    if (dictation) dictation.start();
    else onMic?.();
  };

  let content;
  if (dictating) {
    content = (
      <>
        <Pressable onPress={() => { haptics.light(); dictation?.stop(); }} accessibilityRole="button" accessibilityLabel="Stop dictation" style={styles.button} hitSlop={4}>
          <View style={styles.stop}>
            <View style={styles.stopSquare} />
          </View>
        </Pressable>
        <Listening label="Listening" />
      </>
    );
  } else if (live.active) {
    const label = live.state === 'connecting' ? 'Connecting' : live.state === 'speaking' ? 'Speaking' : 'Listening';
    content = (
      <>
        <View style={styles.button}>
          <Orb level={live.level} active />
        </View>
        <Listening label={label} />
        <Pressable onPress={live.stop} accessibilityRole="button" accessibilityLabel="End conversation" style={styles.button} hitSlop={4}>
          <View style={styles.stop}>
            <View style={styles.stopSquare} />
          </View>
        </Pressable>
      </>
    );
  } else {
    content = (
      <>
        <Pressable onPress={mic} accessibilityRole="button" accessibilityLabel="Dictate" style={styles.button} hitSlop={4}>
          <Icon name="mic.fill" size={18} color="#FFFFFF" />
        </Pressable>
        <View style={styles.divider} />
        <Pressable onPress={() => live.start(context)} accessibilityRole="button" accessibilityLabel="Talk to Manifest" style={styles.button} hitSlop={4}>
          <Orb level={0} active={false} />
        </Pressable>
      </>
    );
  }

  const dock = (
    <View style={styles.column} pointerEvents="box-none">
      {live.active && live.reply ? (
        <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(160)} style={styles.reply}>
          <T variant="subhead" style={{ color: '#FFFFFF' }} numberOfLines={4}>
            {live.reply}
          </T>
        </Animated.View>
      ) : null}
      <View style={styles.capsule}>
        <Edge />
        <View style={styles.inner}>{content}</View>
      </View>
    </View>
  );

  return (
    <SafeAreaView edges={['bottom']} style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <View style={styles.anchor} pointerEvents="box-none">
        {keyboard ? (
          <KeyboardStickyView offset={{ closed: 0, opened: insets.bottom - 8 }} pointerEvents="box-none">
            {dock}
          </KeyboardStickyView>
        ) : (
          dock
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  anchor: { flex: 1, justifyContent: 'flex-end', alignItems: 'flex-end', paddingRight: 16, paddingBottom: 16 },
  column: { alignItems: 'flex-end', gap: 10, maxWidth: 320 },
  capsule: {
    borderRadius: 999,
    borderCurve: 'continuous',
    padding: 1.5,
    backgroundColor: '#000000',
    boxShadow: '0 12px 32px -12px rgba(0,0,0,0.55)',
  },
  edgeClip: { borderRadius: 999, overflow: 'hidden' },
  edgeSpin: { position: 'absolute', top: '-150%', left: '-50%', width: '200%', height: '400%' },
  inner: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#000000', borderRadius: 999, padding: 4 },
  button: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  divider: { width: StyleSheet.hairlineWidth * 2, height: 22, backgroundColor: 'rgba(255,255,255,0.16)' },
  orb: { width: 16, height: 16, borderRadius: 8, boxShadow: '0 0 10px rgba(10,132,255,0.6)' },
  listening: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: 14, paddingLeft: 2 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: BLUE },
  stop: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  stopSquare: { width: 11, height: 11, borderRadius: 2.5, backgroundColor: '#000000' },
  reply: {
    backgroundColor: 'rgba(0,0,0,0.86)',
    borderRadius: 18,
    borderCurve: 'continuous',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
});
