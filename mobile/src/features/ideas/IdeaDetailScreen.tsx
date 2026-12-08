import { LinearGradient } from 'expo-linear-gradient';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Alert, RefreshControl, ScrollView, Share, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { messageFor } from '@/core/api/errors';
import { useSession } from '@/core/auth/session';
import { Button, Card, ErrorBanner, Icon, Pill, PressableScale, ProgressRing, Row, SectionHeader, Skeleton, Group, Divider } from '@/design/components';
import { longDate } from '@/design/format';
import { haptics } from '@/design/haptics';
import { RISING_M } from '@/design/mark';
import { Markdown } from '@/design/markdown';
import { plainText } from '@/design/markdown-parse';
import { gradientFor, radius, space, useColors } from '@/design/tokens';
import { T } from '@/design/typography';
import { useStartConversation } from '@/features/inbox/queries';

import {
  CANVAS_SECTIONS,
  DOCUMENTS,
  documentContent,
  planProgress,
  useCanvas,
  useDeleteIdea,
  useIdea,
  useIdeaOwner,
  useIdeaSummary,
  useTogglePublish,
} from './queries';
import { useReportAndBlock } from '../moderation/queries';

function Hero({ id, title, subtitle, published }: { id: string; title: string; subtitle: string; published: boolean }) {
  const [a, b] = gradientFor(id);
  const { width } = useWindowDimensions();
  return (
    <LinearGradient colors={[a, b]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingTop: 120, paddingBottom: space.xxl, paddingHorizontal: space.gutter, overflow: 'hidden' }}>
      <Svg width={width * 0.9} height={width * 0.9} viewBox="0 0 100 100" style={{ position: 'absolute', right: -width * 0.25, top: -width * 0.05, opacity: 0.16 }}>
        <Path d={RISING_M} stroke="#FFFFFF" strokeWidth={11} strokeLinejoin="miter" fill="none" />
      </Svg>
      <View style={{ gap: space.s }}>
        {published ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.22)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 }}>
            <Icon name="globe" size={11} color="#FFFFFF" />
            <T variant="caption" tone="inverse" weight="600">
              Published
            </T>
          </View>
        ) : null}
        <T variant="hero" tone="inverse" accessibilityRole="header" numberOfLines={4}>
          {title}
        </T>
        <T variant="subhead" tone="inverse" style={{ opacity: 0.85 }}>
          {subtitle}
        </T>
      </View>
    </LinearGradient>
  );
}

function CanvasPreview({ id }: { id: string }) {
  const router = useRouter();
  const colors = useColors();
  const canvas = useCanvas(id);
  const byName = new Map((canvas.data ?? []).map((s) => [s.sectionName, s]));
  const filled = CANVAS_SECTIONS.filter((s) => byName.get(s.name)?.content?.trim()).length;
  return (
    <PressableScale onPress={() => router.push({ pathname: '/idea/[id]/canvas', params: { id } })} accessibilityLabel={`Business Model Canvas, ${filled} of 9 sections`} scaleTo={0.98}>
      <Card style={{ gap: space.m }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View>
            <T variant="headline">Business Model Canvas</T>
            <T variant="footnote" tone="secondary">
              {filled === 0 ? 'Nine sections, drafted from your idea' : `${filled} of 9 sections`}
            </T>
          </View>
          <Icon name="chevron.right" size={13} color={colors.tertiaryText} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
          {CANVAS_SECTIONS.map((section) => {
            const has = !!byName.get(section.name)?.content?.trim();
            return (
              <View
                key={section.name}
                style={{ width: '32.4%', aspectRatio: 1.6, borderRadius: 8, borderCurve: 'continuous', padding: 6, backgroundColor: has ? colors.accentSoft : colors.fill, justifyContent: 'flex-end' }}>
                <T variant="caption" weight="600" numberOfLines={2} style={{ color: has ? colors.accent : colors.tertiaryText, fontSize: 10, lineHeight: 12 }}>
                  {section.title}
                </T>
              </View>
            );
          })}
        </View>
      </Card>
    </PressableScale>
  );
}

function DocumentTiles({ id, idea }: { id: string; idea: Parameters<typeof documentContent>[0] }) {
  const router = useRouter();
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.m }}>
      {DOCUMENTS.map((doc) => {
        const content = documentContent(idea, doc.kind);
        return (
          <PressableScale
            key={doc.kind}
            style={{ width: '47.8%' }}
            onPress={() => router.push({ pathname: '/idea/[id]/doc/[kind]', params: { id, kind: doc.kind } })}
            accessibilityLabel={`${doc.title}, ${content ? 'drafted' : 'not drafted yet'}`}>
            <Card style={{ gap: space.s, minHeight: 150 }}>
              <View style={{ width: 36, height: 36, borderRadius: 10, borderCurve: 'continuous', backgroundColor: content ? colors.accent : colors.fill, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={doc.symbol} size={17} color={content ? '#FFFFFF' : colors.secondaryText} />
              </View>
              <T variant="headline" numberOfLines={2}>
                {doc.title}
              </T>
              <T variant="footnote" tone="secondary" numberOfLines={2} style={{ flex: 1 }}>
                {content ? plainText(content).slice(0, 90) : doc.blurb}
              </T>
              {content ? <Pill label="Drafted" symbol="checkmark" tone="success" /> : <Pill label="Generate" symbol="sparkles" tone="accent" />}
            </Card>
          </PressableScale>
        );
      })}
    </View>
  );
}

function FounderCard({ ideaId }: { ideaId: string }) {
  const owner = useIdeaOwner(ideaId);
  const start = useStartConversation();
  const router = useRouter();
  const o = owner.data;
  if (!o || !o.canMessage) return null;
  const name = [o.firstName, o.lastName].filter(Boolean).join(' ') || o.username || 'the founder';
  return (
    <Button
      title={`Message ${name}`}
      symbol="paperplane.fill"
      loading={start.isPending}
      onPress={() =>
        start.mutate(
          { userId: o.userId, ideaId },
          {
            onSuccess: ({ conversationId }) => router.push({ pathname: '/conversation/[id]', params: { id: conversationId } }),
            onError: (e) => Alert.alert('Could not start a conversation', messageFor(e)),
          },
        )
      }
    />
  );
}

export function IdeaDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useColors();
  const { user } = useSession();
  const idea = useIdea(id);
  const summary = useIdeaSummary(id);
  const canvas = useCanvas(id);
  const publish = useTogglePublish(id);
  const remove = useDeleteIdea();

  const data = idea.data;
  const title = data?.title ?? summary?.title ?? '';
  const isOwner = !!data && data.userId === user?.userId;
  const moderation = useReportAndBlock();
  const reportTarget = { kind: 'idea' as const, targetId: id, authorId: data?.userId ?? null, authorName: 'the founder' };
  const progress = planProgress(data, canvas.data);
  const drafted = Math.round(progress * 5);

  const confirmDelete = () =>
    Alert.alert('Delete this idea?', 'Its canvas, documents and history are deleted too. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          haptics.warning();
          remove.mutate(id);
          router.back();
        },
      },
    ]);

  return (
    <>
      <Stack.Screen options={{ title: '', headerTintColor: '#FFFFFF' }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon="square.and.arrow.up"
          accessibilityLabel="Share"
          onPress={() => void Share.share({ message: `${title}\n\n${plainText(data?.description).slice(0, 280)}\n\nhttps://manifeststartup.com/ideas/${id}` })}
        />
        {isOwner ? (
          <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="More">
            <Stack.Toolbar.MenuAction icon="pencil" onPress={() => router.push({ pathname: '/new-idea', params: { id } })}>
              Edit pitch
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction
              icon={data?.isPublished ? 'eye.slash' : 'globe'}
              onPress={() => publish.mutate(undefined, { onSuccess: haptics.success, onError: (e) => Alert.alert('Could not change visibility', messageFor(e)) })}>
              {data?.isPublished ? 'Unpublish' : 'Publish'}
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction icon="clock.arrow.circlepath" onPress={() => router.push({ pathname: '/idea/[id]/history', params: { id } })}>
              History
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction icon="trash" destructive onPress={confirmDelete}>
              Delete
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        ) : data ? (
          <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="More">
            <Stack.Toolbar.MenuAction icon="exclamationmark.bubble" onPress={() => moderation.report(reportTarget)}>
              Report
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction icon="hand.raised" destructive onPress={() => moderation.block({ ...reportTarget, onBlocked: () => router.back() })}>
              Block founder
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        ) : null}
      </Stack.Toolbar>
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentInsetAdjustmentBehavior="never"
        refreshControl={<RefreshControl refreshing={idea.isRefetching} onRefresh={() => void Promise.all([idea.refetch(), canvas.refetch()])} tintColor="#FFFFFF" />}
        contentContainerStyle={{ paddingBottom: 80 }}>
        <Hero id={id} title={title || ' '} subtitle={data ? `Started ${longDate(data.createdAt)}` : ' '} published={!!data?.isPublished} />

        <View style={{ padding: space.gutter, gap: space.xl, marginTop: -space.xl, borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, backgroundColor: colors.background }}>
          {idea.error ? <ErrorBanner message={messageFor(idea.error)} onRetry={() => void idea.refetch()} /> : null}

          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.l }}>
            <ProgressRing progress={progress} size={56} stroke={6}>
              <T variant="footnote" weight="700">
                {Math.round(progress * 100)}%
              </T>
            </ProgressRing>
            <View style={{ flex: 1 }}>
              <T variant="headline">{drafted === 5 ? 'Plan complete' : 'Your plan'}</T>
              <T variant="footnote" tone="secondary">
                {drafted === 5 ? 'Canvas and all four documents are drafted.' : `${drafted} of 5 parts drafted. Each one builds on your pitch.`}
              </T>
            </View>
          </Card>

          <View>
            <SectionHeader title="The pitch" action={isOwner ? 'Edit' : undefined} onAction={() => router.push({ pathname: '/new-idea', params: { id } })} />
            <Card>
              {idea.isPending && !data ? (
                <View style={{ gap: 8 }}>
                  <Skeleton />
                  <Skeleton />
                  <Skeleton width="70%" />
                </View>
              ) : data?.description?.trim() ? (
                <Markdown source={data.description} />
              ) : (
                <T variant="body" tone="secondary">
                  Add a few sentences about the problem, who has it and how you would solve it. Every document starts from here.
                </T>
              )}
            </Card>
          </View>

          {!isOwner && data ? <FounderCard ideaId={id} /> : null}

          <View>
            <SectionHeader title="Canvas" />
            <CanvasPreview id={id} />
          </View>

          <View>
            <SectionHeader title="Documents" />
            <DocumentTiles id={id} idea={data} />
          </View>

          <Group>
            <Row title="Team & equity" subtitle="Collaborators, cap table and investments" symbol="person.2.fill" symbolColor="#5E5CE6" onPress={() => router.push({ pathname: '/idea/[id]/team', params: { id } })} />
            <Divider inset={58} />
            <Row title="History" subtitle="Snapshots you can restore" symbol="clock.arrow.circlepath" symbolColor="#FF9F0A" onPress={() => router.push({ pathname: '/idea/[id]/history', params: { id } })} />
          </Group>
        </View>
      </ScrollView>
    </>
  );
}
