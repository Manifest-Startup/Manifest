import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { messageFor } from '@/core/api/errors';
import type { InboxItem } from '@/core/api/types';
import { ErrorBanner, Icon, Skeleton } from '@/design/components';
import { parseDate } from '@/design/format';
import { haptics } from '@/design/haptics';
import { radius, space, useColors } from '@/design/tokens';
import { T, type } from '@/design/typography';

import { useReportAndBlock } from '../moderation/queries';
import { newClientId, useMarkRead, useReply, useThread } from './queries';

function Bubble({ item }: { item: InboxItem }) {
  const colors = useColors();
  const mine = item.isMine;
  const pending = item.key.startsWith('pending-');
  const corner = 20;
  return (
    <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', marginTop: item.groupStart ? space.s : 2 }}>
      {!mine && item.groupStart && item.senderName ? (
        <T variant="caption" tone="secondary" style={{ marginLeft: 12, marginBottom: 2 }}>
          {item.senderName}
        </T>
      ) : null}
      <View
        style={{
          maxWidth: '80%',
          backgroundColor: mine ? colors.bubbleMine : colors.bubbleTheirs,
          paddingHorizontal: 14,
          paddingVertical: 9,
          borderRadius: corner,
          borderCurve: 'continuous',
          borderBottomRightRadius: mine && item.groupEnd ? 6 : corner,
          borderBottomLeftRadius: !mine && item.groupEnd ? 6 : corner,
          opacity: pending ? 0.6 : 1,
        }}>
        {item.subject ? (
          <T variant="footnote" weight="600" style={{ color: mine ? '#FFFFFF' : colors.text, marginBottom: 2 }}>
            {item.subject}
          </T>
        ) : null}
        <Text style={[type.body, { color: mine ? '#FFFFFF' : colors.text }]} selectable>
          {item.body.map((segment, i) =>
            segment.url ? (
              <Text key={i} style={{ textDecorationLine: 'underline' }} onPress={() => void WebBrowser.openBrowserAsync(segment.url as string)}>
                {segment.text}
              </Text>
            ) : (
              <Text key={i}>{segment.text}</Text>
            ),
          )}
        </Text>
        {item.attachmentCount > 0 ? (
          <T variant="caption" style={{ color: mine ? 'rgba(255,255,255,0.8)' : colors.secondaryText, marginTop: 4 }}>
            {item.attachmentCount} attachment{item.attachmentCount === 1 ? '' : 's'}
          </T>
        ) : null}
      </View>
    </View>
  );
}

function DaySeparator({ label }: { label: string }) {
  return (
    <T variant="caption" tone="tertiary" align="center" style={{ marginVertical: space.m }}>
      {label}
    </T>
  );
}

export function ConversationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const thread = useThread(id);
  const reply = useReply(id);
  const markRead = useMarkRead();
  const [text, setText] = useState('');
  const conversation = thread.data?.conversation;
  const router = useRouter();
  const moderation = useReportAndBlock();
  const target = { kind: 'conversation' as const, targetId: id, authorId: id, authorName: conversation?.title || null };

  useEffect(() => {
    if (conversation && conversation.unreadCount > 0) markRead.mutate(id);
    // Only when the unread count changes, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, conversation?.unreadCount]);

  // Newest first for an inverted list, with a day label where the date changes.
  const rows = useMemo(() => {
    const items = (thread.data?.items ?? []).filter((i) => i.kind === 'message' || i.body.length > 0);
    const out: ({ type: 'message'; item: InboxItem } | { type: 'day'; key: string; label: string })[] = [];
    let lastDay = '';
    for (const item of items) {
      const date = parseDate(item.sentAt ?? item.at);
      const day = date ? date.toDateString() : '';
      if (day && day !== lastDay) {
        out.push({ type: 'day', key: `day-${day}`, label: date ? date.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) : '' });
        lastDay = day;
      }
      out.push({ type: 'message', item });
    }
    return out.reverse();
  }, [thread.data?.items]);

  const send = () => {
    const value = text.trim();
    if (!value) return;
    setText('');
    haptics.light();
    reply.mutate({ text: value, clientId: newClientId() }, { onError: () => setText(value) });
  };

  return (
    <>
      <Stack.Screen options={{ title: conversation?.title ?? '', headerLargeTitle: false }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="More">
          <Stack.Toolbar.MenuAction icon="exclamationmark.bubble" onPress={() => moderation.report(target)}>
            Report
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="hand.raised" destructive onPress={() => moderation.block({ ...target, onBlocked: () => router.back() })}>
            Block
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.background }}>
        <FlatList
          inverted
          data={rows}
          keyExtractor={(row) => (row.type === 'day' ? row.key : row.item.key)}
          contentContainerStyle={{ paddingHorizontal: space.l, paddingVertical: space.l }}
          keyboardDismissMode="interactive"
          renderItem={({ item: row }) => (row.type === 'day' ? <DaySeparator label={row.label} /> : <Bubble item={row.item} />)}
          ListFooterComponent={
            thread.isPending ? (
              <View style={{ gap: space.m, paddingTop: 120 }}>
                <Skeleton width="60%" height={40} />
                <Skeleton width="50%" height={40} style={{ alignSelf: 'flex-end' }} />
              </View>
            ) : (
              <View style={{ height: 100 }} />
            )
          }
        />
        {thread.error ? (
          <View style={{ paddingHorizontal: space.l }}>
            <ErrorBanner message={messageFor(thread.error)} onRetry={() => void thread.refetch()} />
          </View>
        ) : null}
        {reply.error ? (
          <View style={{ paddingHorizontal: space.l }}>
            <ErrorBanner message={messageFor(reply.error)} />
          </View>
        ) : null}
        {conversation && !conversation.canReply ? (
          <T variant="footnote" tone="secondary" align="center" style={{ padding: space.l, paddingBottom: insets.bottom + space.l }}>
            Replies to this conversation happen on {conversation.source || 'its network'}.
          </T>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.s, paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: Math.max(insets.bottom, space.m) }}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder="Message"
              placeholderTextColor={colors.tertiaryText}
              multiline
              accessibilityLabel="Message"
              style={[type.body, { flex: 1, maxHeight: 140, color: colors.text, backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 0.5, borderColor: colors.hairline, paddingHorizontal: space.l, paddingTop: 9, paddingBottom: 9 }]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send"
              disabled={!text.trim()}
              onPress={send}
              style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: text.trim() ? colors.accent : colors.fill, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="arrow.up" size={17} color="#FFFFFF" weight="bold" />
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>
    </>
  );
}
