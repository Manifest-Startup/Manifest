import { LinearGradient } from 'expo-linear-gradient';
import { Stack, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { messageFor } from '@/core/api/errors';
import { Card, EmptyState, ErrorBanner, IdeaArt, Pill, PressableScale, SectionHeader, Skeleton } from '@/design/components';
import { currency, percent, relativeTime } from '@/design/format';
import { gradientFor, radius, space, useColors } from '@/design/tokens';
import { T } from '@/design/typography';

import { portfolioTotals, usePortfolio } from './queries';

export function PortfolioScreen() {
  const router = useRouter();
  const colors = useColors();
  const portfolio = usePortfolio();
  const totals = useMemo(() => portfolioTotals(portfolio.data ?? []), [portfolio.data]);
  const cashShare = totals.total > 0 ? totals.cash / totals.total : 0;

  return (
    <>
      <Stack.Screen options={{ title: 'Portfolio' }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={<RefreshControl refreshing={portfolio.isRefetching} onRefresh={() => void portfolio.refetch()} />}
        contentContainerStyle={{ padding: space.gutter, paddingBottom: 120, gap: space.xl }}>
        {portfolio.error ? <ErrorBanner message={messageFor(portfolio.error)} onRetry={() => void portfolio.refetch()} /> : null}

        <LinearGradient colors={['#1D1D1F', '#0A2540']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: radius.card, borderCurve: 'continuous', padding: space.xl, gap: space.l }}>
          <View style={{ gap: 2 }}>
            <T variant="eyebrow" tone="inverse" style={{ opacity: 0.6 }}>
              Total committed
            </T>
            {portfolio.isPending ? (
              <Skeleton width={180} height={44} style={{ opacity: 0.3 }} />
            ) : (
              <T variant="hero" tone="inverse" style={{ fontVariant: ['tabular-nums'] }} accessibilityLabel={`Total committed ${currency(totals.total)}`}>
                {currency(totals.total, true)}
              </T>
            )}
            <T variant="subhead" tone="inverse" style={{ opacity: 0.65 }}>
              across {totals.positions} position{totals.positions === 1 ? '' : 's'}
            </T>
          </View>
          <View style={{ height: 8, borderRadius: 4, flexDirection: 'row', overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.12)' }}>
            {totals.total > 0 ? (
              <>
                <View style={{ flex: cashShare, backgroundColor: '#2997FF' }} />
                <View style={{ flex: 1 - cashShare, backgroundColor: '#BF5AF2' }} />
              </>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', gap: space.xl }}>
            {[
              { label: 'Cash', value: totals.cash, color: '#2997FF' },
              { label: 'Sweat equity', value: totals.sweat, color: '#BF5AF2' },
            ].map((m) => (
              <View key={m.label} style={{ gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: m.color }} />
                  <T variant="footnote" tone="inverse" style={{ opacity: 0.65 }}>
                    {m.label}
                  </T>
                </View>
                <T variant="title3" tone="inverse" style={{ fontVariant: ['tabular-nums'] }}>
                  {currency(m.value, true)}
                </T>
              </View>
            ))}
          </View>
        </LinearGradient>

        <View>
          <SectionHeader title="Positions" />
          {portfolio.isPending ? (
            <Skeleton height={80} />
          ) : totals.allocation.length === 0 ? (
            <Card>
              <EmptyState symbol="chart.pie.fill" title="No positions yet" message="Back an idea with cash or your hours, and it shows up here with its share of your portfolio." />
            </Card>
          ) : (
            <View style={{ gap: space.m }}>
              {totals.allocation.map(({ item, share, value }) => (
                <PressableScale key={item.investmentId} onPress={() => router.push({ pathname: '/idea/[id]', params: { id: item.ideaId } })} accessibilityLabel={`${item.ideaTitle}, ${currency(value)}`}>
                  <Card style={{ gap: space.m }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}>
                      <IdeaArt seed={item.ideaId} size={44} rounded={12} />
                      <View style={{ flex: 1 }}>
                        <T variant="headline" numberOfLines={1}>
                          {item.ideaTitle}
                        </T>
                        <T variant="footnote" tone="secondary">
                          {percent(item.equityPercentage)} equity · {relativeTime(item.createdAt)}
                        </T>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        <T variant="headline" style={{ fontVariant: ['tabular-nums'] }}>
                          {currency(value, true)}
                        </T>
                        <Pill label={item.status} tone={item.status === 'accepted' || item.status === 'active' ? 'success' : 'neutral'} />
                      </View>
                    </View>
                    <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.fill, overflow: 'hidden' }}>
                      <View style={{ width: `${Math.round(share * 100)}%`, height: 4, backgroundColor: gradientFor(item.ideaId)[0] }} />
                    </View>
                  </Card>
                </PressableScale>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </>
  );
}
