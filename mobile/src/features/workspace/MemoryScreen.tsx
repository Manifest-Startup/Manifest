import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { messageFor } from '@/core/api/errors';
import type { Memory } from '@/core/api/types';
import { CircleButton, Divider, EmptyState, ErrorBanner, Group, Row, Skeleton } from '@/design/components';
import { relativeTime } from '@/design/format';
import { haptics } from '@/design/haptics';
import { radius, space, useColors } from '@/design/tokens';
import { T, type } from '@/design/typography';

import { useForgetMemory, useMemories, useUpdateMemory } from './queries';
import { groupMemories, kindTitle, MEMORY_LIMIT } from './workspace';

/**
 * What Manifest and the person's agents (Claude, ChatGPT…) remember, shared across all of
 * them. The person can correct or forget anything here.
 */
export function MemoryScreen() {
  const router = useRouter();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const memories = useMemories();
  const update = useUpdateMemory();
  const forget = useForgetMemory();
  const [query, setQuery] = useState('');
  const groups = groupMemories(memories.data ?? [], query);

  const edit = (m: Memory) =>
    Alert.prompt(
      'Edit memory',
      `Up to ${MEMORY_LIMIT} characters.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Save',
          onPress: (text?: string) => {
            const next = (text ?? '').trim();
            if (!next || next === m.text) return;
            if (next.length > MEMORY_LIMIT) {
              Alert.alert('Too long', `Keep it under ${MEMORY_LIMIT} characters.`);
              return;
            }
            update.mutate({ id: m.id, text: next }, { onSuccess: haptics.success, onError: (e) => Alert.alert('Could not save', messageFor(e)) });
          },
        },
      ],
      'plain-text',
      m.text,
    );

  const open = (m: Memory) =>
    Alert.alert(kindTitle(m.kind), m.text, [
      { text: 'Edit', onPress: () => edit(m) },
      {
        text: 'Forget',
        style: 'destructive',
        onPress: () => {
          haptics.warning();
          forget.mutate(m.id);
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView keyboardDismissMode="on-drag" contentContainerStyle={{ padding: space.gutter, paddingBottom: insets.bottom + 40, gap: space.xl }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <T variant="title2" accessibilityRole="header">
            Memory
          </T>
          <CircleButton symbol="xmark" label="Close" size={36} onPress={() => router.back()} />
        </View>
        <T variant="subhead" tone="secondary">
          What Manifest and the agents you use remember about you and your ideas. Tap one to edit or forget it.
        </T>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search"
          placeholderTextColor={colors.tertiaryText}
          clearButtonMode="while-editing"
          accessibilityLabel="Search memories"
          style={[type.body, { color: colors.text, backgroundColor: colors.fill, borderRadius: radius.small, borderCurve: 'continuous', paddingHorizontal: space.l, paddingVertical: 10 }]}
        />

        {memories.error ? <ErrorBanner message={messageFor(memories.error)} onRetry={() => void memories.refetch()} /> : null}
        {memories.isPending ? (
          <View style={{ gap: space.s }}>
            <Skeleton height={52} />
            <Skeleton height={52} />
            <Skeleton height={52} />
          </View>
        ) : null}
        {memories.data && groups.length === 0 ? (
          query ? (
            <T tone="secondary" align="center">
              Nothing matches “{query}”.
            </T>
          ) : (
            <EmptyState symbol="brain" title="Nothing remembered yet" message="As you work on ideas, Manifest and your agents keep the facts and decisions worth remembering here." />
          )
        ) : null}

        {groups.map((g) => (
          <Group key={g.title} header={g.title}>
            {g.data.map((m, i) => (
              <View key={m.id}>
                {i > 0 ? <Divider inset={space.l} /> : null}
                <Row
                  title={m.text}
                  subtitle={[kindTitle(m.kind), m.source, relativeTime(m.updatedAt ?? m.createdAt)].filter(Boolean).join(' · ')}
                  chevron={false}
                  onPress={() => open(m)}
                />
              </View>
            ))}
          </Group>
        ))}
      </ScrollView>
    </View>
  );
}
