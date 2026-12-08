import AsyncStorage from '@react-native-async-storage/async-storage';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { QueryClient } from '@tanstack/react-query';

import { config } from '../config';
import { isAPIError } from '../api/errors';

/**
 * Server state lives in TanStack Query. The cache is persisted so every tab
 * paints instantly on launch (stale-while-revalidate), then refreshes.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 1000 * 60 * 60 * 24,
      retry: (failureCount, error) => {
        if (isAPIError(error) && ['unauthorized', 'needsAIKey', 'cancelled', 'rateLimited'].includes(error.kind)) {
          return false;
        }
        return failureCount < 2;
      },
      refetchOnWindowFocus: true,
    },
    mutations: { retry: false },
  },
});

export const persister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: 'manifest.query-cache.v1',
  throttleTime: 1500,
});

/** Persist only queries marked safe for disk; secrets and sessions stay in memory. */
export const persistOptions = {
  persister,
  maxAge: 1000 * 60 * 60 * 24 * 7,
  buster: config.appVersion,
  dehydrateOptions: {
    shouldDehydrateQuery: (query: { state: { status: string }; meta?: Record<string, unknown> }) =>
      query.state.status === 'success' && query.meta?.persist !== false,
  },
};

export async function clearQueryCache(): Promise<void> {
  // Stop in-flight requests first, so a late response can't refill the cache for the next account.
  await queryClient.cancelQueries();
  queryClient.clear();
  await persister.removeClient();
}
