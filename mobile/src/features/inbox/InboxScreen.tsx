import { Stack, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';

import { messageFor } from '@/core/api/errors';
import type { InboxConversation } from '@/core/api/types';
import { useSession } from '@/core/auth/session';
import { Avatar, Card, Divider, EmptyState, ErrorBanner, Skeleton } from '@/design/components';
import { relativeTime } from '@/design/format';
import { VerifiedTick } from '@/design/VerifiedTick';
import { space, useColors } from '@/design/tokens';
import { T } from '@/design/typography';
import { useOpenMediaLink } from '@/features/account/queries';

import { isNotLinkedError, useInbox } from './queries';

function ConversationRow({ item }: { item: InboxConversation }) {
  const router = useRouter();
  const colors = useColors();
  const unread = item.unreadCount > 0;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/conversation/[id]', params: { id: item.conversationId } })}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}${unread ? `, ${item.unreadCount} unread` : ''}. ${item.preview ?? ''}`}
      style={({ pressed }) => ({ backgroundColor: pressed ? colors.fill : 'transparent' })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.gutter, paddingVertical: space.m }}>
        <View style={{ width: 10, alignItems: 'center' }}>{unread ? <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: colors.accent }} /> : null}</View>
        <Avatar uri={item.avatarUrl} name={item.title} color={item.avatarColor} size={50} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <T variant="headline" numberOfLines={1} style={{ flexShrink: 1, fontWeight: unread ? '700' : '600' }}>
                {item.title}
              </T>
              {item.verified ? <VerifiedTick size={15} label={item.kind === 'email' ? 'Verified sender' : 'Verified person'} /> : null}
            </View>
            <T variant="footnote" tone={unread ? 'accent' : 'tertiary'}>
              {relativeTime(item.lastMessageAt)}
            </T>
          </View>
          {item.ideaTitle ? (
            <T variant="caption" tone="accent" numberOfLines={1} weight="600">
              {item.ideaTitle}
            </T>
          ) : null}
          <T variant="subhead" tone={unread ? 'primary' : 'secondary'} numberOfLines={2}>
            {item.preview ?? ' '}
          </T>
        </View>
      </View>
    </Pressable>
  );
}

function ConnectOpenMedia() {
  const link = useOpenMediaLink();
  const inbox = useInbox();
  if (!link.data || link.data.linked) return null;
  return (
    <Card style={{ margin: space.gutter }}>
      <EmptyState
        symbol="link"
        title={link.data.needsReconnect ? 'Reconnect Open Media' : 'Connect Open Media'}
        message="Founder messages travel through Open Media, so you keep one inbox across apps."
        action="Connect"
        onAction={async () => {
          if (link.data?.connectUrl) await WebBrowser.openBrowserAsync(link.data.connectUrl);
          void link.refetch();
          void inbox.refetch();
        }}
      />
    </Card>
  );
}

export function InboxScreen() {
  const colors = useColors();
  const router = useRouter();
  const { isGuest } = useSession();
  const inbox = useInbox(!isGuest);
  const errorMessage = inbox.error ? messageFor(inbox.error) : '';
  const showError = !!errorMessage && !isNotLinkedError(errorMessage);
  const data = [...(inbox.data ?? [])].sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''));

  return (
    <>
      <Stack.Screen options={{ title: 'Inbox' }} />
      {!isGuest ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button icon="square.and.pencil" accessibilityLabel="New message" onPress={() => router.push('/new-message')} />
        </Stack.Toolbar>
      ) : null}
      <FlatList
        data={data}
        keyExtractor={(c) => c.conversationId}
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={inbox.isRefetching} onRefresh={() => void inbox.refetch()} />}
        ItemSeparatorComponent={() => <Divider inset={space.gutter + 10 + 50 + space.m * 2} />}
        ListHeaderComponent={
          <>
            {showError ? (
              <View style={{ padding: space.gutter }}>
                <ErrorBanner message={errorMessage} onRetry={() => void inbox.refetch()} />
              </View>
            ) : null}
            {!isGuest ? <ConnectOpenMedia /> : null}
          </>
        }
        ListEmptyComponent={
          inbox.isPending && !isGuest ? (
            <View style={{ padding: space.gutter, gap: space.l }}>
              {[0, 1, 2, 3].map((i) => (
                <View key={i} style={{ flexDirection: 'row', gap: space.m, alignItems: 'center' }}>
                  <Skeleton width={50} height={50} style={{ borderRadius: 25 }} />
                  <View style={{ flex: 1, gap: 6 }}>
                    <Skeleton width="50%" />
                    <Skeleton width="85%" />
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <EmptyState
              symbol="bubble.left.and.bubble.right.fill"
              title={isGuest ? 'Sign in to message' : 'No messages yet'}
              message={isGuest ? 'Messages need an account so founders know who they are talking to.' : 'Message a founder from any published idea. Replies land here.'}
            />
          )
        }
        renderItem={({ item }) => <ConversationRow item={item} />}
      />
    </>
  );
}
