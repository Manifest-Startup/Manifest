import { BRIDGE_KNOWN_KEY, bridgeKnown, noteBridgeFromInstaller } from '../bridgeKnown';

describe('the bridge installer handing over to the app', () => {
  beforeEach(() => window.localStorage.clear());

  it('marks the bridge known from ?bridge=ready and cleans the URL', () => {
    window.history.replaceState(null, '', '/ideas?bridge=ready&x=1#top');
    noteBridgeFromInstaller();
    expect(bridgeKnown()).toBe(true);
    expect(window.localStorage.getItem(BRIDGE_KNOWN_KEY)).toBe('1');
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe('/ideas?x=1#top');
  });

  it('leaves everything alone without the installer', () => {
    window.history.replaceState(null, '', '/ideas');
    noteBridgeFromInstaller();
    expect(bridgeKnown()).toBe(false);
  });
});
