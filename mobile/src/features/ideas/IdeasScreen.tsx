import { LinearGradient } from 'expo-linear-gradient';
import { Stack, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { RefreshControl, ScrollView, View, Alert } from 'react-native';

import { alertOnError, messageFor } from '@/core/api/errors';
import { useSession } from '@/core/auth/session';
import { Button, Card, EmptyState, ErrorBanner, Icon, PressableScale, SectionHeader, Skeleton } from '@/design/components';
import { displayName, greeting } from '@/design/format';
import { haptics } from '@/design/haptics';
import { radius, space, useColors } from '@/design/tokens';
import { T } from '@/design/typography';

import { IdeaCard } from './IdeaCard';
import { useIdeas, useInvitations, useRespondToInvitation, useSharedIdeas } from './queries';

function PressureTestHero() {
  const router = useRouter();
  return (
    <PressableScale onPress={() => router.push('/pressure-test')} accessibilityLabel="Pressure-test a new idea" scaleTo={0.98}>
      <LinearGradient
        colors={['#0A84FF', '#5E5CE6', '#BF5AF2']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ borderRadius: radius.card, borderCurve: 'continuous', padding: space.xl, gap: space.s, overflow: 'hidden' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="sparkles" size={15} color="rgba(255,255,255,0.9)" />
          <T variant="eyebrow" tone="inverse" style={{ opacity: 0.9 }}>
            Pressure test
          </T>
        </View>
        <T variant="title2" tone="inverse">
          Is your idea worth building?
        </T>
        <T variant="subhead" tone="inverse" style={{ opacity: 0.85 }}>
          A short interview scores the need, the market and the risks, then turns it into a plan.
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: space.s }}>
          <T variant="headline" tone="inverse">
            Start the interview
          </T>
          <Icon name="arrow.right" size={14} color="#FFFFFF" />
        </View>
      </LinearGradient>
    </PressableScale>
  );
}

function GuestBanner() {
  const { signOut } = useSession();
  const colors = useColors();
  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
      <Icon name="person.crop.circle.badge.clock" size={22} color={colors.warning} />
      <View style={{ flex: 1 }}>
        <T variant="subhead" weight="600">
          Guest workspace
        </T>
        <T variant="footnote" tone="secondary">
          Sign in to message founders and use Manifest on every device.
        </T>
      </View>
      <Button title="Sign in" kind="secondary" onPress={() =>
          Alert.alert('Sign in?', 'Ideas made as a guest are not moved into your account.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Sign in', onPress: () => void signOut() },
          ])
        }
        style={{ minHeight: 36, paddingHorizontal: space.l }} />
    </Card>
  );
}

function Invitations() {
  const invitations = useInvitations();
  const respond = useRespondToInvitation();
  const colors = useColors();
  if (!invitations.data?.length) return null;
  return (
    <View>
      <SectionHeader title="Invitations" />
      <View style={{ gap: space.m }}>
        {invitations.data.map((inv) => (
          <Card key={inv.collaboratorId} style={{ gap: space.m }}>
            <View style={{ flexDirection: 'row', gap: space.m, alignItems: 'center' }}>
              <Icon name="envelope.open.fill" size={20} color={colors.accent} />
              <View style={{ flex: 1 }}>
                <T variant="headline" numberOfLines={1}>
                  {inv.ideaTitle ?? 'An idea'}
                </T>
                <T variant="footnote" tone="secondary">
                  {inv.inviterName ? `${inv.inviterName} invited you` : 'You were invited'} as {inv.role}
                </T>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: space.s }}>
              <Button title="Decline" kind="secondary" style={{ flex: 1, minHeight: 40 }} onPress={() => respond.mutate({ ideaId: inv.ideaId, accept: false }, { onError: alertOnError('Could not decline') })} />
              <Button
                title="Join"
                style={{ flex: 1, minHeight: 40 }}
                onPress={() => respond.mutate({ ideaId: inv.ideaId, accept: true }, { onSuccess: haptics.success, onError: alertOnError('Could not accept') })}
              />
            </View>
          </Card>
        ))}
      </View>
    </View>
  );
}

export function IdeasScreen() {
  const router = useRouter();
  const { user, isGuest } = useSession();
  const colors = useColors();
  const ideas = useIdeas();
  const shared = useSharedIdeas();

  const sorted = useMemo(
    () => [...(ideas.data ?? [])].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')),
    [ideas.data],
  );
  const name = isGuest ? '' : displayName(user).split(' ')[0];

  return (
    <>
      <Stack.Screen options={{ title: 'Ideas' }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="person.crop.circle" accessibilityLabel="Account" onPress={() => router.push('/account')} />
        <Stack.Toolbar.Button icon="plus" variant="prominent" tintColor={colors.accent} accessibilityLabel="New idea" onPress={() => router.push('/new-idea')} />
      </Stack.Toolbar>
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ padding: space.gutter, paddingBottom: 120, gap: space.xl }}
        refreshControl={
          <RefreshControl
            refreshing={ideas.isRefetching}
            onRefresh={() => {
              void ideas.refetch();
              void shared.refetch();
            }}
          />
        }>
        <T variant="subhead" tone="secondary" style={{ marginTop: -space.s }}>
          {greeting()}
          {name ? `, ${name}` : ''}. {sorted.length ? `${sorted.length} idea${sorted.length === 1 ? '' : 's'} in motion.` : 'Let’s start something.'}
        </T>

        {isGuest ? <GuestBanner /> : null}
        <PressureTestHero />
        {ideas.error ? <ErrorBanner message={messageFor(ideas.error)} onRetry={() => void ideas.refetch()} /> : null}
        <Invitations />

        <View>
          <SectionHeader title="Your ideas" action={sorted.length ? 'New' : undefined} onAction={() => router.push('/new-idea')} />
          {ideas.isPending ? (
            <View style={{ gap: space.m }}>
              {[0, 1, 2].map((i) => (
                <Card key={i} style={{ flexDirection: 'row', gap: space.l }}>
                  <Skeleton width={60} height={60} />
                  <View style={{ flex: 1, gap: 8 }}>
                    <Skeleton width="60%" height={18} />
                    <Skeleton height={14} />
                    <Skeleton width="80%" height={14} />
                  </View>
                </Card>
              ))}
            </View>
          ) : sorted.length === 0 ? (
            <Card>
              <EmptyState
                symbol="lightbulb.max"
                title="Your first idea"
                message="Write it the way you'd say it to a friend. Manifest drafts the canvas, the deck and the plan."
                action="New idea"
                onAction={() => router.push('/new-idea')}
              />
            </Card>
          ) : (
            <View style={{ gap: space.m }}>
              {sorted.map((idea) => (
                <IdeaCard key={idea.ideaId} idea={idea} />
              ))}
            </View>
          )}
        </View>

        {shared.data?.length ? (
          <View>
            <SectionHeader title="Shared with you" />
            <View style={{ gap: space.m }}>
              {shared.data.map((idea) => (
                <IdeaCard
                  key={idea.ideaId}
                  idea={{ ...idea, userId: '', hasDescription: !!idea.description, isPublished: false, generatedAssetCount: 0 }}
                />
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </>
  );
}
