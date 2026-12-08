import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Alert, Pressable, RefreshControl, ScrollView, View } from 'react-native';

import { isAPIError, messageFor } from '@/core/api/errors';
import { useSession } from '@/core/auth/session';
import { Card, EmptyState, ErrorBanner, Icon, Pill, Skeleton } from '@/design/components';
import { haptics } from '@/design/haptics';
import { Markdown } from '@/design/markdown';
import { space, useColors } from '@/design/tokens';
import { T } from '@/design/typography';

import { Generating } from './Generating';
import { CANVAS_SECTIONS, useCanvas, useIdea, useRegenerateCanvas, useRegenerateCanvasSection } from './queries';

export function CanvasScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useColors();
  const { user } = useSession();
  const idea = useIdea(id);
  const canvas = useCanvas(id);
  const regenerateAll = useRegenerateCanvas(id);
  const regenerateOne = useRegenerateCanvasSection(id);

  const isOwner = idea.data?.userId === user?.userId;
  const byName = new Map((canvas.data ?? []).map((s) => [s.sectionName, s]));
  const isEmpty = !CANVAS_SECTIONS.some((s) => byName.get(s.name)?.content?.trim());
  const error = regenerateAll.error ?? regenerateOne.error;

  const onError = (e: unknown) => {
    haptics.error();
    if (isAPIError(e, 'needsAIKey')) {
      Alert.alert('Add your OpenAI key', APIErrorText.key, [
        { text: 'Not now', style: 'cancel' },
        { text: 'Add key', onPress: () => router.push('/account') },
      ]);
    }
  };

  const draftAll = () => {
    if (!idea.data?.description?.trim()) {
      Alert.alert('Add your pitch first', 'The canvas is written from the pitch. Add a few sentences about the idea, then try again.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Add pitch', onPress: () => router.push({ pathname: '/new-idea', params: { id } }) },
      ]);
      return;
    }
    regenerateAll.mutate(undefined, { onSuccess: haptics.success, onError });
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Canvas' }} />
      {isOwner && !isEmpty ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon="sparkles"
            accessibilityLabel="Redraft the whole canvas"
            disabled={regenerateAll.isPending}
            onPress={() =>
              Alert.alert('Redraft all nine sections?', 'Your edits are replaced by a fresh draft.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Redraft', style: 'destructive', onPress: draftAll },
              ])
            }
          />
        </Stack.Toolbar>
      ) : null}
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={canvas.isRefetching} onRefresh={() => void canvas.refetch()} />}
        contentContainerStyle={{ padding: space.gutter, paddingBottom: 80, gap: space.m }}>
        {error && !isAPIError(error, 'needsAIKey') ? <ErrorBanner message={messageFor(error)} /> : null}

        {regenerateAll.isPending ? (
          <Generating title="Canvas" />
        ) : canvas.isPending ? (
          [0, 1, 2].map((i) => (
            <Card key={i} style={{ gap: 8 }}>
              <Skeleton width="40%" height={18} />
              <Skeleton />
              <Skeleton width="80%" />
            </Card>
          ))
        ) : isEmpty ? (
          <Card>
            <EmptyState
              symbol="square.grid.3x3.fill"
              title="Draft the whole canvas"
              message="Nine sections, each written from your pitch. Edit any of them after."
              action={isOwner ? 'Generate canvas' : undefined}
              onAction={draftAll}
            />
          </Card>
        ) : (
          CANVAS_SECTIONS.map((meta, index) => {
            const section = byName.get(meta.name);
            const content = section?.content?.trim();
            const busy = regenerateOne.isPending && regenerateOne.variables === meta.name;
            return (
              <Card key={meta.name} style={{ gap: space.s }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                  <T variant="caption" tone="tertiary" style={{ fontVariant: ['tabular-nums'] }}>
                    {String(index + 1).padStart(2, '0')}
                  </T>
                  <T variant="headline" style={{ flex: 1 }}>
                    {meta.title}
                  </T>
                  {isOwner ? (
                    <>
                      <Pressable
                        hitSlop={10}
                        disabled={busy}
                        accessibilityRole="button"
                        accessibilityLabel={`Redraft ${meta.title}`}
                        onPress={() => regenerateOne.mutate(meta.name, { onSuccess: haptics.success, onError })}>
                        <Icon name={busy ? 'hourglass' : 'sparkles'} size={17} color={colors.accent} />
                      </Pressable>
                      <Pressable
                        hitSlop={10}
                        accessibilityRole="button"
                        accessibilityLabel={`Edit ${meta.title}`}
                        onPress={() => router.push({ pathname: '/edit-section', params: { id, section: meta.name } })}
                        style={{ marginLeft: space.m }}>
                        <Icon name="pencil" size={17} color={colors.accent} />
                      </Pressable>
                    </>
                  ) : null}
                </View>
                <T variant="footnote" tone="secondary">
                  {meta.prompt}
                </T>
                {section?.needsUserReview ? <Pill label="Needs your review" symbol="eye" tone="warning" /> : null}
                {content ? (
                  <Markdown source={content} />
                ) : (
                  <T variant="subhead" tone="tertiary">
                    Not drafted yet.
                  </T>
                )}
              </Card>
            );
          })
        )}
      </ScrollView>
    </>
  );
}

const APIErrorText = {
  key: 'Manifest drafts with your own OpenAI key. Add it in Account → AI.',
};
