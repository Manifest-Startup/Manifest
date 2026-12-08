/**
 * The wire format of Manifest's live voice (`WS /api/voice-agent/live`, ADR 0013): Pipecat's
 * protobuf frames carrying RTVI messages and raw 16-bit PCM. Pipecat has no React Native
 * WebSocket client, so this is a port of the CLI's codec (mcp_server/src/manifest_cli/voice.py).
 *
 *   Frame { AudioRawFrame audio = 2; MessageFrame message = 4; ... }
 *   AudioRawFrame { bytes audio = 3; uint32 sample_rate = 4; uint32 num_channels = 5; }
 *   MessageFrame { string data = 1; }   // JSON
 */

export const IN_RATE = 16000;
export const OUT_RATE = 24000;
export const RTVI_VERSION = '2.3.0';

export type RTVIMessage = { label?: string; type: string; id?: string; data?: unknown };
export type Decoded = { kind: 'audio'; pcm: Uint8Array } | { kind: 'message'; message: RTVIMessage } | { kind: 'other' };

/** Close codes the server uses (backend/app/routes/voice_live_routes.py). */
export const CLOSE_REASONS: Record<number, 'signIn' | 'needsKey' | 'origin' | 'unavailable'> = {
  4401: 'signIn',
  4402: 'needsKey',
  4403: 'origin',
  4503: 'unavailable',
};

function varint(value: number): number[] {
  const out: number[] = [];
  let v = value >>> 0;
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return out;
}

function concat(parts: (number[] | Uint8Array)[]): Uint8Array {
  const length = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function field(number: number, payload: Uint8Array): Uint8Array {
  return concat([varint((number << 3) | 2), varint(payload.length), payload]);
}

function readVarint(data: Uint8Array, pos: number): [number, number] {
  let result = 0;
  let shift = 0;
  for (;;) {
    if (pos >= data.length) throw new Error('truncated varint');
    const byte = data[pos++];
    result += (byte & 0x7f) * 2 ** shift;
    if (!(byte & 0x80)) return [result, pos];
    shift += 7;
  }
}

function fields(data: Uint8Array): Map<number, Uint8Array | number> {
  const out = new Map<number, Uint8Array | number>();
  let pos = 0;
  while (pos < data.length) {
    const [key, next] = readVarint(data, pos);
    pos = next;
    const number = Math.floor(key / 8);
    const wire = key & 7;
    if (wire === 0) {
      const [value, after] = readVarint(data, pos);
      out.set(number, value);
      pos = after;
    } else if (wire === 2) {
      const [length, after] = readVarint(data, pos);
      out.set(number, data.subarray(after, after + length));
      pos = after + length;
    } else if (wire === 1) pos += 8;
    else if (wire === 5) pos += 4;
    else throw new Error('unsupported protobuf wire type');
  }
  return out;
}

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder();

export function encodeAudio(pcm: Uint8Array, sampleRate = IN_RATE): Uint8Array {
  const inner = concat([field(3, pcm), varint(4 << 3), varint(sampleRate), varint(5 << 3), varint(1)]);
  return field(2, inner);
}

export function encodeMessage(message: RTVIMessage): Uint8Array {
  return field(4, field(1, utf8.encode(JSON.stringify(message))));
}

export function decode(frame: Uint8Array): Decoded {
  try {
    const top = fields(frame);
    const audio = top.get(2);
    if (audio instanceof Uint8Array) {
      const pcm = fields(audio).get(3);
      return { kind: 'audio', pcm: pcm instanceof Uint8Array ? pcm : new Uint8Array() };
    }
    const message = top.get(4);
    if (message instanceof Uint8Array) {
      const raw = fields(message).get(1);
      if (raw instanceof Uint8Array) return { kind: 'message', message: JSON.parse(fromUtf8.decode(raw)) as RTVIMessage };
    }
  } catch {
    // A frame we can't read is skipped, never fatal.
  }
  return { kind: 'other' };
}

let counter = 0;
export function rtvi(type: string, data?: unknown): RTVIMessage {
  counter = (counter + 1) % 1_000_000;
  return { label: 'rtvi-ai', type, id: `m${Date.now().toString(36)}${counter}`, data };
}

/** Float samples (-1..1) at any rate → 16-bit little-endian PCM at `rate`, by linear interpolation. */
export function toPcm16(samples: Float32Array, fromRate: number, rate = IN_RATE): Uint8Array {
  const length = fromRate === rate ? samples.length : Math.floor((samples.length * rate) / fromRate);
  const out = new Uint8Array(length * 2);
  const view = new DataView(out.buffer);
  const step = fromRate / rate;
  for (let i = 0; i < length; i++) {
    const at = i * step;
    const left = Math.floor(at);
    const right = Math.min(left + 1, samples.length - 1);
    const value = samples[left] + (samples[right] - samples[left]) * (at - left);
    const clamped = Math.max(-1, Math.min(1, value));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  return out;
}

/** 16-bit little-endian PCM → float samples for playback. */
export function fromPcm16(pcm: Uint8Array): Float32Array<ArrayBuffer> {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const out = new Float32Array(Math.floor(pcm.byteLength / 2));
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 0x8000;
  return out;
}

/** Root-mean-square level of a chunk, 0..1, for the listening ring. */
export function levelOf(samples: Float32Array): number {
  let sum = 0;
  for (const s of samples) sum += s * s;
  return samples.length ? Math.min(1, Math.sqrt(sum / samples.length) * 3) : 0;
}
