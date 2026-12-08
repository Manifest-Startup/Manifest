import { decode, encodeAudio, encodeMessage, fromPcm16, levelOf, rtvi, toPcm16 } from '../protocol';

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (value: string) => new Uint8Array(value.match(/../g)!.map((b) => parseInt(b, 16)));

// Bytes produced by the CLI's codec (mcp_server/src/manifest_cli/voice.py), which talks to the same server.
const CLI_AUDIO = '120b1a040100ff7f20807d2801';
const CLI_CLIENT_READY =
  '22570a557b226c6162656c223a2022727476692d6169222c202274797065223a2022636c69656e742d7265616479222c20226964223a202278222c202264617461223a207b2276657273696f6e223a2022322e332e30227d7d';

describe('voice protocol', () => {
  it('encodes audio exactly like the CLI', () => {
    expect(hex(encodeAudio(new Uint8Array([1, 0, 255, 127]), 16000))).toBe(CLI_AUDIO);
  });

  it('reads frames the CLI writes', () => {
    expect(decode(unhex(CLI_CLIENT_READY))).toEqual({
      kind: 'message',
      message: { label: 'rtvi-ai', type: 'client-ready', id: 'x', data: { version: '2.3.0' } },
    });
    expect(decode(unhex(CLI_AUDIO))).toEqual({ kind: 'audio', pcm: new Uint8Array([1, 0, 255, 127]) });
  });

  it('round-trips messages and ignores garbage', () => {
    const message = rtvi('send-text', { content: 'héllo' });
    expect(decode(encodeMessage(message))).toEqual({ kind: 'message', message });
    expect(decode(new Uint8Array([0xff]))).toEqual({ kind: 'other' });
  });

  it('converts and resamples microphone audio', () => {
    const pcm = toPcm16(new Float32Array([0, 0.5, -0.5, 1, -1, 2]), 16000);
    expect(Array.from(fromPcm16(pcm), (v) => Math.round(v * 100) / 100)).toEqual([0, 0.5, -0.5, 1, -1, 1]);
    expect(toPcm16(new Float32Array(480), 48000).length).toBe(160 * 2);
    expect(levelOf(new Float32Array([0, 0]))).toBe(0);
  });
});
