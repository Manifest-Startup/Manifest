import * as WebBrowser from 'expo-web-browser';

import { config } from './config';
import { createPKCE } from './pkce';
import { codeFromReturn, sessionBody } from './routing';

/** What the web view loads to finish: a POST that sets its session cookie (ADR 0030). */
export interface SessionRequest {
  uri: string;
  method: 'POST';
  body: string;
  headers: Record<string, string>;
}

/**
 * Sign in with Open Media in the system sheet (passkeys, the person's saved browser session),
 * then hand the result to the web view. Returns null if the person cancelled.
 */
export async function signIn(next: string): Promise<SessionRequest | null> {
  const pkce = await createPKCE();
  const authorize = `${config.origin}/api/auth/app/authorize?${new URLSearchParams({
    state: pkce.state,
    code_challenge: pkce.challenge,
    code_challenge_method: 'S256',
  }).toString()}`;
  const result = await WebBrowser.openAuthSessionAsync(authorize, config.signedInURL, {
    preferEphemeralSession: false,
  });
  if (result.type !== 'success') return null;
  const outcome = codeFromReturn(result.url, pkce.state);
  if ('error' in outcome) {
    if (outcome.error === 'cancelled') return null;
    throw new Error("Signing in didn't finish. Try again.");
  }
  return {
    uri: `${config.origin}/api/auth/app/session`,
    method: 'POST',
    body: sessionBody(outcome.code, pkce.verifier, next),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  };
}
