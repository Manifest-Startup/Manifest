import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { messageFor } from '@/core/api/errors';
import { Button, ErrorBanner } from '@/design/components';
import { haptics } from '@/design/haptics';
import { radius, space, useColors } from '@/design/tokens';
import { T, type } from '@/design/typography';

import { useCreateIdea, useIdea, useUpdateIdea } from './queries';

const TITLE_LIMIT = 120;

/** New idea, or edit the title and pitch of an existing one (`?id=`). */
export function IdeaEditorScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const colors = useColors();
  const existing = useIdea(id ?? '');
  const create = useCreateIdea();
  const update = useUpdateIdea(id ?? '');
  const isEditing = !!id;
  const original = isEditing ? existing.data : undefined;

  const [title, setTitle] = useState(original?.title ?? '');
  const [pitch, setPitch] = useState(original?.description ?? '');
  const mutation = isEditing ? update : create;
  const canSave = title.trim().length > 0 && !mutation.isPending;

  const field = {
    color: colors.text,
    backgroundColor: colors.surface,
    borderRadius: radius.small,
    borderCurve: 'continuous' as const,
    paddingHorizontal: space.l,
    paddingVertical: 14,
  };

  const submit = () => {
    const cleanTitle = title.trim();
    const cleanPitch = pitch.trim();
    if (isEditing) {
      update.mutate(
        { title: cleanTitle, description: cleanPitch },
        {
          onSuccess: () => {
            haptics.success();
            router.back();
          },
        },
      );
      return;
    }
    create.mutate(
      { title: cleanTitle, description: cleanPitch || null },
      {
        onSuccess: (idea) => {
          haptics.success();
          router.back();
          router.push({ pathname: '/idea/[id]', params: { id: idea.ideaId } });
        },
      },
    );
  };

  return (
    <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.gutter, paddingTop: space.xxl, gap: space.l }}>
      <View style={{ gap: 4 }}>
        <T variant="title2">{isEditing ? 'Edit pitch' : 'New idea'}</T>
        <T variant="subhead" tone="secondary">
          {isEditing ? 'Documents you generate next will use this version.' : 'A name and a few honest sentences are enough to start.'}
        </T>
      </View>
      {mutation.error ? <ErrorBanner message={messageFor(mutation.error)} /> : null}
      <View style={{ gap: 6 }}>
        <T variant="footnote" tone="secondary" weight="600">
          Name
        </T>
        <TextInput
          value={title}
          onChangeText={(v) => setTitle(v.slice(0, TITLE_LIMIT))}
          placeholder="Uber for dog walkers"
          placeholderTextColor={colors.tertiaryText}
          autoFocus={!isEditing}
          returnKeyType="next"
          accessibilityLabel="Idea name"
          style={[type.headline, field]}
        />
      </View>
      <View style={{ gap: 6 }}>
        <T variant="footnote" tone="secondary" weight="600">
          The pitch
        </T>
        <TextInput
          value={pitch}
          onChangeText={setPitch}
          placeholder="Who has the problem, why it hurts, and how you'd fix it."
          placeholderTextColor={colors.tertiaryText}
          multiline
          textAlignVertical="top"
          accessibilityLabel="Pitch"
          style={[type.body, field, { minHeight: 160 }]}
        />
      </View>
      <Button title={isEditing ? 'Save' : 'Create idea'} symbol={isEditing ? undefined : 'sparkles'} onPress={submit} disabled={!canSave} loading={mutation.isPending} />
    </KeyboardAwareScrollView>
  );
}
