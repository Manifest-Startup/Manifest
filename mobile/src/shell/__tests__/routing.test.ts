import { codeFromReturn, routeFor, safeNext, sessionBody } from '../routing';

const ORIGIN = 'https://manifeststartup.com';

describe('what the web view does with a link', () => {
  it("keeps Manifest's own pages in the app", () => {
    expect(routeFor(`${ORIGIN}/ideas/abc/pitch-deck`, ORIGIN)).toEqual({ kind: 'web' });
    expect(routeFor('about:blank', ORIGIN)).toEqual({ kind: 'web' });
    expect(routeFor('blob:https://manifeststartup.com/123', ORIGIN)).toEqual({ kind: 'web' });
  });

  it('sends "Continue with Open Media" to the system sign-in sheet, keeping where to land', () => {
    expect(routeFor(`${ORIGIN}/api/auth/open-media/start?next=%2Fideas%2Fabc`, ORIGIN)).toEqual({
      kind: 'sign-in',
      next: '/ideas/abc',
    });
    expect(routeFor(`${ORIGIN}/api/auth/open-media/start`, ORIGIN)).toEqual({ kind: 'sign-in', next: '/ideas' });
  });

  it('opens every other site in the browser', () => {
    expect(routeFor('https://platform.openai.com/api-keys', ORIGIN)).toEqual({ kind: 'external' });
    expect(routeFor('https://manifeststartup.com.evil.test/x', ORIGIN)).toEqual({ kind: 'external' });
    expect(routeFor('mailto:hello@example.com', ORIGIN)).toEqual({ kind: 'external' });
  });

  it('blocks script, inline pages and other apps\' schemes', () => {
    expect(routeFor('javascript:alert(1)', ORIGIN)).toEqual({ kind: 'block' });
    expect(routeFor('data:text/html,<h1>hi</h1>', ORIGIN)).toEqual({ kind: 'block' });
    expect(routeFor('tel:+15555550100', ORIGIN)).toEqual({ kind: 'block' });
    expect(routeFor('intent://scan/#Intent;scheme=zxing;end', ORIGIN)).toEqual({ kind: 'block' });
    expect(routeFor('not a url', ORIGIN)).toEqual({ kind: 'block' });
  });

  it('never lands anywhere but a same-origin path', () => {
    expect(safeNext('//evil.test')).toBe('/ideas');
    expect(safeNext('https://evil.test')).toBe('/ideas');
    expect(safeNext('/\\evil')).toBe('/ideas');
    expect(safeNext('/account#ai-key')).toBe('/account#ai-key');
  });
});

describe('the sign-in sheet handing back', () => {
  it('returns the code only for this request', () => {
    expect(codeFromReturn('manifest://signed-in?code=c1&state=s1', 's1')).toEqual({ code: 'c1' });
    expect(codeFromReturn('manifest://signed-in?code=c1&state=other', 's1')).toEqual({ error: 'state_mismatch' });
    expect(codeFromReturn('manifest://signed-in?error=access_denied&state=s1', 's1')).toEqual({ error: 'cancelled' });
  });

  it('posts the code, verifier and destination to finish in the web view', () => {
    expect(new URLSearchParams(sessionBody('c1', 'v'.repeat(43), '/ideas')).get('code_verifier')).toBe('v'.repeat(43));
  });
});
