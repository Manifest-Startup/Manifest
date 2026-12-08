import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, RefreshControl, ScrollView, TextInput, View } from 'react-native';

import { alertOnError, messageFor } from '@/core/api/errors';
import { useSession } from '@/core/auth/session';
import { Avatar, Button, Card, Divider, ErrorBanner, Group, Pill, SectionHeader, Skeleton } from '@/design/components';
import { currency, percent, relativeTime } from '@/design/format';
import { haptics } from '@/design/haptics';
import { Segmented } from '@/design/segmented';
import { gradientFor, radius, space, useColors } from '@/design/tokens';
import { T, type } from '@/design/typography';

import { useCapTable, useCollaborators, useIdea, useInvestments, useInvite, useRemoveCollaborator } from './queries';

type Role = 'editor' | 'commenter' | 'viewer';
const ROLES: { value: Role; label: string }[] = [
  { value: 'editor', label: 'Editor' },
  { value: 'commenter', label: 'Commenter' },
  { value: 'viewer', label: 'Viewer' },
];

function CapTable({ id }: { id: string }) {
  const colors = useColors();
  const cap = useCapTable(id);
  const entries = cap.data ?? [];
  if (cap.isPending) return <Skeleton height={80} />;
  if (!entries.length) {
    return (
      <Card>
        <T variant="subhead" tone="secondary">
          No equity is allocated yet. Investments and sweat equity appear here once they are accepted.
        </T>
      </Card>
    );
  }
  return (
    <Card style={{ gap: space.l }}>
      <View style={{ flexDirection: 'row', height: 14, borderRadius: 7, overflow: 'hidden', backgroundColor: colors.fill }} accessibilityLabel="Ownership split">
        {entries.map((e) => (
          <View key={e.entryId} style={{ width: `${Math.max(0, Math.min(100, e.equityPercentage))}%`, backgroundColor: gradientFor(e.entryId)[0] }} />
        ))}
      </View>
      {entries.map((e) => (
        <View key={e.entryId} style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: gradientFor(e.entryId)[0] }} />
          <View style={{ flex: 1 }}>
            <T variant="subhead" weight="600">
              {e.stakeholderName ?? e.stakeholderType}
            </T>
            <T variant="caption" tone="secondary">
              {e.shareClass} · {e.vestingStatus}
            </T>
          </View>
          <T variant="headline" style={{ fontVariant: ['tabular-nums'] }}>
            {percent(e.equityPercentage)}
          </T>
        </View>
      ))}
    </Card>
  );
}

export function TeamScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const { user, isGuest } = useSession();
  const idea = useIdea(id);
  const team = useCollaborators(id);
  const investments = useInvestments(id);
  const invite = useInvite(id);
  const remove = useRemoveCollaborator(id);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('editor');
  const isOwner = idea.data?.userId === user?.userId;
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const sendInvite = () =>
    invite.mutate(
      { email: email.trim(), role },
      {
        onSuccess: (result) => {
          if (result.success) {
            haptics.success();
            setEmail('');
          } else Alert.alert('Invite not sent', result.message ?? 'Try another address.');
        },
      },
    );

  return (
    <>
      <Stack.Screen options={{ title: 'Team & Equity' }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={team.isRefetching} onRefresh={() => void Promise.all([team.refetch(), investments.refetch()])} />}
        contentContainerStyle={{ padding: space.gutter, paddingBottom: 80, gap: space.xl }}>
        <View>
          <SectionHeader title="Team" />
          {team.error ? <ErrorBanner message={messageFor(team.error)} /> : null}
          <Group>
            {(team.data ?? []).map((member, index) => {
              const isMe = member.userId === user?.userId;
              const name = isMe ? 'You' : (member.userName ?? member.userEmail ?? 'Member');
              return (
              <View key={member.userId}>
                {index > 0 ? <Divider inset={68} /> : null}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.l }}>
                  <Avatar uri={member.userAvatar} name={isMe && isGuest ? 'You' : name} size={40} />
                  <View style={{ flex: 1 }}>
                    <T variant="body" numberOfLines={1}>
                      {name}
                    </T>
                    <T variant="footnote" tone="secondary" style={{ textTransform: 'capitalize' }}>
                      {member.role}
                      {member.status !== 'accepted' && member.status !== 'active' ? ` · ${member.status}` : ''}
                    </T>
                  </View>
                  {isOwner && member.role !== 'owner' ? (
                    <Button
                      title="Remove"
                      kind="plain"
                      style={{ minHeight: 32, paddingHorizontal: 8 }}
                      onPress={() =>
                        Alert.alert(`Remove ${member.userName ?? 'this person'}?`, 'They lose access to this idea.', [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Remove', style: 'destructive', onPress: () => remove.mutate(member.userId, { onError: alertOnError('Could not remove') }) },
                        ])
                      }
                    />
                  ) : null}
                </View>
              </View>
              );
            })}
            {team.isPending ? <Skeleton height={60} /> : null}
          </Group>
        </View>

        {isOwner && !isGuest ? (
          <Card style={{ gap: space.m }}>
            <T variant="headline">Invite a collaborator</T>
            {invite.error ? <ErrorBanner message={messageFor(invite.error)} /> : null}
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="name@company.com"
              placeholderTextColor={colors.tertiaryText}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="emailAddress"
              accessibilityLabel="Email address"
              style={[type.body, { color: colors.text, backgroundColor: colors.fill, borderRadius: radius.small, paddingHorizontal: space.l, paddingVertical: 12 }]}
            />
            <Segmented label="Role" options={ROLES} value={role} onChange={setRole} />
            <Button title="Send invite" symbol="paperplane.fill" onPress={sendInvite} disabled={!validEmail} loading={invite.isPending} />
          </Card>
        ) : null}

        <View>
          <SectionHeader title="Cap table" />
          <CapTable id={id} />
        </View>

        <View>
          <SectionHeader title="Investments" />
          {investments.data?.length ? (
            <Group>
              {investments.data.map((inv, index) => (
                <View key={inv.investmentId}>
                  {index > 0 ? <Divider inset={68} /> : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.l }}>
                    <Avatar uri={inv.investorAvatar} name={inv.investorName ?? 'Investor'} size={40} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <T variant="body" numberOfLines={1}>
                        {inv.investorName ?? 'Investor'}
                      </T>
                      <T variant="footnote" tone="secondary">
                        {inv.cashAmount > 0 ? currency(inv.cashAmount) : `${inv.sweatEquityHours} h sweat equity`} · {relativeTime(inv.createdAt)}
                      </T>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4 }}>
                      <T variant="headline">{percent(inv.equityPercentage)}</T>
                      <Pill label={inv.status} tone={inv.status === 'accepted' ? 'success' : 'neutral'} />
                    </View>
                  </View>
                </View>
              ))}
            </Group>
          ) : (
            <Card>
              <T variant="subhead" tone="secondary">
                {investments.isPending ? 'Loading…' : 'No investments yet.'}
              </T>
            </Card>
          )}
        </View>
      </ScrollView>
    </>
  );
}
