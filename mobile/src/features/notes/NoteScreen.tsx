import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, Share, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { messageFor } from '@/core/api/errors';
import type { IdeaSummary } from '@/core/api/types';
import { useSession } from '@/core/auth/session';
import { Button, ErrorBanner, Skeleton } from '@/design/components';
import { haptics } from '@/design/haptics';
import { Markdown } from '@/design/markdown';
import { space, useColors } from '@/design/tokens';
import { T } from '@/design/typography';
import { useStartConversation } from '@/features/inbox/queries';
import { useReportAndBlock } from '@/features/moderation/queries';
import { useDictation } from '@/features/voice/useDictation';
import { VoiceDock } from '@/features/voice/VoiceDock';

import { appendDictated, htmlToMarkdown, previewOf } from './markdown';
import { useCachedNote, useDeleteNote, useNote, useNoteOwner, useSharedNotes, useUpvote } from './queries';
import { useAutosave } from './useAutosave';

/** Body text as the web editor sets it: 17 pt with a relaxed 1.62 line height. */
const BODY = { fontSize: 17, lineHeight: 27.5, letterSpacing: -0.2 } as const;
const TITLE = { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: -0.6 } as const;

const shareNote = (id: string | null, title: string, body: string) =>
  void Share.share({ message: `${title}\n\n${previewOf(body, 280)}${id ? `\n\nhttps://manifeststartup.com/ideas/${id}` : ''}` });

const dictationUnavailable = () =>
  Alert.alert('Dictation isn’t available', 'Speech recognition isn’t available on this iPhone right now. Check that Siri & Dictation is on in Settings, or type your idea.');

const dictationOff = () =>
  Alert.alert('Dictation is off', 'Allow the microphone and speech recognition for Manifest in Settings to dictate.');

function NoteEditor({ initialId, initialTitle, initialBody, autoDictate, canDelete }: { initialId: string | null; initialTitle: string; initialBody: string; autoDictate: boolean; canDelete: boolean }) {
  const router = useRouter();
  const colors = useColors();
  const remove = useDeleteNote();
  const [id, setId] = useState(initialId);
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(initialBody);
  const latest = useRef({ title: initialTitle, body: initialBody });
  const bodyInput = useRef<React.ComponentRef<typeof TextInput>>(null);
  const autosave = useAutosave(initialId, `${initialTitle}\n${initialBody}`, (created) => {
    setId(created);
    router.setParams({ id: created });
  });

  const edit = (nextTitle: string, nextBody: string) => {
    latest.current = { title: nextTitle, body: nextBody };
    setTitle(nextTitle);
    setBody(nextBody);
    autosave.change(nextTitle, nextBody);
  };

  const dictation = useDictation((text) => edit(latest.current.title, appendDictated(latest.current.body, text)), dictationUnavailable);
  const startDictation = () => void dictation.start().then((ok) => ok || dictationOff());

  // Opened from the list's mic: start listening straight away.
  useEffect(() => {
    if (autoDictate) startDictation();
    return () => dictation.stop();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const confirmDelete = () =>
    Alert.alert('Delete this idea?', 'It is removed from Manifest and your vault folder. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          haptics.warning();
          if (id) remove.mutate(id);
          router.back();
        },
      },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Toolbar placement="right">
        {id ? (
          <Stack.Toolbar.Button
            icon="bubble.left.and.text.bubble.right"
            accessibilityLabel="Think it through with the idea guide"
            onPress={() => router.push({ pathname: '/guide/[ideaId]', params: { ideaId: id } })}
          />
        ) : null}
        <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="More">
          <Stack.Toolbar.MenuAction icon="square.and.arrow.up" onPress={() => shareNote(id, title, body)}>
            Share
          </Stack.Toolbar.MenuAction>
          {canDelete && id ? (
            <Stack.Toolbar.MenuAction icon="trash" destructive onPress={confirmDelete}>
              Delete
            </Stack.Toolbar.MenuAction>
          ) : null}
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>

      <KeyboardAwareScrollView bottomOffset={96} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={styles.content}>
        <TextInput
          value={title}
          onChangeText={(t) => edit(t.replace(/\n/g, ''), body)}
          placeholder="Untitled idea"
          placeholderTextColor={colors.tertiaryText}
          multiline
          submitBehavior="submit"
          returnKeyType="next"
          onSubmitEditing={() => bodyInput.current?.focus()}
          autoFocus={!id && !autoDictate}
          accessibilityLabel="Title"
          style={[TITLE, styles.input, { color: colors.text }]}
        />
        <TextInput
          ref={bodyInput}
          value={body}
          onChangeText={(t) => edit(title, t)}
          placeholder="Write your idea…"
          placeholderTextColor={colors.tertiaryText}
          multiline
          scrollEnabled={false}
          accessibilityLabel="Idea"
          style={[BODY, styles.input, styles.body, { color: colors.text }]}
        />
        {dictation.interim ? (
          <T style={[BODY, { color: colors.tertiaryText }]} accessibilityLiveRegion="polite">
            {dictation.interim}
          </T>
        ) : null}
        {autosave.status === 'error' ? (
          <View style={{ marginTop: space.l }}>
            <ErrorBanner message="Not saved yet. Check your connection." onRetry={() => void autosave.flush()} />
          </View>
        ) : null}
      </KeyboardAwareScrollView>

      <VoiceDock
        keyboard
        context={{ path: id ? `/ideas/${id}` : '/ideas', ideaId: id ?? undefined, ideaTitle: title || undefined }}
        dictation={{ listening: dictation.listening, level: dictation.level, start: startDictation, stop: dictation.stop }}
      />
    </View>
  );
}

function MessageFounder({ ideaId }: { ideaId: string }) {
  const owner = useNoteOwner(ideaId, true);
  const start = useStartConversation();
  const router = useRouter();
  const o = owner.data;
  if (!o?.canMessage) return null;
  const name = [o.firstName, o.lastName].filter(Boolean).join(' ') || o.username || 'the founder';
  return (
    <Button
      title={`Message ${name}`}
      symbol="paperplane.fill"
      kind="secondary"
      loading={start.isPending}
      style={{ marginTop: space.m }}
      onPress={() =>
        start.mutate(
          { userId: o.userId, ideaId },
          {
            onSuccess: ({ conversationId }) => router.push({ pathname: '/conversation/[id]', params: { id: conversationId } }),
            onError: (e) => Alert.alert('Could not start a conversation', messageFor(e)),
          },
        )
      }
    />
  );
}

/** Upvote someone else's idea. The count is known once the server answers the first tap. */
function Upvote({ ideaId }: { ideaId: string }) {
  const vote = useUpvote();
  const result = vote.data;
  return (
    <Button
      title={result ? `${result.voted ? 'Upvoted' : 'Upvote'} · ${result.voteCount}` : 'Upvote'}
      symbol={result?.voted ? 'arrowshape.up.fill' : 'arrowshape.up'}
      kind="secondary"
      loading={vote.isPending}
      accessibilityLabel={result?.voted ? `Remove upvote. ${result.voteCount} upvotes` : 'Upvote this idea'}
      style={{ marginTop: space.xxl }}
      onPress={() => vote.mutate(ideaId, { onSuccess: (r) => (r.voted ? haptics.success() : haptics.tap()), onError: (e) => Alert.alert('Could not upvote', messageFor(e)) })}
    />
  );
}

/** Someone else's idea (from Shorts): read it, upvote it, message the founder, report or block. */
function NoteReader({ note }: { note: IdeaSummary }) {
  const router = useRouter();
  const colors = useColors();
  const moderation = useReportAndBlock();
  const body = htmlToMarkdown(note.description);
  const target = { kind: 'idea' as const, targetId: note.ideaId, authorId: note.userId, authorName: 'the founder' };
  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="More">
          <Stack.Toolbar.MenuAction icon="square.and.arrow.up" onPress={() => shareNote(note.ideaId, note.title, body)}>
            Share
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="exclamationmark.bubble" onPress={() => moderation.report(target)}>
            Report
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="hand.raised" destructive onPress={() => moderation.block({ ...target, onBlocked: () => router.back() })}>
            Block founder
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <ScrollView contentContainerStyle={styles.content}>
        <T style={[TITLE, { color: colors.text, marginBottom: space.m }]} accessibilityRole="header">
          {note.title || 'Untitled idea'}
        </T>
        {body ? <Markdown source={body} /> : <T tone="secondary">No text yet.</T>}
        <Upvote ideaId={note.ideaId} />
        <MessageFounder ideaId={note.ideaId} />
      </ScrollView>
    </View>
  );
}

/**
 * One idea, written like a note: a title and the text under it, nothing else. Saved as
 * you type to the same idea the web app and the vault folder show.
 */
export function NoteScreen() {
  const params = useLocalSearchParams<{ id: string; dictate?: string }>();
  const colors = useColors();
  const { user } = useSession();
  // The id this screen opened with; a new note keeps its editor when it gets an id on first save.
  const [openedId] = useState(params.id === 'new' ? null : params.id);
  const note = useNote(openedId);
  const cached = useCachedNote(openedId);
  const shared = useSharedNotes();
  const source = note.data ?? cached;

  let content;
  if (!openedId) {
    content = <NoteEditor initialId={null} initialTitle="" initialBody="" autoDictate={params.dictate === '1'} canDelete />;
  } else if (!source) {
    content = (
      <View style={styles.content}>
        {note.error ? (
          <ErrorBanner message={messageFor(note.error)} onRetry={() => void note.refetch()} />
        ) : (
          <View style={{ gap: 12 }}>
            <Skeleton width="60%" height={28} />
            <Skeleton />
            <Skeleton />
            <Skeleton width="75%" />
          </View>
        )}
      </View>
    );
  } else {
    const mine = source.userId === user?.userId;
    const role = shared.data?.find((s) => s.ideaId === openedId)?.userRole;
    content =
      mine || role === 'editor' || role === 'owner' ? (
        <NoteEditor initialId={openedId} initialTitle={source.title} initialBody={htmlToMarkdown(source.description)} autoDictate={false} canDelete={mine} />
      ) : (
        <NoteReader note={source} />
      );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{ title: '' }} />
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.gutter, paddingTop: space.s, paddingBottom: 160 },
  input: { padding: 0, margin: 0, textAlignVertical: 'top' },
  body: { marginTop: space.m, minHeight: 320 },
});
