import { Stack, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, SectionList, TextInput, View } from 'react-native';

import { messageFor } from '@/core/api/errors';
import type { InboxConversation, MessagePerson } from '@/core/api/types';
import { Avatar, Divider } from '@/design/components';
import { haptics } from '@/design/haptics';
import { VerifiedTick } from '@/design/VerifiedTick';
import { space, useColors } from '@/design/tokens';
import { T, type } from '@/design/typography';

import { useInbox, useMessagePerson, usePeopleSearch } from './queries';

type Result = { kind: 'conversation'; conversation: InboxConversation } | { kind: 'person'; person: MessagePerson };

function Row({ title, subtitle, avatarUri, avatarColor, verified, busy, onPress }: { title: string; subtitle: string | null; avatarUri: string | null; avatarColor?: string | null; verified?: boolean; busy?: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      style={({ pressed }) => ({ backgroundColor: pressed ? colors.fill : 'transparent' })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.gutter, paddingVertical: space.s + 2 }}>
        <Avatar uri={avatarUri} name={title} color={avatarColor} size={40} />
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <T variant="headline" numberOfLines={1} style={{ flexShrink: 1 }}>
              {title}
            </T>
            {verified ? <VerifiedTick size={15} /> : null}
          </View>
          {subtitle ? (
            <T variant="subhead" tone="secondary" numberOfLines={1}>
              {subtitle}
            </T>
          ) : null}
        </View>
        {busy ? <ActivityIndicator /> : null}
      </View>
    </Pressable>
  );
}

/** New message: find someone by name or @handle, from your inbox or anyone on Open Media. */
export function NewMessageScreen() {
  const colors = useColors();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const inbox = useInbox();
  const people = usePeopleSearch(query);
  const start = useMessagePerson();
  const [opening, setOpening] = useState<string | null>(null);

  const q = query.trim().replace(/^@/, '').toLowerCase();
  const sections = useMemo(() => {
    const yours = q
      ? (inbox.data ?? []).filter((c) => c.title.toLowerCase().includes(q) || (c.company ?? '').toLowerCase().includes(q)).slice(0, 8)
      : [];
    const out: { title: string; data: Result[] }[] = [];
    if (yours.length) out.push({ title: 'Your conversations', data: yours.map((conversation) => ({ kind: 'conversation', conversation })) });
    if (q.length >= 2 && people.data?.length) out.push({ title: 'On Open Media', data: people.data.map((person) => ({ kind: 'person', person })) });
    return out;
  }, [q, inbox.data, people.data]);

  const open = (id: string) => router.replace({ pathname: '/conversation/[id]', params: { id } });

  const choose = (result: Result) => {
    haptics.tap();
    if (result.kind === 'conversation') return open(result.conversation.conversationId);
    setOpening(result.person.handle);
    start.mutate(result.person.handle, {
      onSuccess: ({ conversationId }) => open(conversationId),
      onError: (e) => Alert.alert('Could not start a conversation', messageFor(e)),
      onSettled: () => setOpening(null),
    });
  };

  const searching = q.length >= 2 && people.isFetching;
  const empty = q.length >= 2 && !searching && sections.length === 0;

  return (
    <>
      <Stack.Screen options={{ title: 'New Message' }} />
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, paddingHorizontal: space.gutter, paddingVertical: space.s, borderBottomWidth: 0.5, borderBottomColor: colors.hairline }}>
          <T variant="body" tone="secondary">
            To:
          </T>
          <TextInput
            value={query}
            onChangeText={setQuery}
            autoFocus
            placeholder="Name or @handle"
            placeholderTextColor={colors.tertiaryText}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            clearButtonMode="while-editing"
            accessibilityLabel="To"
            style={[type.body, { flex: 1, color: colors.text, paddingVertical: space.s }]}
          />
          {searching ? <ActivityIndicator /> : null}
        </View>
        <SectionList
          sections={sections}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          keyExtractor={(item) => (item.kind === 'conversation' ? `c-${item.conversation.conversationId}` : `p-${item.person.id}`)}
          ItemSeparatorComponent={() => <Divider inset={space.gutter + 40 + space.m} />}
          renderSectionHeader={({ section }) => (
            <T variant="footnote" tone="secondary" weight="600" style={{ paddingHorizontal: space.gutter, paddingTop: space.l, paddingBottom: space.xs, backgroundColor: colors.background }}>
              {section.title}
            </T>
          )}
          renderItem={({ item }) =>
            item.kind === 'conversation' ? (
              <Row title={item.conversation.title} subtitle={item.conversation.preview} avatarUri={item.conversation.avatarUrl} avatarColor={item.conversation.avatarColor} verified={item.conversation.verified} onPress={() => choose(item)} />
            ) : (
              <Row
                title={item.person.displayName || `@${item.person.handle}`}
                subtitle={`@${item.person.handle}`}
                avatarUri={item.person.avatarUrl}
                verified={item.person.verified}
                busy={opening === item.person.handle}
                onPress={() => choose(item)}
              />
            )
          }
          ListEmptyComponent={
            <T variant="subhead" tone="secondary" align="center" style={{ padding: space.xxl }}>
              {empty
                ? people.error
                  ? messageFor(people.error)
                  : `No one found for “${query.trim()}”.`
                : q.length === 1
                  ? 'Keep typing…'
                  : 'Search your conversations and everyone on Open Media.'}
            </T>
          }
        />
      </View>
    </>
  );
}
