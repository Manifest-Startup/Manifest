import { config } from '../config';
import { tokenStore } from '../auth/token-store';
import { APIError } from './errors';

export type Variables = Record<string, unknown>;

interface Envelope<T> {
  data?: T | null;
  errors?: { message: string }[];
}

interface RunOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

type SignedOutListener = () => void;
const signedOutListeners = new Set<SignedOutListener>();

/** The server says this session is over (refresh failed). The session layer listens. */
export function onSignedOut(listener: SignedOutListener): () => void {
  signedOutListeners.add(listener);
  return () => signedOutListeners.delete(listener);
}

function emitSignedOut() {
  signedOutListeners.forEach((listener) => listener());
}

const baseHeaders = {
  Accept: 'application/json',
  'Content-Type': 'application/json',
  // The edge Worker and backend treat this as an API client, not a browser form.
  'X-Requested-With': 'ManifestApp',
  'User-Agent': `Manifest-Mobile/${config.appVersion}`,
};

/** Runs a GraphQL operation and returns `data`. Refreshes once on 401. */
export async function graphql<T>(query: string, variables: Variables = {}, options: RunOptions = {}): Promise<T> {
  return perform<T>(query, variables, options, true);
}

/** Runs an operation with a single root field and returns that field. */
export async function field<T>(query: string, variables: Variables = {}, options: RunOptions = {}): Promise<T> {
  const data = await graphql<Record<string, T>>(query, variables, options);
  const keys = Object.keys(data ?? {});
  if (keys.length === 0) throw new APIError('server', 'Empty response.');
  return data[keys[0]];
}

async function perform<T>(query: string, variables: Variables, options: RunOptions, allowRetry: boolean): Promise<T> {
  const token = await tokenStore.validAccessToken().catch((error: unknown) => {
    if (error instanceof APIError && error.kind === 'unauthorized') emitSignedOut();
    throw error;
  });

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? config.requestTimeoutMs;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort();
  options.signal?.addEventListener('abort', forwardAbort);

  let response: Response;
  try {
    response = await fetch(config.graphQLURL, {
      method: 'POST',
      headers: token ? { ...baseHeaders, Authorization: `Bearer ${token}` } : baseHeaders,
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });
  } catch {
    if (timedOut) throw new APIError('timeout');
    if (options.signal?.aborted) throw new APIError('cancelled');
    throw new APIError('offline');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', forwardAbort);
  }

  if (response.status === 401) return retryAfterRefresh<T>(query, variables, options, allowRetry);
  if (response.status === 429) throw new APIError('rateLimited');
  if (!response.ok && response.status !== 400) {
    throw new APIError('server', `Manifest is having trouble right now (HTTP ${response.status}).`);
  }

  let envelope: Envelope<T>;
  try {
    envelope = (await response.json()) as Envelope<T>;
  } catch {
    throw new APIError('server', "Manifest sent something this version can't read. Update the app.");
  }

  const message = envelope.errors?.[0]?.message;
  if (message) {
    const error = APIError.fromMessage(message);
    if (error.kind === 'unauthorized') return retryAfterRefresh<T>(query, variables, options, allowRetry);
    // A nullable field can fail while the rest succeeds; keep the useful part.
    if (envelope.data) return envelope.data;
    throw error;
  }
  if (!envelope.data) throw new APIError('server', 'Empty response.');
  return envelope.data;
}

async function retryAfterRefresh<T>(
  query: string,
  variables: Variables,
  options: RunOptions,
  allowRetry: boolean,
): Promise<T> {
  if (!allowRetry || !tokenStore.current?.refreshToken) {
    emitSignedOut();
    throw new APIError('unauthorized');
  }
  try {
    await tokenStore.refresh();
  } catch {
    emitSignedOut();
    throw new APIError('unauthorized');
  }
  return perform<T>(query, variables, options, false);
}
