import { parseAskFrame } from '../askManifest';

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
