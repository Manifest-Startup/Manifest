import * as SecureStore from 'expo-secure-store';

import { APIError } from '../api/errors';

/** OAuth tokens for this device. Access tokens last 24 h; refresh tokens rotate on use. */
export interface Credentials {
  accessToken: string;
  refreshToken: string | null;
  /** Epoch milliseconds. */
  expiresAt: number;
  /** Guest workspaces get a plain session token and cannot refresh. */
  isGuest: boolean;
}

const CREDENTIALS_KEY = 'manifest.credentials.v1';
const CLIENT_KEY = 'manifest.oauth-client.v1';
const EXPIRY_MARGIN_MS = 120_000;

const secureOptions: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export type Refresher = (refreshToken: string, clientId: string) => Promise<Credentials>;

/**
 * Owns the credentials (Keychain only) and coalesces concurrent refreshes, so a
 * burst of requests that all hit an expired token triggers exactly one refresh.
 */
export class TokenStore {
  private credentials: Credentials | null = null;
  private clientIdValue: string | null = null;
  private loaded = false;
  private refreshing: Promise<Credentials> | null = null;
  private refresher: Refresher | null = null;
  private listeners = new Set<() => void>();

  /** Wired by the OAuth module, which owns the token endpoint. */
  setRefresher(refresher: Refresher) {
    this.refresher = refresher;
  }

  async load(): Promise<Credentials | null> {
    if (this.loaded) return this.credentials;
    const [raw, clientId] = await Promise.all([
      SecureStore.getItemAsync(CREDENTIALS_KEY, secureOptions).catch(() => null),
      SecureStore.getItemAsync(CLIENT_KEY, secureOptions).catch(() => null),
    ]);
    this.credentials = parseCredentials(raw);
    this.clientIdValue = clientId;
    this.loaded = true;
    return this.credentials;
  }

  get current(): Credentials | null {
    return this.credentials;
  }

  get clientId(): string | null {
    return this.clientIdValue;
  }

  async store(next: Credentials | null): Promise<void> {
    this.credentials = next;
    this.loaded = true;
    if (next) {
      await SecureStore.setItemAsync(CREDENTIALS_KEY, JSON.stringify(next), secureOptions);
    } else {
      await SecureStore.deleteItemAsync(CREDENTIALS_KEY, secureOptions).catch(() => undefined);
    }
    this.listeners.forEach((listener) => listener());
  }

  async storeClientId(id: string | null): Promise<void> {
    this.clientIdValue = id;
    if (id) await SecureStore.setItemAsync(CLIENT_KEY, id, secureOptions);
    else await SecureStore.deleteItemAsync(CLIENT_KEY, secureOptions).catch(() => undefined);
  }

  /** Called whenever credentials change (sign-in, refresh, sign-out). */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** A usable access token, refreshing first when it is about to expire. */
  async validAccessToken(now = Date.now()): Promise<string | null> {
    const credentials = await this.load();
    if (!credentials) return null;
    if (credentials.expiresAt - now < EXPIRY_MARGIN_MS && credentials.refreshToken) {
      return (await this.refresh()).accessToken;
    }
    return credentials.accessToken;
  }

  /** Refresh once even if many callers ask at the same time. */
  refresh(): Promise<Credentials> {
    if (this.refreshing) return this.refreshing;
    const refreshToken = this.credentials?.refreshToken;
    const clientId = this.clientIdValue;
    if (!refreshToken || !clientId || !this.refresher) {
      return Promise.reject(new APIError('unauthorized'));
    }
    const refresher = this.refresher;
    this.refreshing = (async () => {
      try {
        const fresh = await refresher(refreshToken, clientId);
        await this.store(fresh);
        return fresh;
      } catch (error) {
        if (error instanceof APIError && error.kind === 'unauthorized') await this.store(null);
        throw error;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }
}

function parseCredentials(raw: string | null): Credentials | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<Credentials>;
    if (typeof value.accessToken !== 'string' || typeof value.expiresAt !== 'number') return null;
    return {
      accessToken: value.accessToken,
      refreshToken: typeof value.refreshToken === 'string' ? value.refreshToken : null,
      expiresAt: value.expiresAt,
      isGuest: value.isGuest === true,
    };
  } catch {
    return null;
  }
}

export const tokenStore = new TokenStore();
