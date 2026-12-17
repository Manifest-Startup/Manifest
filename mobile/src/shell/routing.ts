/**
 * What the web view does with each navigation (ADR 0030). Pure, so it is unit tested.
 *
 * - `web`: Manifest's own pages stay in the app.
 * - `sign-in`: the web app's "Continue with Open Media" runs in the system sign-in sheet,
 *   where passkeys work, and comes back through `/api/auth/app/*`.
 * - `external`: other websites and email open outside the app, never inside Manifest's frame.
 * - `block`: anything else (`javascript:`, `data:`, other apps' schemes) goes nowhere.
 */
export type Route = { kind: 'web' } | { kind: 'sign-in'; next: string } | { kind: 'external' } | { kind: 'block' };

const SIGN_IN_PATHS = new Set(['/api/auth/open-media/start']);

/** Schemes the web view handles itself: about:blank and blobs for downloads. */
const INLINE_SCHEMES = new Set(['about:', 'blob:']);

/** Schemes that may leave the app: websites and email. */
const EXTERNAL_SCHEMES = new Set(['http:', 'https:', 'mailto:']);

export function routeFor(rawURL: string, origin: string): Route {
  let url: URL;
  try {
    url = new URL(rawURL);
  } catch {
    return { kind: 'block' };
  }
  if (INLINE_SCHEMES.has(url.protocol)) return { kind: 'web' };
  if (url.origin !== new URL(origin).origin) {
    return EXTERNAL_SCHEMES.has(url.protocol) ? { kind: 'external' } : { kind: 'block' };
  }
  if (SIGN_IN_PATHS.has(url.pathname)) {
    return { kind: 'sign-in', next: safeNext(url.searchParams.get('next')) };
  }
  return { kind: 'web' };
}

/** A same-origin path to land on after signing in; the server checks it again. */
export function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return '/ideas';
  return raw.length > 512 ? '/ideas' : raw;
}

/** Reads the sign-in sheet's return URL: the code, or why there is none. */
export function codeFromReturn(returnURL: string, expectedState: string): { code: string } | { error: string } {
  const query = returnURL.includes('?') ? returnURL.slice(returnURL.indexOf('?') + 1).split('#')[0] : '';
  const params = new URLSearchParams(query);
  const error = params.get('error');
  if (error) return { error: error === 'access_denied' ? 'cancelled' : error };
  if (params.get('state') !== expectedState) return { error: 'state_mismatch' };
  const code = params.get('code');
  return code ? { code } : { error: 'no_code' };
}

/** The `application/x-www-form-urlencoded` body the web view posts to finish signing in. */
export function sessionBody(code: string, verifier: string, next: string): string {
  return new URLSearchParams({ code, code_verifier: verifier, next }).toString();
}
