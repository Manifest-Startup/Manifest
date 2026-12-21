import { useRouter } from 'expo-router';
import { ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { messageFor } from '@/core/api/errors';
import { CircleButton, Divider, ErrorBanner, Group, PressableScale, Row, Skeleton } from '@/design/components';
import { haptics } from '@/design/haptics';
import { radius, space, useColors } from '@/design/tokens';
import { T } from '@/design/typography';

import { useSetCap, useSpend } from './queries';
import { CAP_CHOICES, spendTone, usd } from './workspace';

/** This month's spend on Manifest's AI against the person's own cap, which they can change or pause. */
export function SpendScreen() {
  const router = useRouter();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const spend = useSpend();
  const setCap = useSetCap();
  const d = spend.data;
  const cap = d?.limits.monthlyVariableCapUsd ?? null;
  const tint = d ? { accent: colors.accent, warning: colors.warning, danger: colors.danger }[spendTone(d)] : colors.accent;
  const pct = Math.max(0, Math.min(100, d?.pctOfCap ?? 0));

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView contentContainerStyle={{ padding: space.gutter, paddingBottom: insets.bottom + 40, gap: space.xl }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <T variant="title2" accessibilityRole="header">
            Spend and limits
          </T>
          <CircleButton symbol="xmark" label="Close" size={36} onPress={() => router.back()} />
        </View>

        {spend.error ? <ErrorBanner message={messageFor(spend.error)} onRetry={() => void spend.refetch()} /> : null}
        {!d && spend.isPending ? <Skeleton height={120} /> : null}

        {d ? (
          <>
            <View
              accessible
              accessibilityLabel={`This month ${usd(d.spend.totalBillableUsd)}${cap != null ? ` of ${usd(cap)}` : ''}. ${d.limits.paused ? 'Paused.' : ''}`}
              style={{ backgroundColor: colors.surface, borderRadius: radius.card, borderCurve: 'continuous', padding: space.l, gap: space.m }}>
              <T variant="eyebrow" tone="secondary">
                This month
              </T>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
                <T variant="metric">{usd(d.spend.totalBillableUsd)}</T>
                {cap != null ? (
                  <T variant="subhead" tone="secondary">
                    of {usd(cap)}
                  </T>
                ) : null}
              </View>
              <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.fill, overflow: 'hidden' }}>
                <View style={{ width: `${pct}%`, height: 8, borderRadius: 4, backgroundColor: tint }} />
              </View>
              <T variant="footnote" tone={d.limits.paused ? 'danger' : 'secondary'}>
                {d.limits.paused
                  ? 'Paused. Manifest’s AI won’t run until you resume it.'
                  : d.remainingUsd != null
                    ? `${usd(d.remainingUsd)} left this month`
                    : 'No monthly limit set'}
              </T>
            </View>

            <Group header="Monthly limit" footer="Manifest stops AI work for the month once it reaches your limit. It runs on your own OpenAI key, so this caps what you pay OpenAI through Manifest.">
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, padding: space.l }}>
                {CAP_CHOICES.map((amount) => {
                  const selected = cap === amount;
                  return (
                    <PressableScale
                      key={amount}
                      accessibilityLabel={`$${amount} a month`}
                      accessibilityState={{ selected }}
                      disabled={setCap.isPending}
                      onPress={() => setCap.mutate({ monthlyUsd: amount }, { onSuccess: haptics.success })}
                      style={{ paddingHorizontal: space.l, paddingVertical: space.s, borderRadius: radius.pill, backgroundColor: selected ? colors.accent : colors.fill }}>
                      <T variant="subhead" weight="600" style={{ color: selected ? colors.onAccent : colors.text }}>
                        ${amount}
                      </T>
                    </PressableScale>
                  );
                })}
              </View>
              <Divider />
              <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.l, minHeight: 52 }}>
                <T variant="body" style={{ flex: 1 }}>
                  Pause Manifest’s AI
                </T>
                <Switch
                  value={d.limits.paused}
                  disabled={setCap.isPending}
                  onValueChange={(paused) => setCap.mutate({ paused }, { onSuccess: haptics.success })}
                  accessibilityLabel="Pause Manifest’s AI"
                />
              </View>
            </Group>

            {d.spend.byAgentKind.length > 0 ? (
              <Group header="By feature">
                {d.spend.byAgentKind.map((item, i) => (
                  <View key={item.label}>
                    {i > 0 ? <Divider inset={space.l} /> : null}
                    <Row title={item.label} value={usd(item.billableUsd)} chevron={false} />
                  </View>
                ))}
              </Group>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
