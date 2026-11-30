import { useQuery } from '@tanstack/react-query';

import * as API from '@/core/api/operations';
import type { PortfolioItem } from '@/core/api/types';
import { keys } from '@/core/query/keys';

export const usePortfolio = () => useQuery({ queryKey: keys.portfolio, queryFn: API.portfolio });

export interface PortfolioTotals {
  cash: number;
  sweat: number;
  total: number;
  positions: number;
  /** Share of total value per position, largest first. */
  allocation: { item: PortfolioItem; share: number; value: number }[];
}

export function portfolioTotals(items: PortfolioItem[]): PortfolioTotals {
  const active = items.filter((i) => i.status !== 'withdrawn' && i.status !== 'rejected');
  const cash = active.reduce((sum, i) => sum + i.cashAmount, 0);
  const sweat = active.reduce((sum, i) => sum + i.sweatEquityValue, 0);
  const total = cash + sweat;
  const allocation = active
    .map((item) => {
      const value = item.cashAmount + item.sweatEquityValue;
      return { item, value, share: total > 0 ? value / total : 0 };
    })
    .sort((a, b) => b.value - a.value);
  return { cash, sweat, total, positions: active.length, allocation };
}
