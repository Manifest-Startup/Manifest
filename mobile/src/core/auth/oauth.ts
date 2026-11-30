import * as WebBrowser from 'expo-web-browser';

import { config } from '../config';
import { APIError } from '../api/errors';
import { createPKCE, type PKCE } from './pkce';
import { tokenStore, type Credentials } from './token-store';

/**
 * Native sign-in through Manifest's OAuth 2.1 server (RFC 8252: public client,
 * PKCE S256, private-use URI scheme). The web sheet handles "Continue with Open
 * Media", so the app never sees a password.
 */

interface TokenResponse {
  access_token: string;
  refresh_token?: string | null;
  expires_in?: number | null;
}

interface OAuthErrorBody {
  error?: string;
  error_description?: string;
}

export function formBody(form: Record<string, string>): string {
  return Object.entries(form)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
}

async function send(path: string, init: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${config.baseURL}${path}`, init);
  } catch {
    throw new APIError('offline');
  }
  const body = (await response.json().catch(() => ({}))) as OAuthErrorBody & Record<string, unknown>;
  if (!response.ok) {
    if (body.error === 'invalid_client') await tokenStore.storeClientId(null);
    if (body.error === 'invalid_grant' || body.error === 'invalid_client' || response.status === 401) {
      throw new APIError('unauthorized');
    }
    throw new APIError('server', body.error_description ?? `Sign-in failed (HTTP ${response.status}).`);
  }
  return body;
}

/** Stateless dynamic registration (RFC 7591); the signed client_id is cached for the install. */
export async function clientId(): Promise<string> {
  await tokenStore.load();
  const cached = tokenStore.clientId;
  if (cached) return cached;
  const body = (await send('/api/oauth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_name: `Manifest for ${config.deviceName}`,
      redirect_uris: [config.redirectURI],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  })) as { client_id?: string };
  if (!body.client_id) throw new APIError('server', 'Sign-in is unavailable right now.');
  await tokenStore.storeClientId(body.client_id);
  return body.client_id;
}

export function authorizeURL(id: string, pkce: PKCE): string {
  const query = formBody({
    client_id: id,
    redirect_uri: config.redirectURI,
    response_type: 'code',
    code_challenge: pkce.challenge,
    code_challenge_method: 'S256',
    scope: 'manifest',
    state: pkce.state,
  });
  return `${config.baseURL}/api/oauth/authorize?${query}`;
}

/** Reads the code from the callback, rejecting a mismatched state. */
export function codeFromCallback(callbackURL: string, expectedState: string): string {
  const queryStart = callbackURL.indexOf('?');
  const params = new URLSearchParams(queryStart >= 0 ? callbackURL.slice(queryStart + 1).split('#')[0] : '');
  const error = params.get('error');
  if (error) {
    if (error === 'access_denied') throw new APIError('cancelled');
    throw new APIError('server', params.get('error_description') ?? `Sign-in failed (${error}).`);
  }
  if (params.get('state') !== expectedState) {
    throw new APIError('server', 'Sign-in response did not match this request. Try again.');
  }
  const code = params.get('code');
  if (!code) throw new APIError('server', 'Sign-in did not return a code.');
  return code;
}

async function token(form: Record<string, string>): Promise<Credentials> {
  const body = (await send('/api/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: formBody(form),
  })) as TokenResponse;
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token ?? null,
    expiresAt: Date.now() + (body.expires_in ?? 86_400) * 1000,
    isGuest: false,
  };
}

export function refresh(refreshToken: string, id: string): Promise<Credentials> {
  return token({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: id });
}

tokenStore.setRefresher(refresh);

/** Runs the whole authorization-code flow in the system web sheet. */
export async function signInWithBrowser(): Promise<Credentials> {
  const id = await clientId();
  const pkce = await createPKCE();
  const result = await WebBrowser.openAuthSessionAsync(authorizeURL(id, pkce), config.redirectURI, {
    // Reuse the Safari session so people already signed in on the web skip the login step.
    preferEphemeralSession: false,
  });
  if (result.type !== 'success') throw new APIError('cancelled');
  const code = codeFromCallback(result.url, pkce.state);
  return token({
    grant_type: 'authorization_code',
    code,
    code_verifier: pkce.verifier,
    redirect_uri: config.redirectURI,
    client_id: id,
  });
}

export async function revoke(tokenValue: string, id: string | null): Promise<void> {
  try {
    await fetch(`${config.baseURL}/api/oauth/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ token: tokenValue, client_id: id ?? '' }),
    });
  } catch {
    // Best effort: the local session is cleared either way.
  }
}
