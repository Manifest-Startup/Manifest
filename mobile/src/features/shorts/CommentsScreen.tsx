import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, TextInput, View } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { messageFor } from '@/core/api/errors';
import { useSession } from '@/core/auth/session';
import { Avatar, EmptyState, ErrorBanner, Icon, Skeleton } from '@/design/components';
import { relativeTime } from '@/design/format';
import { haptics } from '@/design/haptics';
import { radius, space, useColors } from '@/design/tokens';
import { T, type } from '@/design/typography';

import { useReportAndBlock } from '../moderation/queries';
import { useAddComment, useComments } from './queries';

export function CommentsScreen() {
  const { reelId } = useLocalSearchParams<{ reelId: string }>();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isGuest } = useSession();
  const comments = useComments(reelId);
  const add = useAddComment(reelId);
  const [text, setText] = useState('');
  const { open: reportOrBlock } = useReportAndBlock();

  return (
    <View style={{ flex: 1 }}>
      <T variant="headline" align="center" style={{ paddingTop: space.xl, paddingBottom: space.m }}>
        {comments.data ? `${comments.data.length} comment${comments.data.length === 1 ? '' : 's'}` : 'Comments'}
      </T>
      <FlatList
        data={comments.data ?? []}
        keyExtractor={(c) => c.commentId}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive"
        contentContainerStyle={{ paddingHorizontal: space.gutter, gap: space.l, paddingBottom: space.l }}
        ListEmptyComponent={
          comments.isPending ? (
            <Skeleton height={44} />
          ) : (
            <EmptyState symbol="bubble.left.and.bubble.right" title="Start the conversation" message="Ask the founder a sharp question." />
          )
        }
        renderItem={({ item }) => (
          <View style={{ flexDirection: 'row', gap: space.m }}>
            <Avatar uri={item.authorAvatar} name={item.authorName} size={34} />
            <View style={{ flex: 1, gap: 2 }}>
              <T variant="footnote" tone="secondary">
                <T variant="footnote" weight="600">
                  {item.authorName}
                </T>
                {'  '}
                {relativeTime(item.createdAt)}
              </T>
              <T variant="body">{item.body}</T>
            </View>
            {item.isMine ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Report or block ${item.authorName}`}
                hitSlop={10}
                onPress={() => reportOrBlock({ kind: 'comment', targetId: item.commentId, authorId: item.authorId || null, authorName: item.authorName })}
                style={{ paddingTop: 2 }}>
                <Icon name="ellipsis" size={15} color={colors.tertiaryText} />
              </Pressable>
            )}
          </View>
        )}
      />
      {add.error ? (
        <View style={{ paddingHorizontal: space.gutter }}>
          <ErrorBanner message={messageFor(add.error)} />
        </View>
      ) : null}
      {!isGuest ? (
        <KeyboardStickyView offset={{ closed: 0, opened: Math.max(insets.bottom, space.l) - space.s }}>
        <View style={{ flexDirection: 'row', gap: space.s, alignItems: 'flex-end', paddingHorizontal: space.l, paddingTop: space.s, paddingBottom: Math.max(insets.bottom, space.l), borderTopWidth: 0.5, borderTopColor: colors.hairline, backgroundColor: colors.background }}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Add a comment"
            placeholderTextColor={colors.tertiaryText}
            multiline
            accessibilityLabel="Comment"
            style={[type.body, { flex: 1, maxHeight: 120, color: colors.text, backgroundColor: colors.fill, borderRadius: radius.card, paddingHorizontal: space.l, paddingVertical: 10 }]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Post comment"
            disabled={!text.trim() || add.isPending}
            onPress={() => add.mutate(text.trim(), { onSuccess: () => { haptics.success(); setText(''); } })}
            style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: text.trim() ? colors.accent : colors.fill, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="arrow.up" size={17} color="#FFFFFF" weight="bold" />
          </Pressable>
        </View>
        </KeyboardStickyView>
      ) : null}
    </View>
  );
}
