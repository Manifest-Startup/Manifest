import { useRouter } from 'expo-router';
import { memo } from 'react';
import { View } from 'react-native';

import type { IdeaSummary } from '@/core/api/types';
import { Card, Icon, IdeaArt, PressableScale } from '@/design/components';
import { relativeTime } from '@/design/format';
import { plainText } from '@/design/markdown-parse';
import { space, useColors } from '@/design/tokens';
import { T } from '@/design/typography';

/** Four dots, one per generated document. */
function PlanDots({ count }: { count: number }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', gap: 4 }} accessibilityLabel={`${count} of 4 documents drafted`}>
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={{ width: 14, height: 4, borderRadius: 2, backgroundColor: i < count ? colors.accent : colors.fill }} />
      ))}
    </View>
  );
}

export const IdeaCard = memo(function IdeaCard({ idea }: { idea: IdeaSummary }) {
  const router = useRouter();
  const colors = useColors();
  const description = plainText(idea.description);
  return (
    <PressableScale
      onPress={() => router.push({ pathname: '/idea/[id]', params: { id: idea.ideaId } })}
      accessibilityLabel={`${idea.title}. ${idea.isPublished ? 'Published.' : ''}`}
      accessibilityHint="Opens the idea">
      <Card padding={space.l}>
        <View style={{ flexDirection: 'row', gap: space.l }}>
          <IdeaArt seed={idea.ideaId} size={60} />
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <T variant="headline" numberOfLines={1} style={{ flex: 1 }}>
                {idea.title}
              </T>
              {idea.isPublished ? <Icon name="globe" size={13} color={colors.success} /> : null}
            </View>
            <T variant="subhead" tone="secondary" numberOfLines={2}>
              {description || 'No description yet. Open it to add the pitch.'}
            </T>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
              <PlanDots count={idea.generatedAssetCount} />
              <T variant="caption" tone="tertiary">
                {relativeTime(idea.createdAt)}
              </T>
            </View>
          </View>
        </View>
      </Card>
    </PressableScale>
  );
});
