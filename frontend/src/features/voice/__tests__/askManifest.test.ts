import { userVar } from 'features/core/apollo/localState';

import { askManifest, AskNeedsKeyError, parseAskFrame } from '../askManifest';
import { BRIDGE_KNOWN_KEY } from '../localAgent';

describe('parseAskFrame', () => {
  it('maps text, activity, navigation and the end of a turn', () => {
    expect(parseAskFrame('data: {"type":"delta","text":"Hi"}')).toEqual({ kind: 'text', text: 'Hi' });
    expect(
      parseAskFrame(
        'data: {"type":"manifest.tool","phase":"finished","id":"c1","label":"List ideas","ok":true,"summary":"Done"}',
      ),
    ).toEqual({ kind: 'activity', activity: { id: 'c1', label: 'List ideas', status: 'done', summary: 'Done' } });
    expect(parseAskFrame('data: {"type":"manifest.navigate","path":"/messages"}')).toEqual({
      kind: 'navigate',
      path: '/messages',
    });
    expect(parseAskFrame('data: {"type":"manifest.changed","tool":"create_idea"}')).toEqual({ kind: 'refresh' });
    expect(parseAskFrame('data: {"type":"done","messages":[{"role":"user"}]}')).toEqual({
      kind: 'done',
      messages: [{ role: 'user' }],
    });
    expect(parseAskFrame('data: {"type":"error","error":"Nope"}')).toEqual({ kind: 'error', error: 'Nope' });
  });

  it('ignores junk and refuses paths that leave the app', () => {
    expect(parseAskFrame('')).toBeNull();
    expect(parseAskFrame('data: not json')).toBeNull();
    expect(parseAskFrame('data: {"type":"manifest.navigate","path":"https://evil.example"}')).toBeNull();
    expect(parseAskFrame('data: {"type":"manifest.navigate","path":"//evil.example"}')).toBeNull();
  });
});

describe('asking the agent on this Mac', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    window.localStorage.clear();
    userVar({ isLoggedIn: false, authChecked: false, isGuest: false, userData: null });
  });

  it('opens what the agent shows, so "open it" works without an OpenAI key', async () => {
    const localAgent = await import('../localAgent');
    jest.spyOn(localAgent, 'probeKnownBridge').mockResolvedValue({ agent: 'Claude Code' } as never);
    jest.spyOn(localAgent, 'runBridgeTurn').mockImplementation(async (_text, _context, onEvent) => {
      onEvent({ kind: 'navigate', text: '/ideas/a1/description' });
      onEvent({ kind: 'say', text: 'Here it is.' });
    });
    const events: unknown[] = [];
    await askManifest({
      question: 'open it',
      messages: [],
      context: { path: '/ideas', ideaId: 'a1' },
      onEvent: e => events.push(e),
      preferBridge: true,
    });
    expect(events).toEqual([
      { kind: 'source', source: { via: 'bridge', agent: 'Claude Code' } },
      { kind: 'navigate', path: '/ideas/a1/description' },
      { kind: 'text', text: 'Here it is.' },
    ]);
  });

  const noKeyServer = () =>
    jest.spyOn(global, 'fetch' as never).mockImplementation((async (url: string) => {
      if (url === '/api/voice-agent/ask') return { status: 402, ok: false } as Response;
      throw new Error(`unexpected request to ${url}`);
    }) as never);

  it('never reaches 127.0.0.1 when this browser has not set the bridge up', async () => {
    const fetchSpy = noKeyServer();
    await expect(
      askManifest({ question: 'hi', messages: [], context: { path: '/ideas' }, onEvent: () => undefined }),
    ).rejects.toThrow();
    expect(fetchSpy.mock.calls.map(call => call[0])).toEqual(['/api/voice-agent/ask']);
  });

  it('never probes for guests, even with a remembered bridge', async () => {
    window.localStorage.setItem(BRIDGE_KNOWN_KEY, '1');
    userVar({ isLoggedIn: true, authChecked: true, isGuest: true, userData: { userId: 'g1', email: 'g@guest.manifest' } });
    const fetchSpy = noKeyServer();
    await expect(
      askManifest({ question: 'hi', messages: [], context: { path: '/ideas' }, onEvent: () => undefined }),
    ).rejects.toThrow();
    expect(fetchSpy.mock.calls.map(call => call[0])).toEqual(['/api/voice-agent/ask']);
  });

  it('asks the bridge once voice setup has found it', async () => {
    window.localStorage.setItem(BRIDGE_KNOWN_KEY, '1');
    const fetchSpy = noKeyServer();
    await expect(
      askManifest({ question: 'hi', messages: [], context: { path: '/ideas' }, onEvent: () => undefined }),
    ).rejects.toThrow();
    expect(fetchSpy.mock.calls.map(call => call[0])).toEqual(
      expect.arrayContaining(['https://127.0.0.1:47823/health', 'http://127.0.0.1:47821/health']),
    );
  });
});

describe('no OpenAI key and no local agent', () => {
  afterEach(() => jest.restoreAllMocks());

  it('asks for a key (the card), without mentioning a bridge that is not running', async () => {
    const localAgent = await import('../localAgent');
    jest.spyOn(localAgent, 'probeKnownBridge').mockResolvedValue(null as never);
    global.fetch = jest.fn().mockResolvedValue({ status: 402, ok: false }) as never;
    const asked = askManifest({ question: 'hi', messages: [], context: { path: '/ideas' }, onEvent: () => {} });
    await expect(asked).rejects.toBeInstanceOf(AskNeedsKeyError);
    await expect(asked).rejects.toThrow(/^Add your OpenAI key to ask Manifest\.$/);
  });
});
