import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { TextInput } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { messageFor } from '@/core/api/errors';
import { Button, ErrorBanner } from '@/design/components';
import { haptics } from '@/design/haptics';
import { radius, space, useColors } from '@/design/tokens';
import { T, type } from '@/design/typography';

import { CANVAS_SECTIONS, useCanvas, useSaveCanvasSection } from './queries';

export function SectionEditorScreen() {
  const { id, section } = useLocalSearchParams<{ id: string; section: string }>();
  const router = useRouter();
  const colors = useColors();
  const canvas = useCanvas(id);
  const save = useSaveCanvasSection(id);
  const meta = CANVAS_SECTIONS.find((s) => s.name === section) ?? CANVAS_SECTIONS[0];
  const current = canvas.data?.find((s) => s.sectionName === section)?.content ?? '';
  const [text, setText] = useState(current);

  return (
    <KeyboardAwareScrollView bottomOffset={24} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.gutter, paddingTop: space.xxl, gap: space.m }}>
      <T variant="title2">{meta.title}</T>
      <T variant="subhead" tone="secondary">
        {meta.prompt}
      </T>
      {save.error ? <ErrorBanner message={messageFor(save.error)} /> : null}
      <TextInput
        value={text}
        onChangeText={setText}
        multiline
        autoFocus
        placeholder="Write in plain sentences or a bullet list."
        placeholderTextColor={colors.tertiaryText}
        textAlignVertical="top"
        accessibilityLabel={meta.title}
        style={[type.body, { minHeight: 220, color: colors.text, backgroundColor: colors.surface, borderRadius: radius.small, borderCurve: 'continuous', padding: space.l }]}
      />
      <Button
        title="Save"
        loading={save.isPending}
        disabled={text.trim() === current.trim()}
        onPress={() =>
          save.mutate(
            { section: meta.name, content: text.trim() },
            {
              onSuccess: () => {
                haptics.success();
                router.back();
              },
            },
          )
        }
      />
    </KeyboardAwareScrollView>
  );
}
