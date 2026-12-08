import { Stack, useLocalSearchParams } from 'expo-router';
import { Alert, RefreshControl, ScrollView, View } from 'react-native';

import { alertOnError, messageFor } from '@/core/api/errors';
import { useSession } from '@/core/auth/session';
import { Button, Card, EmptyState, ErrorBanner, Skeleton } from '@/design/components';
import { longDate, relativeTime } from '@/design/format';
import { haptics } from '@/design/haptics';
import { space, useColors } from '@/design/tokens';
import { T } from '@/design/typography';

import { useCreateVersion, useIdea, useRestoreVersion, useVersions } from './queries';

export function HistoryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const colors = useColors();
  const { user } = useSession();
  const idea = useIdea(id);
  const versions = useVersions(id);
  const snapshot = useCreateVersion(id);
  const restore = useRestoreVersion(id);
  const isOwner = idea.data?.userId === user?.userId;
  const list = [...(versions.data ?? [])].sort((a, b) => b.versionNumber - a.versionNumber);

  return (
    <>
      <Stack.Screen options={{ title: 'History' }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={versions.isRefetching} onRefresh={() => void versions.refetch()} />}
        contentContainerStyle={{ padding: space.gutter, paddingBottom: 80, gap: space.l }}>
        {isOwner ? (
          <Button
            title="Save a snapshot"
            symbol="camera.aperture"
            kind="secondary"
            loading={snapshot.isPending}
            onPress={() => snapshot.mutate(null, { onSuccess: haptics.success, onError: (e) => Alert.alert('Could not save', messageFor(e)) })}
          />
        ) : null}
        {versions.error ? <ErrorBanner message={messageFor(versions.error)} /> : null}
        {versions.isPending ? (
          <Skeleton height={80} />
        ) : list.length === 0 ? (
          <Card>
            <EmptyState symbol="clock.arrow.circlepath" title="No snapshots yet" message="Save one before a big change, so you can always come back to it." />
          </Card>
        ) : (
          <View style={{ gap: 0 }}>
            {list.map((v, index) => (
              <View key={v.versionId} style={{ flexDirection: 'row', gap: space.l }}>
                <View style={{ alignItems: 'center', width: 16 }}>
                  <View style={{ width: 12, height: 12, borderRadius: 6, marginTop: 22, backgroundColor: index === 0 ? colors.accent : colors.tertiaryText }} />
                  {index < list.length - 1 ? <View style={{ flex: 1, width: 2, backgroundColor: colors.hairline, marginTop: 4 }} /> : null}
                </View>
                <Card style={{ flex: 1, marginBottom: space.m, gap: 4 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <T variant="headline">Version {v.versionNumber}</T>
                    <T variant="footnote" tone="tertiary">
                      {relativeTime(v.createdAt)}
                    </T>
                  </View>
                  <T variant="subhead" tone="secondary">
                    {v.changeSummary ?? v.title ?? longDate(v.createdAt)}
                  </T>
                  {v.creatorName ? (
                    <T variant="caption" tone="tertiary">
                      by {v.creatorName}
                    </T>
                  ) : null}
                  {isOwner && index > 0 ? (
                    <Button
                      title="Restore"
                      kind="plain"
                      style={{ alignSelf: 'flex-start', minHeight: 32, paddingHorizontal: 0 }}
                      onPress={() =>
                        Alert.alert(`Restore version ${v.versionNumber}?`, 'The title and pitch go back to this snapshot. Save a snapshot first to keep the current one.', [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Restore', onPress: () => restore.mutate(v.versionId, { onSuccess: haptics.success, onError: alertOnError('Could not restore') }) },
                        ])
                      }
                    />
                  ) : null}
                </Card>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </>
  );
}
