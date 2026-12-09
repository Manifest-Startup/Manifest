import { beforeEach, expect, test } from '@jest/globals';
import { ApolloClient, ApolloLink, gql, InMemoryCache, Observable } from '@apollo/client';

import { userVar } from '../localState';
import { clearPersistedCache, confirmCacheOwner, restorePersistedCache } from '../persistedCache';

const KEY = 'manifest.cache.v1';
const IDEAS = gql`
  query GetIdeasForTest {
    ideas {
      ideaId
      title
    }
  }
`;

function makeClient(answer = { ideas: [{ __typename: 'IdeaSummary', ideaId: 'a', title: 'From the server' }] }) {
  const requests: string[] = [];
  const link = new ApolloLink((operation) => {
    requests.push(operation.operationName ?? '');
    // Answers a moment later, as a server does.
    return new Observable((observer) => {
      const timer = setTimeout(() => {
        observer.next({ data: answer });
        observer.complete();
      }, 20);
      return () => clearTimeout(timer);
    });
  });
  const client = new ApolloClient({ link, cache: new InMemoryCache({ typePolicies: { IdeaSummary: { keyFields: ['ideaId'] } } }) });
  return { client, requests };
}

function saveSnapshot(userId: string, savedAt = Date.now()) {
  const data = {
    ROOT_QUERY: { __typename: 'Query', ideas: [{ __ref: 'IdeaSummary:{"ideaId":"a"}' }] },
    'IdeaSummary:{"ideaId":"a"}': { __typename: 'IdeaSummary', ideaId: 'a', title: 'Saved on this device' },
  };
  localStorage.setItem(KEY, JSON.stringify({ userId, isGuest: false, savedAt, data }));
}

beforeEach(() => {
  localStorage.clear();
  userVar({ isLoggedIn: false, authChecked: false, isGuest: false, userData: null });
});

test('a saved cache opens the workspace at once with the saved data', () => {
  saveSnapshot('user-1');
  const { client } = makeClient();
  restorePersistedCache(client);
  expect(userVar()).toMatchObject({ isLoggedIn: true, authChecked: true, userData: { userId: 'user-1' } });
  expect((client.readQuery({ query: IDEAS }) as { ideas: { title: string }[] } | null)?.ideas[0].title).toBe('Saved on this device');
});

test('the first run of each query after a restore still asks the server, later runs do not', async () => {
  saveSnapshot('user-1');
  const { client, requests } = makeClient();
  restorePersistedCache(client);
  const titlesUntil = (query: ReturnType<typeof client.watchQuery>, done: (titles: string[]) => boolean) =>
    new Promise<string[]>((resolve) => {
      const titles: string[] = [];
      const subscription = query.subscribe(({ data }) => {
        if (data) titles.push((data as { ideas: { title: string }[] }).ideas[0].title);
        if (done(titles)) {
          setTimeout(() => subscription.unsubscribe());
          resolve(titles);
        }
      });
    });
  const titles = await titlesUntil(client.watchQuery({ query: IDEAS, fetchPolicy: 'cache-first' }), (seen) => seen.includes('From the server'));
  expect(titles[0]).toBe('Saved on this device');
  expect(requests).toEqual(['GetIdeasForTest']);
  await titlesUntil(client.watchQuery({ query: IDEAS, fetchPolicy: 'cache-first' }), (seen) => seen.length > 0);
  expect(requests).toEqual(['GetIdeasForTest']);
});

test('an old snapshot is ignored', () => {
  saveSnapshot('user-1', Date.now() - 30 * 24 * 60 * 60 * 1000);
  const { client } = makeClient();
  restorePersistedCache(client);
  expect(userVar().isLoggedIn).toBe(false);
});

test('another account, or none, never keeps the saved copy', () => {
  saveSnapshot('user-1');
  const { client } = makeClient();
  restorePersistedCache(client);
  confirmCacheOwner(client, 'user-2');
  expect(localStorage.getItem(KEY)).toBeNull();

  saveSnapshot('user-1');
  confirmCacheOwner(client, undefined);
  expect(localStorage.getItem(KEY)).toBeNull();

  saveSnapshot('user-1');
  clearPersistedCache();
  expect(localStorage.getItem(KEY)).toBeNull();
});
