import { field, graphql, onSignedOut } from '../api/client';
import { APIError } from '../api/errors';
import { tokenStore } from '../auth/token-store';

type FetchMock = jest.Mock<Promise<Partial<Response>>, [string, RequestInit]>;

const json = (status: number, body: unknown): Partial<Response> => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

describe('GraphQL client', () => {
  let fetchMock: FetchMock;

  beforeEach(async () => {
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    await tokenStore.store({ accessToken: 'old', refreshToken: 'r1', expiresAt: Date.now() + 3_600_000, isGuest: false });
    await tokenStore.storeClientId('client-1');
    tokenStore.setRefresher(async () => ({ accessToken: 'new', refreshToken: 'r2', expiresAt: Date.now() + 3_600_000, isGuest: false }));
  });

  it('sends the bearer token and returns the single root field', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: { me: { userId: 'u1' } } }));
    await expect(field('query Me { me { userId } }')).resolves.toEqual({ userId: 'u1' });
    const [, init] = fetchMock.mock.calls[0];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer old');
    expect((init.headers as Record<string, string>)['X-Requested-With']).toBe('ManifestApp');
  });

  it('refreshes once on 401 and retries with the new token', async () => {
    fetchMock.mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(200, { data: { ok: true } }));
    await expect(field('query Q { ok }')).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((fetchMock.mock.calls[1][1].headers as Record<string, string>).Authorization).toBe('Bearer new');
    expect(tokenStore.current?.refreshToken).toBe('r2');
  });

  it('signs out when the refresh is rejected', async () => {
    tokenStore.setRefresher(async () => {
      throw new APIError('unauthorized');
    });
    const listener = jest.fn();
    const off = onSignedOut(listener);
    fetchMock.mockResolvedValue(json(401, {}));
    await expect(graphql('query Q { ok }')).rejects.toMatchObject({ kind: 'unauthorized' });
    expect(listener).toHaveBeenCalled();
    expect(tokenStore.current).toBeNull();
    off();
  });

  it('keeps partial data when a nullable field fails', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: { a: 1, b: null }, errors: [{ message: 'b failed' }] }));
    await expect(graphql('query Q { a b }')).resolves.toEqual({ a: 1, b: null });
  });

  it('maps a missing OpenAI key to needsAIKey', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { data: null, errors: [{ message: 'Add your OpenAI API key first' }] }));
    await expect(graphql('mutation G { g }')).rejects.toMatchObject({ kind: 'needsAIKey' });
  });

  it('reports offline when the network fails', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
    await expect(graphql('query Q { ok }')).rejects.toMatchObject({ kind: 'offline' });
  });

  it('reports rate limiting', async () => {
    fetchMock.mockResolvedValueOnce(json(429, {}));
    await expect(graphql('query Q { ok }')).rejects.toMatchObject({ kind: 'rateLimited' });
  });
});

describe('TokenStore', () => {
  it('coalesces concurrent refreshes into one call', async () => {
    await tokenStore.store({ accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 10_000, isGuest: false });
    await tokenStore.storeClientId('c');
    let calls = 0;
    tokenStore.setRefresher(async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return { accessToken: 'b', refreshToken: 'r2', expiresAt: Date.now() + 3_600_000, isGuest: false };
    });
    const tokens = await Promise.all([tokenStore.validAccessToken(), tokenStore.validAccessToken(), tokenStore.validAccessToken()]);
    expect(tokens).toEqual(['b', 'b', 'b']);
    expect(calls).toBe(1);
  });

  it('does not refresh a guest token', async () => {
    await tokenStore.store({ accessToken: 'guest', refreshToken: null, expiresAt: Date.now() + 1000, isGuest: true });
    await expect(tokenStore.validAccessToken()).resolves.toBe('guest');
  });
});
