import { buildSessionHeaders } from 'features/auth/session';
import { userVar } from 'features/core/apollo/localState';

import { interpretServerMessage, type LiveActivity, type LiveVoiceContext } from './liveVoice';
import { probeBridge, probeKnownBridge, runBridgeTurn } from './localAgent';

/**
 * Typed questions to the same agent that answers in voice (⌘K search, issue: one Manifest AI).
 *
 * With the person's OpenAI key the server runs Manifest's voice agent (same prompt, tools and
 * model; `POST /api/voice-agent/ask`). Without one that works, or signed out, like voice, the question goes to their own
 * agent through `manifest bridge` on this Mac. The conversation lives here, in the client.
 */

export type AskEvent =
  | { kind: 'text'; text: string }
  | { kind: 'activity'; activity: LiveActivity }
  | { kind: 'navigate'; path: string }
  | { kind: 'refresh' }
  | { kind: 'source'; source: AskSource };

/** Who answered: Manifest's agent, or the person's own agent on this Mac (named). */
export type AskSource = { via: 'manifest' } | { via: 'bridge'; agent: string };

export interface AskResult {
  source: AskSource;
  /** The conversation to send with the next question (server format; empty for the bridge). */
  messages: unknown[];
}

/** No key and no local agent: the person needs to add a key (or run the bridge). */
export class AskUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AskUnavailableError';
  }
}

/** The server can't answer: why, and the person's agent if one is connected to Manifest. */
interface AskAgent {
  ask: 'agent';
  agent?: string | null;
  signedOut?: boolean;
}

/** No OpenAI key and no local agent running: the app shows the "add your key" card. */
export class AskNeedsKeyError extends AskUnavailableError {
  constructor() {
    super('Add your OpenAI key to ask Manifest.');
    this.name = 'AskNeedsKeyError';
  }
}

export const ASK_ENDPOINT = '/api/voice-agent/ask';
const BRIDGE_PROBE_MS = 2500;

interface AskOptions {
  question: string;
  messages: unknown[];
  context: LiveVoiceContext;
  onEvent: (event: AskEvent) => void;
  signal?: AbortSignal;
  /** Skip the server (it said there is no key earlier in this conversation). */
  preferBridge?: boolean;
}

/** One `data:` frame from the server, mapped to an app event (or a terminal marker). */
export function parseAskFrame(
  frame: string,
): AskEvent | { kind: 'done'; messages: unknown[] } | { kind: 'error'; error: string; useAgent?: boolean } | null {
  const data = frame
    .split('\n')
    .filter(line => line.startsWith('data:'))
    .map(line => line.slice(5).trim())
    .join('\n');
  if (!data) return null;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(data) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (parsed.type === 'delta') return { kind: 'text', text: typeof parsed.text === 'string' ? parsed.text : '' };
  if (parsed.type === 'done') return { kind: 'done', messages: Array.isArray(parsed.messages) ? parsed.messages : [] };
  if (parsed.type === 'error') {
    return {
      kind: 'error',
      error: typeof parsed.error === 'string' ? parsed.error : "Manifest couldn't answer that.",
      ...(parsed.use_agent === true ? { useAgent: true } : {}),
    };
  }
  const action = interpretServerMessage(parsed);
  if (!action) return null;
  if (action.kind === 'navigate') return { kind: 'navigate', path: action.path };
  if (action.kind === 'refresh') return { kind: 'refresh' };
  if (action.kind === 'activity') return { kind: 'activity', activity: action.activity };
  return null;
}

async function askServer(options: AskOptions): Promise<AskResult | AskAgent> {
  const response = await fetch(ASK_ENDPOINT, {
    method: 'POST',
    headers: buildSessionHeaders({ 'Content-Type': 'application/json', Accept: 'text/event-stream' }),
    credentials: 'include',
    signal: options.signal,
    body: JSON.stringify({
      question: options.question,
      messages: options.messages,
      path: options.context.path,
      idea_id: options.context.ideaId ?? null,
      idea_title: options.context.ideaTitle ?? null,
    }),
  });
  if (response.status === 402) {
    const body = (await response.json().catch(() => ({}))) as { agent?: unknown };
    return { ask: 'agent', agent: typeof body.agent === 'string' ? body.agent : null };
  }
  if (response.status === 401) return { ask: 'agent', signedOut: true };
  if (!response.ok || !response.body) throw new Error(`ask failed: ${response.status}`);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffered = '';
  let messages: unknown[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    buffered += decoder.decode(value, { stream: !done });
    const frames = buffered.split(/\n\n/);
    buffered = done ? '' : frames.pop() || '';
    for (const frame of frames) {
      const event = parseAskFrame(frame);
      if (!event) continue;
      if (event.kind === 'done') messages = event.messages;
      else if (event.kind === 'error') {
        if (event.useAgent) return { ask: 'agent' };
        throw new Error(event.error);
      }
      else options.onEvent(event);
    }
    if (done) break;
  }
  return { source: { via: 'manifest' }, messages };
}

async function askBridge(options: AskOptions, why?: AskAgent): Promise<AskResult> {
  // Guests never have a bridge. Others are probed once voice setup has found one here, or
  // when their agent is connected to Manifest: it may well run on this computer.
  const bridge = userVar().isGuest
    ? null
    : why?.agent
      ? await probeBridge()
      : await probeKnownBridge(BRIDGE_PROBE_MS);
  if (!bridge && why?.signedOut) throw new AskUnavailableError('Sign in to ask Manifest.');
  if (!bridge && why?.agent) {
    throw new AskUnavailableError(
      `${why.agent} answers on your computer. Ask there, and allow Manifest to reach devices on your network if the browser asks.`,
    );
  }
  if (!bridge) throw new AskNeedsKeyError();
  options.onEvent({ kind: 'source', source: { via: 'bridge', agent: bridge.agent } });
  let said = false;
  let step = 0;
  let toolsRan = false;
  await runBridgeTurn(
    options.question,
    options.context,
    event => {
      if (event.kind === 'say' || event.kind === 'error') {
        options.onEvent({ kind: 'text', text: `${said ? ' ' : ''}${event.text}` });
        said = true;
      } else if (event.kind === 'navigate') {
        options.onEvent({ kind: 'navigate', path: event.text });
      } else if (event.kind === 'tool') {
        toolsRan = true;
        step += 1;
        options.onEvent({ kind: 'activity', activity: { id: `bridge-${step}`, label: event.text, status: 'done' } });
      }
    },
    options.signal,
  );
  if (toolsRan) options.onEvent({ kind: 'refresh' });
  return { source: { via: 'bridge', agent: bridge.agent }, messages: [] };
}

/** Ask one question; events stream through `onEvent`. */
export async function askManifest(options: AskOptions): Promise<AskResult> {
  if (!options.preferBridge) {
    const answered = await askServer(options);
    if (!('ask' in answered)) return answered;
    return askBridge(options, answered);
  }
  return askBridge(options);
}
