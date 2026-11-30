import { askManifest, AskNeedsKeyError, parseAskFrame } from '../askManifest';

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
  afterEach(() => jest.restoreAllMocks());

  it('opens what the agent shows, so "open it" works without an OpenAI key', async () => {
    const localAgent = await import('../localAgent');
    jest.spyOn(localAgent, 'probeBridge').mockResolvedValue({ agent: 'Claude Code' } as never);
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
});

describe('no OpenAI key and no local agent', () => {
  afterEach(() => jest.restoreAllMocks());

  it('asks for a key (the card), without mentioning a bridge that is not running', async () => {
    const localAgent = await import('../localAgent');
    jest.spyOn(localAgent, 'probeBridge').mockResolvedValue(null as never);
    global.fetch = jest.fn().mockResolvedValue({ status: 402, ok: false }) as never;
    const asked = askManifest({ question: 'hi', messages: [], context: { path: '/ideas' }, onEvent: () => {} });
    await expect(asked).rejects.toBeInstanceOf(AskNeedsKeyError);
    await expect(asked).rejects.toThrow(/^Add your OpenAI key to ask Manifest\.$/);
  });
});
