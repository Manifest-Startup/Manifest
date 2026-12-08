import { useMutation } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import * as API from '@/core/api/operations';
import { isAPIError, messageFor } from '@/core/api/errors';
import type { QualificationSession } from '@/core/api/types';
import { Button, Card, CircleButton, ErrorBanner, Icon, ProgressRing } from '@/design/components';
import { haptics } from '@/design/haptics';
import { radius, space, useColors } from '@/design/tokens';
import { T, type } from '@/design/typography';

import { useCreateIdea } from './queries';

const FACTORS: { key: keyof QualificationSession; label: string }[] = [
  { key: 'ideaMarketNeed', label: 'Market need' },
  { key: 'ideaFeasibility', label: 'Feasibility' },
  { key: 'ideaDefensibility', label: 'Defensibility' },
  { key: 'ideaRevenuePotential', label: 'Revenue potential' },
];

function Bubble({ mine, text }: { mine: boolean; text: string }) {
  const colors = useColors();
  return (
    <View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '86%', backgroundColor: mine ? colors.bubbleMine : colors.surface, borderRadius: 20, borderCurve: 'continuous', paddingHorizontal: 14, paddingVertical: 10 }}>
      <T variant="body" style={{ color: mine ? '#FFFFFF' : colors.text }}>
        {text}
      </T>
    </View>
  );
}

function Verdict({ session }: { session: QualificationSession }) {
  const colors = useColors();
  const router = useRouter();
  const create = useCreateIdea();
  const score = session.qualificationScore ?? 0;
  const tone = score >= 70 ? colors.success : score >= 45 ? colors.warning : colors.danger;

  const save = () => {
    const text = session.initialIdeaText.trim();
    const title = text.split(/[.\n]/)[0].slice(0, 80) || 'New idea';
    create.mutate(
      { title, description: text },
      {
        onSuccess: (idea) => {
          haptics.success();
          router.back();
          router.push({ pathname: '/idea/[id]', params: { id: idea.ideaId } });
        },
      },
    );
  };

  return (
    <Card style={{ gap: space.l }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.l }}>
        <ProgressRing progress={score / 100} size={84} stroke={8} color={tone}>
          <T variant="title2" style={{ fontVariant: ['tabular-nums'] }}>
            {score}
          </T>
        </ProgressRing>
        <View style={{ flex: 1, gap: 2 }}>
          <T variant="eyebrow" tone="secondary">
            Verdict
          </T>
          <T variant="title3">{score >= 70 ? 'Worth building' : score >= 45 ? 'Promising, with gaps' : 'Rethink the angle'}</T>
        </View>
      </View>
      {session.qualificationExplanation ? <T variant="subhead">{session.qualificationExplanation}</T> : null}
      <View style={{ gap: space.m }}>
        {FACTORS.map(({ key, label }) => {
          const value = session[key] as number | null;
          if (value == null) return null;
          return (
            <View key={key} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <T variant="footnote" weight="600">
                  {label}
                </T>
                <T variant="footnote" tone="secondary">
                  {value}/10
                </T>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.fill, overflow: 'hidden' }}>
                <View style={{ width: `${Math.min(100, value * 10)}%`, height: 6, backgroundColor: colors.accent, borderRadius: 3 }} />
              </View>
            </View>
          );
        })}
      </View>
      {session.ideaRisks ? (
        <View style={{ gap: 4 }}>
          <T variant="footnote" weight="600">
            Risks to watch
          </T>
          <T variant="subhead" tone="secondary">
            {session.ideaRisks}
          </T>
        </View>
      ) : null}
      {create.error ? <ErrorBanner message={messageFor(create.error)} /> : null}
      {session.ideaId ? (
        <Button
          title="Open the idea"
          symbol="arrow.right"
          onPress={() => {
            router.back();
            router.push({ pathname: '/idea/[id]', params: { id: session.ideaId as string } });
          }}
        />
      ) : (
        <Button title="Turn it into a plan" symbol="sparkles" onPress={save} loading={create.isPending} />
      )}
    </Card>
  );
}

export function PressureTestScreen() {
  const router = useRouter();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [session, setSession] = useState<QualificationSession | null>(null);
  const [draft, setDraft] = useState('');

  const send = useMutation({
    mutationFn: (text: string) => (session ? API.continueQualification(session.id, text) : API.startQualification(text)),
    onSuccess: (next) => {
      setSession(next);
      setDraft('');
      haptics.light();
      if (next.status === 'complete') haptics.success();
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 80);
    },
    onError: haptics.error,
  });

  const complete = session?.status === 'complete';
  const transcript = session?.transcript ?? [];
  const needsKey = isAPIError(send.error, 'needsAIKey');

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <LinearGradient colors={['rgba(10,132,255,0.18)', 'transparent']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 320 }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.gutter, paddingTop: space.l }}>
        <View>
          <T variant="eyebrow" tone="accent">
            Pressure test
          </T>
          <T variant="title2">{complete ? 'The verdict' : session ? `Question ${session.turnCount + 1}` : 'Describe the idea'}</T>
        </View>
        <CircleButton symbol="xmark" label="Close" onPress={() => router.back()} size={36} />
      </View>

      <View style={{ flex: 1 }}>
        <ScrollView
          ref={scroll}
          automaticallyAdjustKeyboardInsets
          keyboardDismissMode="interactive"
          contentContainerStyle={{ padding: space.gutter, gap: space.m, paddingBottom: space.xxl }}
          keyboardShouldPersistTaps="handled">
          {!session ? (
            <T variant="body" tone="secondary">
              Say it like you would to a friend: the problem, who has it, and your fix. A few sharp questions follow, then a score out of 100.
            </T>
          ) : null}
          {session && !transcript.some((t) => t.role === 'user' && t.content.trim() === session.initialIdeaText.trim()) ? (
            <Bubble mine text={session.initialIdeaText} />
          ) : null}
          {transcript.map((turn, i) => (
            <Bubble key={i} mine={turn.role === 'user'} text={turn.content} />
          ))}
          {session && !complete && session.nextQuestion && transcript[transcript.length - 1]?.content !== session.nextQuestion ? (
            <Bubble mine={false} text={session.nextQuestion} />
          ) : null}
          {send.isPending ? (
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <Icon name="ellipsis" size={18} color={colors.secondaryText} />
              <T variant="footnote" tone="secondary">
                Thinking…
              </T>
            </View>
          ) : null}
          {needsKey ? (
            <Card style={{ gap: space.m }}>
              <T variant="headline">Add your OpenAI key</T>
              <T variant="subhead" tone="secondary">
                The interview runs on your own key. Add it once in Account → AI.
              </T>
              <Button title="Open Account" onPress={() => router.push('/account')} />
            </Card>
          ) : send.error ? (
            <ErrorBanner message={messageFor(send.error)} />
          ) : null}
          {complete && session ? <Verdict session={session} /> : null}
        </ScrollView>

        {!complete ? (
          // Pinned to the keyboard: it moves by the exact keyboard height, whatever the sheet's position.
          <KeyboardStickyView offset={{ closed: 0, opened: Math.max(insets.bottom, space.l) - space.s }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.s, paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: Math.max(insets.bottom, space.l), backgroundColor: colors.background }}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              multiline
              autoFocus
              placeholder={session ? 'Your answer' : 'A marketplace that…'}
              placeholderTextColor={colors.tertiaryText}
              accessibilityLabel={session ? 'Your answer' : 'Describe your idea'}
              style={[type.body, { flex: 1, maxHeight: 140, color: colors.text, backgroundColor: colors.surface, borderRadius: radius.card, paddingHorizontal: space.l, paddingTop: 11, paddingBottom: 11 }]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              disabled={!draft.trim() || send.isPending}
              onPress={() => send.mutate(draft.trim())}
              style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: draft.trim() ? colors.accent : colors.fill, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="arrow.up" size={18} color="#FFFFFF" weight="bold" />
            </Pressable>
          </View>
          </KeyboardStickyView>
        ) : null}
      </View>
    </View>
  );
}
