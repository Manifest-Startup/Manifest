import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { interpolate, useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { messageFor } from '@/core/api/errors';
import type { InboxSegment } from '@/core/api/types';
import { ErrorBanner, Icon, Skeleton } from '@/design/components';
import { haptics } from '@/design/haptics';
import { messageTones, preloadMessageTones } from '@/design/sounds';
import { radius, space, useColors } from '@/design/tokens';
import { T, type } from '@/design/typography';

import { useReportAndBlock } from '../moderation/queries';
import { useMarkRead, useOutbox, useThread } from './queries';
import { buildThreadRows, matchDelivered, readableSegments, type MessageRow, type ThreadRow } from './threadRows';

function Segments({ body, color }: { body: InboxSegment[]; color: string }) {
  return (
    <Text style={[type.body, { color }]} selectable>
      {readableSegments(body).map((segment, i) =>
        segment.url ? (
          <Text key={i} style={{ textDecorationLine: 'underline' }} onPress={() => void WebBrowser.openBrowserAsync(segment.url as string)}>
            {segment.text}
          </Text>
        ) : (
          <Text key={i}>{segment.text}</Text>
        ),
      )}
    </Text>
  );
}

function Status({ row, onRetry }: { row: MessageRow; onRetry: () => void }) {
  if (!row.status) return null;
  if (row.state === 'failed') {
    return (
      <Pressable onPress={onRetry} accessibilityRole="button" accessibilityLabel="Not delivered. Try again" hitSlop={8}>
        <T variant="caption" tone="danger" style={{ marginTop: 3, marginRight: 4 }}>
          Not delivered · Tap to try again
        </T>
      </Pressable>
    );
  }
  return (
    <T variant="caption" tone="tertiary" weight="500" style={{ marginTop: 3, marginRight: 4 }}>
      {row.status}
    </T>
  );
}

/** A chat message, shaped like Messages: grouped runs share rounded corners, the last one has the tail. */
const Bubble = memo(function Bubble({ row, onRetry }: { row: MessageRow; onRetry: (clientId: string) => void }) {
  const colors = useColors();
  const mine = row.mine;
  const failed = row.state === 'failed';
  const corner = 19;
  const textColor = mine ? '#FFFFFF' : colors.text;
  const retry = () => row.clientId && onRetry(row.clientId);
  return (
    <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', marginTop: row.groupStart ? space.s : 2 }}>
      {!mine && row.groupStart && row.senderName ? (
        <T variant="caption" tone="secondary" style={{ marginLeft: 12, marginBottom: 2 }}>
          {row.senderName}
        </T>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '82%' }}>
        <Pressable
          disabled={!failed}
          onPress={retry}
          accessibilityHint={failed ? 'Tap to send again' : undefined}
          style={{
            flexShrink: 1,
            backgroundColor: mine ? colors.bubbleMine : colors.bubbleTheirs,
            paddingHorizontal: 13,
            paddingVertical: 8,
            borderRadius: corner,
            borderCurve: 'continuous',
            borderTopRightRadius: mine && !row.groupStart ? 6 : corner,
            borderBottomRightRadius: mine && !row.groupEnd ? 6 : corner,
            borderTopLeftRadius: !mine && !row.groupStart ? 6 : corner,
            borderBottomLeftRadius: !mine && !row.groupEnd ? 6 : corner,
            // Sending reads as sending without looking broken; a failed one is plainly not sent.
            opacity: row.state === 'sending' ? 0.75 : failed ? 0.55 : 1,
          }}>
          {row.subject ? (
            <T variant="footnote" weight="600" style={{ color: textColor, marginBottom: 2 }}>
              {row.subject}
            </T>
          ) : null}
          <Segments body={row.body} color={textColor} />
          {row.attachmentCount > 0 ? (
            <T variant="caption" style={{ color: mine ? 'rgba(255,255,255,0.8)' : colors.secondaryText, marginTop: 4 }}>
              {row.attachmentCount} attachment{row.attachmentCount === 1 ? '' : 's'}
            </T>
          ) : null}
        </Pressable>
        {failed ? <Icon name="exclamationmark.circle.fill" size={20} color={colors.danger} /> : null}
      </View>
      <Status row={row} onRetry={retry} />
    </View>
  );
});

/** An email reads like Mail, not squeezed into a bubble: full width, sender and subject on top. */
const EmailCard = memo(function EmailCard({ row, expandedByDefault, onRetry }: { row: MessageRow; expandedByDefault: boolean; onRetry: (clientId: string) => void }) {
  const colors = useColors();
  const [expanded, setExpanded] = useState(expandedByDefault);
  const time = row.at?.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return (
    <View style={{ marginTop: space.s, alignItems: 'stretch' }}>
      <Pressable
        onPress={() => setExpanded((open) => !open)}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        style={{
          backgroundColor: row.mine ? colors.surface : colors.background,
          borderRadius: radius.card,
          borderCurve: 'continuous',
          borderWidth: 0.5,
          borderColor: colors.hairline,
          padding: space.l,
          gap: 4,
          opacity: row.state === 'sending' ? 0.75 : row.state === 'failed' ? 0.55 : 1,
        }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
          <T variant="subhead" weight="600" numberOfLines={1} style={{ flex: 1 }}>
            {row.mine ? 'You' : row.senderName || 'Them'}
          </T>
          {time ? (
            <T variant="caption" tone="tertiary">
              {time}
            </T>
          ) : null}
        </View>
        {row.subject ? (
          <T variant="footnote" weight="600" numberOfLines={expanded ? undefined : 1}>
            {row.subject}
          </T>
        ) : null}
        {expanded ? (
          <Segments body={row.body} color={colors.text} />
        ) : (
          <T variant="footnote" tone="secondary" numberOfLines={2}>
            {readableSegments(row.body).map((segment) => segment.text).join('')}
          </T>
        )}
        {row.attachmentCount > 0 ? (
          <T variant="caption" tone="secondary">
            {row.attachmentCount} attachment{row.attachmentCount === 1 ? '' : 's'}
          </T>
        ) : null}
      </Pressable>
      <View style={{ alignItems: 'flex-end' }}>
        <Status row={row} onRetry={() => row.clientId && onRetry(row.clientId)} />
      </View>
    </View>
  );
});

function TimeLabel({ label }: { label: string }) {
  return (
    <T variant="caption" tone="tertiary" weight="500" align="center" style={{ marginTop: space.l, marginBottom: space.xs }}>
      {label}
    </T>
  );
}

export function ConversationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const thread = useThread(id);
  const outbox = useOutbox(id);
  const markRead = useMarkRead();
  const conversation = thread.data?.conversation;
  const isEmail = conversation?.kind === 'email';
  const router = useRouter();
  const moderation = useReportAndBlock();
  const target = { kind: 'conversation' as const, targetId: id, authorId: id, authorName: conversation?.title || null };
  const list = useRef<FlatList<ThreadRow>>(null);

  // The box keeps its own text (not re-set on every key), so the keyboard's predictions and
  // autocorrect never make the cursor jump. Only "is there text" is state, for the send button.
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const draft = useRef('');
  const [hasText, setHasText] = useState(false);

  useEffect(preloadMessageTones, []);

  useEffect(() => {
    if (conversation && conversation.unreadCount > 0) markRead.mutate(id);
    // Only when the unread count changes, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, conversation?.unreadCount]);

  const items = thread.data?.items;

  // A soft chime and tick when someone writes while you're looking at the chat. Never for the
  // history that loads when the chat opens, and never while the app is in the background.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!items) return;
    const theirs = items.filter((item) => !item.isMine && item.kind === 'message').map((item) => item.key);
    const before = seen.current;
    seen.current = new Set([...(before ?? []), ...theirs]);
    if (before && theirs.some((key) => !before.has(key)) && AppState.currentState === 'active') {
      haptics.received();
      messageTones.received();
    }
  }, [items]);

  // Newest first for the inverted list.
  // Server copies of what you sent keep the bubble's key, so nothing flashes when they land.
  const rows = useMemo(() => {
    const thread = items ?? [];
    return buildThreadRows(thread, outbox.items, matchDelivered(thread, outbox.items)).reverse();
  }, [items, outbox.items]);
  const newestKey = rows.find((row) => row.type === 'message')?.key;

  const send = () => {
    const value = draft.current.trim();
    if (!value) return;
    input.current?.clear();
    draft.current = '';
    setHasText(false);
    haptics.sent();
    messageTones.sent();
    list.current?.scrollToOffset({ offset: 0, animated: true });
    void outbox.send(value).then((ok) => {
      if (!ok) haptics.error();
    });
  };

  const retry = (clientId: string) => {
    haptics.sent();
    void outbox.retry(clientId).then((ok) => {
      if (!ok) haptics.error();
    });
  };

  // No measuring: below the composer sits a spacer exactly as tall as the keyboard (this screen
  // reaches the bottom of the window), so the box always rides right on top of the keyboard and
  // follows it frame by frame. With the keyboard down, it rests above the home indicator.
  const keyboard = useReanimatedKeyboardAnimation();
  const restingBottom = Math.max(insets.bottom, space.m);
  const keyboardSpace = useAnimatedStyle(() => {
    const open = keyboard.progress.get();
    return { height: Math.max(0, -keyboard.height.get()) + interpolate(open, [0, 1], [restingBottom, space.s]) };
  });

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
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <FlatList
          ref={list}
          inverted
          data={rows}
          keyExtractor={(row) => row.key}
          contentContainerStyle={{ paddingHorizontal: space.l, paddingTop: space.m, paddingBottom: space.l }}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          renderItem={({ item: row }) =>
            row.type === 'time' ? (
              <TimeLabel label={row.label} />
            ) : isEmail ? (
              <EmailCard row={row} expandedByDefault={row.key === newestKey} onRetry={retry} />
            ) : (
              <Bubble row={row} onRetry={retry} />
            )
          }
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
        {conversation && !conversation.canReply ? (
          <T variant="footnote" tone="secondary" align="center" style={{ padding: space.l, paddingBottom: insets.bottom + space.l }}>
            Replies to this conversation happen on {conversation.source || 'its network'}.
          </T>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.s, paddingHorizontal: space.m, paddingTop: space.s }}>
            <View
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'flex-end',
                backgroundColor: colors.background,
                borderRadius: 20,
                borderCurve: 'continuous',
                borderWidth: 1,
                borderColor: colors.hairline,
                paddingLeft: 14,
                paddingRight: 4,
                minHeight: 38,
              }}>
              <TextInput
                ref={input}
                defaultValue=""
                onChangeText={(value) => {
                  draft.current = value;
                  const next = value.trim().length > 0;
                  if (next !== hasText) setHasText(next);
                }}
                placeholder={isEmail ? 'Reply by email' : 'Message'}
                placeholderTextColor={colors.tertiaryText}
                multiline
                maxLength={8000}
                // The keyboard's own suggestions, autocorrect and Apple's writing tools stay on.
                autoCorrect
                spellCheck
                autoCapitalize="sentences"
                smartInsertDelete
                textContentType="none"
                accessibilityLabel="Message"
                style={[type.body, { flex: 1, maxHeight: 140, color: colors.text, paddingTop: 8, paddingBottom: 8 }]}
              />
              {hasText ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Send"
                  onPress={send}
                  hitSlop={6}
                  style={({ pressed }) => ({
                    width: 30,
                    height: 30,
                    marginBottom: 3,
                    borderRadius: 15,
                    backgroundColor: colors.accent,
                    alignItems: 'center',
                    justifyContent: 'center',
                    transform: [{ scale: pressed ? 0.9 : 1 }],
                  })}>
                  <Icon name="arrow.up" size={15} color="#FFFFFF" weight="bold" />
                </Pressable>
              ) : null}
            </View>
          </View>
        )}
        {conversation && !conversation.canReply ? null : <Animated.View style={keyboardSpace} />}
      </View>
    </>
  );
}
