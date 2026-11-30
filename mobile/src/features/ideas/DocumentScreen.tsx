import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, ScrollView, Share, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

import { isAPIError, messageFor } from '@/core/api/errors';
import type { DocumentKind } from '@/core/api/types';
import { useSession } from '@/core/auth/session';
import { Card, EmptyState, ErrorBanner, Pill } from '@/design/components';
import { haptics } from '@/design/haptics';
import { Markdown } from '@/design/markdown';
import { space, useColors } from '@/design/tokens';
import { T, type } from '@/design/typography';

import { Generating } from './Generating';
import { DOCUMENTS, documentContent, useGenerateDocument, useIdea, useSaveDocument } from './queries';

export function DocumentScreen() {
  const { id, kind } = useLocalSearchParams<{ id: string; kind: DocumentKind }>();
  const router = useRouter();
  const colors = useColors();
  const { user } = useSession();
  const idea = useIdea(id);
  const generate = useGenerateDocument(id);
  const save = useSaveDocument(id);
  const [editing, setEditing] = useState<string | null>(null);

  const meta = DOCUMENTS.find((d) => d.kind === kind) ?? DOCUMENTS[0];
  const content = documentContent(idea.data, meta.kind);
  const isOwner = idea.data?.userId === user?.userId;
  const description = idea.data?.description?.trim() ?? '';
  const needsKey = isAPIError(generate.error, 'needsAIKey');

  const run = () => {
    if (!description) {
      Alert.alert('Add your pitch first', 'Documents are written from the pitch. Add a few sentences about the idea, then try again.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Add pitch', onPress: () => router.push({ pathname: '/new-idea', params: { id } }) },
      ]);
      return;
    }
    generate.mutate({ kind: meta.kind, description }, { onSuccess: haptics.success, onError: haptics.error });
  };

  const regenerate = () =>
    Alert.alert(`Rewrite the ${meta.title.toLowerCase()}?`, 'The current draft is replaced. Your edits to it are lost.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Rewrite', style: 'destructive', onPress: run },
    ]);

  const saveEdit = () => {
    if (editing === null) return;
    save.mutate(
      { kind: meta.kind, content: editing },
      {
        onSuccess: () => {
          haptics.success();
          setEditing(null);
        },
        onError: (e) => Alert.alert('Could not save', messageFor(e)),
      },
    );
  };

  return (
    <>
      <Stack.Screen options={{ title: meta.title, headerLargeTitle: false }} />
      {content && isOwner && editing === null && !generate.isPending ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button icon="square.and.arrow.up" accessibilityLabel="Share" onPress={() => void Share.share({ title: meta.title, message: content })} />
          <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="More">
            <Stack.Toolbar.MenuAction icon="pencil" onPress={() => setEditing(content)}>
              Edit
            </Stack.Toolbar.MenuAction>
            <Stack.Toolbar.MenuAction icon="arrow.clockwise" onPress={regenerate}>
              Rewrite with AI
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        </Stack.Toolbar>
      ) : null}
      {editing !== null ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button onPress={() => setEditing(null)}>Cancel</Stack.Toolbar.Button>
          <Stack.Toolbar.Button variant="done" onPress={saveEdit} disabled={save.isPending}>
            Save
          </Stack.Toolbar.Button>
        </Stack.Toolbar>
      ) : null}

      {editing !== null ? (
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
          <TextInput
            value={editing}
            onChangeText={setEditing}
            multiline
            autoFocus
            textAlignVertical="top"
            style={[type.body, { flex: 1, color: colors.text, padding: space.gutter, paddingTop: 110 }]}
            accessibilityLabel={`${meta.title} text`}
          />
        </KeyboardAvoidingView>
      ) : (
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: space.gutter, paddingBottom: 80, gap: space.l }}>
          {generate.error && !needsKey ? <ErrorBanner message={messageFor(generate.error)} onRetry={run} /> : null}
          {needsKey ? (
            <Card>
              <EmptyState
                symbol="key.fill"
                title="Add your OpenAI key"
                message="Manifest writes documents with your own OpenAI key, so you only pay for what you use. It's stored encrypted."
                action="Add key"
                onAction={() => router.push('/account')}
              />
            </Card>
          ) : generate.isPending ? (
            <Generating title={meta.title} />
          ) : content ? (
            <>
              <View style={{ flexDirection: 'row', gap: space.s }}>
                <Pill label="AI draft" symbol="sparkles" tone="accent" />
                <Pill label="Review before sharing" />
              </View>
              <Card padding={space.xl}>
                <Markdown source={content} />
              </Card>
              <T variant="footnote" tone="tertiary" align="center">
                Drafts are a starting point, not legal, financial or investment advice.
              </T>
            </>
          ) : (
            <Card>
              <EmptyState
                symbol={meta.symbol}
                title={meta.title}
                message={`${meta.blurb} Manifest drafts it from your pitch in a minute or two.`}
                action={isOwner ? 'Generate' : undefined}
                onAction={run}
              />
            </Card>
          )}
        </ScrollView>
      )}
    </>
  );
}
