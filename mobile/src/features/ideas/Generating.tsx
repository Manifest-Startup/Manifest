import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming, Easing } from 'react-native-reanimated';

import { Card, Icon } from '@/design/components';
import { space, useColors } from '@/design/tokens';
import { T } from '@/design/typography';

const STEPS = ['Reading your pitch', 'Thinking about the market', 'Drafting the first pass', 'Tightening the language', 'Almost there'];

/** A calm, honest progress state for AI generation that can take a minute or two. */
export function Generating({ title }: { title: string }) {
  const colors = useColors();
  const [step, setStep] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const rotation = useSharedValue(0);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!reduceMotion) rotation.set(withRepeat(withTiming(360, { duration: 2400, easing: Easing.linear }), -1));
    const tick = setInterval(() => setSeconds((s) => s + 1), 1000);
    const advance = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 9000);
    return () => {
      clearInterval(tick);
      clearInterval(advance);
    };
  }, [reduceMotion, rotation]);

  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${rotation.value}deg` }] }));

  return (
    <Card style={{ alignItems: 'center', gap: space.m, paddingVertical: 40 }}>
      <Animated.View style={spin}>
        <Icon name="sparkles" size={34} color={colors.accent} />
      </Animated.View>
      <T variant="title3" align="center">
        Writing your {title.toLowerCase()}
      </T>
      <View accessibilityLiveRegion="polite">
        <T variant="subhead" tone="secondary" align="center">
          {STEPS[step]}… {seconds}s
        </T>
      </View>
      <T variant="footnote" tone="tertiary" align="center" style={{ maxWidth: 280 }}>
        This uses your own OpenAI key and usually takes under two minutes. You can leave this screen.
      </T>
    </Card>
  );
}
