import AsyncStorage from '@react-native-async-storage/async-storage';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Stack, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import * as API from '@/core/api/operations';
import { messageFor } from '@/core/api/errors';
import type { SearchHit } from '@/core/api/types';
import { keys } from '@/core/query/keys';
import { Card, Divider, EmptyState, ErrorBanner, Group, Icon, IdeaArt, SectionHeader, Skeleton } from '@/design/components';
import { space, useColors } from '@/design/tokens';
import { T } from '@/design/typography';
import { useBlockedIds } from '../moderation/queries';

const RECENTS_KEY = 'manifest.recent-searches.v1';

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

function HitRow({ hit }: { hit: SearchHit }) {
  const router = useRouter();
  return (
    <Pressable onPress={() => router.push({ pathname: '/idea/[id]', params: { id: hit.ideaId } })} accessibilityRole="button" style={{ flexDirection: 'row', gap: space.m, padding: space.l, alignItems: 'center' }}>
      <IdeaArt seed={hit.ideaId} size={40} rounded={10} />
      <View style={{ flex: 1 }}>
        <T variant="body" weight="600" numberOfLines={1}>
          {hit.title}
        </T>
        <T variant="footnote" tone="secondary" numberOfLines={2}>
          {hit.snippet ?? (hit.creatorName ? `by ${hit.creatorName}` : '')}
        </T>
      </View>
    </Pressable>
  );
}

export function SearchScreen() {
  const colors = useColors();
  const [query, setQuery] = useState('');
  const [recents, setRecents] = useState<string[]>([]);
  const term = useDebounced(query.trim(), 350);

  useEffect(() => {
    void AsyncStorage.getItem(RECENTS_KEY).then((raw) => raw && setRecents(JSON.parse(raw) as string[]));
  }, []);

  const results = useQuery({
    queryKey: keys.search(term),
    queryFn: () => API.search(term),
    enabled: term.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    meta: { persist: false },
  });

  const remember = (value: string) => {
    const next = [value, ...recents.filter((r) => r.toLowerCase() !== value.toLowerCase())].slice(0, 8);
    setRecents(next);
    void AsyncStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  };

  const blocked = useBlockedIds().data;
  const raw = term.length >= 2 ? results.data : undefined;
  const data = raw && blocked?.size ? { ...raw, publishedIdeas: raw.publishedIdeas.filter((hit) => !blocked.has(hit.userId)) } : raw;
  const nothing = data && !data.myIdeas.length && !data.publishedIdeas.length;

  return (
    <>
      <Stack.Screen options={{ title: 'Search' }} />
      <Stack.SearchBar placement="automatic" placeholder="Ideas, founders, markets" onChangeText={(e) => setQuery(e.nativeEvent.text)} onSearchButtonPress={(e) => remember(e.nativeEvent.text.trim())} onCancelButtonPress={() => setQuery('')} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" keyboardDismissMode="on-drag" contentContainerStyle={{ padding: space.gutter, paddingBottom: 120, gap: space.xl }}>
        {results.error ? <ErrorBanner message={messageFor(results.error)} /> : null}

        {term.length < 2 ? (
          recents.length ? (
            <View>
              <SectionHeader
                title="Recent"
                action="Clear"
                onAction={() => {
                  setRecents([]);
                  void AsyncStorage.removeItem(RECENTS_KEY);
                }}
              />
              <Group>
                {recents.map((recent, i) => (
                  <View key={recent}>
                    {i > 0 ? <Divider inset={48} /> : null}
                    <Pressable onPress={() => setQuery(recent)} accessibilityRole="button" style={{ flexDirection: 'row', gap: space.m, padding: space.l, alignItems: 'center' }}>
                      <Icon name="clock.arrow.circlepath" size={16} color={colors.tertiaryText} />
                      <T variant="body">{recent}</T>
                    </Pressable>
                  </View>
                ))}
              </Group>
            </View>
          ) : (
            <EmptyState symbol="magnifyingglass" title="Find anything" message="Search your ideas and every published one. Manifest summarises what it finds." />
          )
        ) : results.isPending ? (
          <Card style={{ gap: 8 }}>
            <Skeleton width="40%" />
            <Skeleton />
            <Skeleton width="70%" />
          </Card>
        ) : nothing ? (
          <EmptyState symbol="questionmark.bubble" title="No matches" message={`Nothing for “${term}” yet. Try a broader word, or start that idea yourself.`} />
        ) : data ? (
          <>
            {data.assistantSummary ? (
              <Card style={{ gap: space.s, backgroundColor: colors.accentSoft }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Icon name="sparkles" size={13} color={colors.accent} />
                  <T variant="eyebrow" tone="accent">
                    Summary
                  </T>
                </View>
                <T variant="subhead">{data.assistantSummary}</T>
              </Card>
            ) : null}
            {data.myIdeas.length ? (
              <View>
                <SectionHeader title="Your ideas" />
                <Group>
                  {data.myIdeas.map((hit, i) => (
                    <View key={hit.ideaId}>
                      {i > 0 ? <Divider inset={72} /> : null}
                      <HitRow hit={hit} />
                    </View>
                  ))}
                </Group>
              </View>
            ) : null}
            {data.publishedIdeas.length ? (
              <View>
                <SectionHeader title="Published on Manifest" />
                <Group>
                  {data.publishedIdeas.map((hit, i) => (
                    <View key={hit.ideaId}>
                      {i > 0 ? <Divider inset={72} /> : null}
                      <HitRow hit={hit} />
                    </View>
                  ))}
                </Group>
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </>
  );
}
