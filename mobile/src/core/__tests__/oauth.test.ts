import { createHash } from 'crypto';

import { APIError } from '../api/errors';
import { authorizeURL, codeFromCallback, formBody } from '../auth/oauth';
import { base64URL, createPKCE } from '../auth/pkce';

describe('PKCE', () => {
  it('derives an S256 challenge from a URL-safe verifier', async () => {
    const pkce = await createPKCE();
    expect(pkce.verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
    const expected = base64URL(createHash('sha256').update(pkce.verifier).digest('base64'));
    expect(pkce.challenge).toBe(expected);
    expect(pkce.state).not.toBe(pkce.verifier);
  });

  it('strips base64 padding and swaps URL-unsafe characters', () => {
    expect(base64URL('a+b/c==')).toBe('a-b_c');
  });
});

describe('OAuth callback', () => {
  const callback = 'com.manifeststartup.app:/oauth/callback';

  it('returns the code when the state matches', () => {
    expect(codeFromCallback(`${callback}?code=abc&state=s1`, 's1')).toBe('abc');
  });

  it('rejects a mismatched state', () => {
    expect(() => codeFromCallback(`${callback}?code=abc&state=evil`, 's1')).toThrow(APIError);
  });

  it('treats access_denied as a cancellation', () => {
    expect(() => codeFromCallback(`${callback}?error=access_denied&state=s1`, 's1')).toThrow(expect.objectContaining({ kind: 'cancelled' }));
  });

  it('builds an authorize URL with PKCE and the private-use redirect', () => {
    const url = authorizeURL('client', { verifier: 'v', challenge: 'ch', state: 'st' });
    expect(url).toContain('/api/oauth/authorize?');
    expect(url).toContain('code_challenge_method=S256');
    expect(url).toContain(`redirect_uri=${encodeURIComponent(callback)}`);
  });

  it('form-encodes reserved characters', () => {
    expect(formBody({ a: 'x y', b: 'p&q=r' })).toBe('a=x%20y&b=p%26q%3Dr');
  });
});
