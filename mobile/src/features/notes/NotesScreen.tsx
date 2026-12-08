import { Link, Stack, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Alert, Pressable, RefreshControl, SectionList, StyleSheet, View } from 'react-native';

import { messageFor } from '@/core/api/errors';
import type { IdeaSummary } from '@/core/api/types';
import { ErrorBanner, Skeleton } from '@/design/components';
import { haptics } from '@/design/haptics';
import { radius, space, useColors } from '@/design/tokens';
import { T } from '@/design/typography';
import { VoiceDock } from '@/features/voice/VoiceDock';

import { htmlToMarkdown, previewOf } from './markdown';
import { byRecent, rowDate, sectionFor, useDeleteNote, useNotes, useSharedNotes } from './queries';

interface Section {
  title: string;
  data: IdeaSummary[];
  shared?: boolean;
}

function NoteRow({ note, first, last, shared }: { note: IdeaSummary; first: boolean; last: boolean; shared?: boolean }) {
  const colors = useColors();
  const remove = useDeleteNote();
  const preview = previewOf(htmlToMarkdown(note.description), 120);
  const date = rowDate(note.updatedAt ?? note.createdAt);

  const confirmDelete = () =>
    Alert.alert('Delete this idea?', 'It is removed from Manifest and your vault folder. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { haptics.warning(); remove.mutate(note.ideaId); } },
    ]);

  return (
    <Link href={{ pathname: '/idea/[id]', params: { id: note.ideaId } }} asChild>
      <Link.Trigger>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${note.title || 'New idea'}, ${date}${preview ? `, ${preview}` : ''}`}>
          {({ pressed }) => (
            <View style={[styles.row, { backgroundColor: pressed ? colors.fill : colors.surface }, first && styles.first, last && styles.last]}>
              <T variant="headline" numberOfLines={1}>
                {note.title || 'New idea'}
              </T>
              <View style={styles.meta}>
                <T variant="subhead" tone="secondary" style={styles.date}>
                  {date}
                </T>
                <T variant="subhead" tone="tertiary" numberOfLines={1} style={styles.preview}>
                  {preview || 'No additional text'}
                </T>
              </View>
              {last ? null : <View style={[styles.separator, { backgroundColor: colors.hairline }]} />}
            </View>
          )}
        </Pressable>
      </Link.Trigger>
      {shared ? null : (
        <Link.Menu>
          <Link.MenuAction icon="trash" destructive onPress={confirmDelete}>
            Delete
          </Link.MenuAction>
        </Link.Menu>
      )}
    </Link>
  );
}

/** The Ideas tab: every idea as a note, newest first, like Apple Notes. */
export function NotesScreen() {
  const router = useRouter();
  const colors = useColors();
  const notes = useNotes();
  const shared = useSharedNotes();

  const sections = useMemo<Section[]>(() => {
    const out: Section[] = [];
    for (const note of [...(notes.data ?? [])].sort(byRecent)) {
      const title = sectionFor(note.updatedAt ?? note.createdAt);
      const last = out[out.length - 1];
      if (last?.title === title) last.data.push(note);
      else out.push({ title, data: [note] });
    }
    const theirs = (shared.data ?? []).map<IdeaSummary>((s) => ({ ideaId: s.ideaId, userId: '', title: s.title, description: s.description, createdAt: s.createdAt, updatedAt: null }));
    if (theirs.length) out.push({ title: 'Shared with you', data: theirs, shared: true });
    return out;
  }, [notes.data, shared.data]);

  const compose = () => {
    haptics.tap();
    router.push({ pathname: '/idea/[id]', params: { id: 'new' } });
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{ title: 'Ideas' }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button icon="person.crop.circle" accessibilityLabel="Account" onPress={() => router.push('/account')} />
        <Stack.Toolbar.Button icon="square.and.pencil" accessibilityLabel="New idea" onPress={compose} />
      </Stack.Toolbar>
      <SectionList
        sections={sections}
        keyExtractor={(item, index) => `${item.ideaId}-${index}`}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={styles.content}
        stickySectionHeadersEnabled={false}
        refreshControl={
          <RefreshControl
            refreshing={notes.isRefetching}
            onRefresh={() => {
              void notes.refetch();
              void shared.refetch();
            }}
          />
        }
        ListHeaderComponent={notes.error ? <View style={{ marginBottom: space.l }}><ErrorBanner message={messageFor(notes.error)} onRetry={() => void notes.refetch()} /></View> : undefined}
        renderSectionHeader={({ section }) => (
          <T variant="title3" weight="700" style={styles.header} accessibilityRole="header">
            {section.title}
          </T>
        )}
        renderItem={({ item, index, section }) => (
          <NoteRow note={item} first={index === 0} last={index === section.data.length - 1} shared={(section as Section).shared} />
        )}
        ListEmptyComponent={
          notes.isPending ? (
            <View style={[styles.first, styles.last, { backgroundColor: colors.surface, padding: space.l, gap: space.l }]}>
              {[0, 1, 2].map((i) => (
                <View key={i} style={{ gap: 8 }}>
                  <Skeleton width="55%" height={17} />
                  <Skeleton width="85%" height={14} />
                </View>
              ))}
            </View>
          ) : notes.error ? undefined : (
            <View style={styles.empty}>
              <T variant="title3" align="center">
                No ideas yet
              </T>
              <T variant="subhead" tone="secondary" align="center">
                Tap the pencil to write one, or the mic to say it.
              </T>
            </View>
          )
        }
      />
      <VoiceDock
        context={{ path: '/ideas' }}
        onMic={() => router.push({ pathname: '/idea/[id]', params: { id: 'new', dictate: '1' } })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.l, paddingBottom: 140 },
  header: { marginTop: space.xl, marginBottom: space.s, marginLeft: 4 },
  row: { paddingHorizontal: space.l, paddingTop: 11, paddingBottom: 12, gap: 2 },
  first: { borderTopLeftRadius: radius.card, borderTopRightRadius: radius.card, borderCurve: 'continuous' },
  last: { borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card, borderCurve: 'continuous' },
  meta: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  date: { flexShrink: 0 },
  preview: { flex: 1, minWidth: 0 },
  separator: { position: 'absolute', left: space.l, right: 0, bottom: 0, height: StyleSheet.hairlineWidth },
  empty: { alignItems: 'center', paddingTop: 96, paddingHorizontal: space.xxl, gap: space.s },
});
