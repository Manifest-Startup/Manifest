import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { FadeIn, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isAPIError, messageFor } from '@/core/api/errors';
import type { GuideSession } from '@/core/api/types';
import { Button, Card, CircleButton, ErrorBanner, Icon, Skeleton } from '@/design/components';
import { haptics } from '@/design/haptics';
import { Markdown } from '@/design/markdown';
import { space, useColors } from '@/design/tokens';
import { T, type } from '@/design/typography';

import { founderFitOf, isComplete, ratingsOf, verdictFor } from './guide';
import { useGuide, useReplyToGuide, useRestartGuide } from './queries';

function Bubble({ text, mine }: { text: string; mine: boolean }) {
  const colors = useColors();
  return (
    <Animated.View
      entering={FadeIn.duration(180)}
      accessible
      accessibilityLabel={`${mine ? 'You' : 'Guide'}: ${text}`}
      style={[
        styles.bubble,
        mine
          ? { alignSelf: 'flex-end', backgroundColor: colors.accent, borderBottomRightRadius: 6 }
          : { alignSelf: 'flex-start', backgroundColor: colors.surface, borderBottomLeftRadius: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
      ]}>
      {mine ? (
        <T style={{ color: colors.onAccent }} selectable>
          {text}
        </T>
      ) : (
        <Markdown source={text} />
      )}
    </Animated.View>
  );
}

/** Three dots while the guide thinks; still when Reduce Motion is on. */
function Typing() {
  const colors = useColors();
  const reduceMotion = useReducedMotion();
  const opacity = useSharedValue(0.4);
  useEffect(() => {
    if (!reduceMotion) opacity.set(withRepeat(withSequence(withTiming(1, { duration: 500 }), withTiming(0.4, { duration: 500 })), -1));
  }, [opacity, reduceMotion]);
  const animated = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <View accessible accessibilityLabel="The guide is replying" style={[styles.bubble, { alignSelf: 'flex-start', backgroundColor: colors.surface, borderBottomLeftRadius: 6 }]}>
      <Animated.View style={[{ flexDirection: 'row', gap: 5, paddingVertical: 4 }, animated]}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors.tertiaryText }} />
        ))}
      </Animated.View>
    </View>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 2 }}>
      <T variant="eyebrow" tone="secondary">
        {label}
      </T>
      <T variant="subhead">{value}</T>
    </View>
  );
}

function ScoreCard({ session }: { session: GuideSession }) {
  const colors = useColors();
  const score = session.qualificationScore ?? 0;
  const ratings = ratingsOf(session);
  const fit = founderFitOf(session);
  return (
    <Card style={{ gap: space.l }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.l }} accessible accessibilityLabel={`Score ${score} out of 100. ${verdictFor(score)}.`}>
        <View style={[styles.ring, { borderColor: colors.accent }]}>
          <T variant="metric">{score}</T>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T variant="headline">{verdictFor(score)}</T>
          <T variant="footnote" tone="secondary">
            A starting point from your conversation, not a verdict on the idea.
          </T>
        </View>
      </View>
      {session.qualificationExplanation ? <T variant="subhead">{session.qualificationExplanation}</T> : null}
      {ratings.length > 0 ? (
        <View style={{ gap: space.s }}>
          {ratings.map((r) => (
            <View key={r.label} accessible accessibilityLabel={`${r.label}: ${r.value} out of 10`} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T variant="footnote">{r.label}</T>
                <T variant="footnote" tone="secondary" style={{ fontVariant: ['tabular-nums'] }}>
                  {r.value}/10
                </T>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.fill, overflow: 'hidden' }}>
                <View style={{ width: `${Math.max(0, Math.min(10, r.value)) * 10}%`, height: 6, borderRadius: 3, backgroundColor: colors.accent }} />
              </View>
            </View>
          ))}
        </View>
      ) : null}
      {session.ideaTargetCustomer ? <Detail label="Who it's for" value={session.ideaTargetCustomer} /> : null}
      {session.ideaCompetition ? <Detail label="Competition" value={session.ideaCompetition} /> : null}
      {session.ideaRisks ? <Detail label="Risks to test" value={session.ideaRisks} /> : null}
      {fit.length > 0 ? (
        <View style={{ gap: space.s }}>
          <T variant="headline">Founder fit</T>
          {fit.map((f) => (
            <Detail key={f.label} label={f.label} value={f.value} />
          ))}
        </View>
      ) : null}
    </Card>
  );
}

/**
 * The idea guide: an open conversation with Manifest's AI that helps the founder think the
 * idea through (market, customers, founder fit). No fixed script; it resumes where it left off.
 */
export function GuideScreen() {
  const { ideaId } = useLocalSearchParams<{ ideaId: string }>();
  const router = useRouter();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const guide = useGuide(ideaId);
  const reply = useReplyToGuide(ideaId);
  const restart = useRestartGuide(ideaId);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const session = guide.data;
  const done = session ? isComplete(session) : false;
  const failure = guide.error ?? reply.error ?? restart.error;
  const needsKey = isAPIError(failure, 'needsAIKey');

  const send = () => {
    const text = draft.trim();
    if (!text || !session || reply.isPending) return;
    haptics.tap();
    setPending(text);
    setDraft('');
    reply.mutate(
      { sessionId: session.id, message: text },
      {
        onSuccess: () => haptics.success(),
        // Nothing was sent: put the words back so the person doesn't lose them.
        onError: () => setDraft(text),
        onSettled: () => setPending(null),
      },
    );
  };

  const retry = () => {
    if (guide.error) void guide.refetch();
    else if (restart.error) restart.mutate();
    else reply.reset();
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={[styles.header, { paddingTop: space.l }]}>
        <T variant="title2" accessibilityRole="header">
          Idea guide
        </T>
        <CircleButton symbol="xmark" label="Close" size={36} onPress={() => router.back()} />
      </View>

      <ScrollView
        ref={scroll}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
        contentContainerStyle={{ paddingHorizontal: space.gutter, paddingBottom: space.xl, gap: space.m }}>
        <View style={{ flexDirection: 'row', gap: space.m, alignItems: 'flex-start', marginBottom: space.s }}>
          <View style={[styles.tile, { backgroundColor: colors.accentSoft }]}>
            <Icon name="bubble.left.and.text.bubble.right.fill" size={18} color={colors.accent} />
          </View>
          <View style={{ flex: 1 }}>
            <T variant="headline">Think it through</T>
            <T variant="footnote" tone="secondary">
              A conversation about who this is for, what already exists and why you. Your answers shape your plan.
            </T>
          </View>
        </View>

        {!session && guide.isPending ? (
          <View style={{ gap: space.s }}>
            <Skeleton width="80%" height={44} />
            <Skeleton width="55%" height={44} />
          </View>
        ) : null}

        {session?.transcript.map((turn, i) => <Bubble key={`${i}-${turn.role}`} text={turn.content} mine={turn.role === 'user'} />)}
        {pending ? <Bubble text={pending} mine /> : null}
        {reply.isPending || restart.isPending ? <Typing /> : null}

        {needsKey ? (
          <Card style={{ gap: space.m }}>
            <T variant="headline">Add your OpenAI key</T>
            <T variant="subhead" tone="secondary">
              The guide runs on Manifest&apos;s AI, which uses your own OpenAI key. Add it in Account, then come back.
            </T>
            <Button title="Open Account" symbol="key.fill" onPress={() => router.push('/account')} />
          </Card>
        ) : failure ? (
          <ErrorBanner message={messageFor(failure)} onRetry={retry} />
        ) : null}

        {session && done ? (
          <>
            <ScoreCard session={session} />
            <Button title="Start a new conversation" kind="secondary" symbol="arrow.counterclockwise" loading={restart.isPending} onPress={() => restart.mutate()} />
          </>
        ) : null}
      </ScrollView>

      {session && !done ? (
        <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, space.m), borderTopColor: colors.hairline, backgroundColor: colors.background }]}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Reply to the guide"
            placeholderTextColor={colors.tertiaryText}
            multiline
            accessibilityLabel="Reply to the guide"
            style={[type.body, styles.input, { color: colors.text, backgroundColor: colors.fill }]}
          />
          <CircleButton symbol="arrow.up" label="Send" size={40} tint={draft.trim() ? colors.accent : colors.tertiaryText} onPress={send} />
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space.gutter, paddingBottom: space.m },
  tile: { width: 36, height: 36, borderRadius: 10, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  bubble: { maxWidth: '86%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, borderCurve: 'continuous' },
  ring: { width: 72, height: 72, borderRadius: 36, borderWidth: 5, alignItems: 'center', justifyContent: 'center' },
  composer: { flexDirection: 'row', alignItems: 'flex-end', gap: space.s, paddingHorizontal: space.gutter, paddingTop: space.s, borderTopWidth: StyleSheet.hairlineWidth },
  input: { flex: 1, maxHeight: 140, borderRadius: 20, paddingHorizontal: space.l, paddingTop: 10, paddingBottom: 10 },
});
