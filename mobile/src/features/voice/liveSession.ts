import { AudioBufferQueueSourceNode, AudioContext, AudioManager, AudioRecorder } from 'react-native-audio-api';

import { config } from '@/core/config';
import { tokenStore } from '@/core/auth/token-store';
import { microphoneInUse } from '@/design/sounds';

import { CLOSE_REASONS, decode, encodeAudio, encodeMessage, fromPcm16, IN_RATE, levelOf, OUT_RATE, rtvi, RTVI_VERSION, toPcm16, type RTVIMessage } from './protocol';

export type LiveState = 'connecting' | 'listening' | 'speaking' | 'ended';
export type LiveProblem = 'signIn' | 'needsKey' | 'micDenied' | 'unavailable' | 'network';

export interface LiveCallbacks {
  onState(state: LiveState): void;
  onLevel(level: number): void;
  /** What Manifest is saying, sentence by sentence. */
  onReply(text: string): void;
  /** What the person said, once a turn is final. */
  onHeard(text: string): void;
  /** Manifest changed something (an idea, a document): refresh what's on screen. */
  onChanged(): void;
  onProblem(problem: LiveProblem): void;
}

export interface LiveContext {
  path: string;
  ideaId?: string;
  ideaTitle?: string;
}

/**
 * One conversation with Manifest's voice agent over `WS /api/voice-agent/live` (ADR 0013):
 * the same server pipeline the web app uses, with the phone's microphone and speaker.
 * Apple's voice processing (echo cancellation) lets the person talk over the reply.
 */
export class LiveVoiceSession {
  private socket: WebSocket | null = null;
  private recorder: AudioRecorder | null = null;
  private context: AudioContext | null = null;
  private player: AudioBufferQueueSourceNode | null = null;
  private stopped = false;

  private holdsMicrophone = false;

  constructor(private readonly callbacks: LiveCallbacks) {}

  async start(where: LiveContext): Promise<void> {
    const token = await tokenStore.validAccessToken();
    if (!token) return this.fail('signIn');
    if ((await AudioManager.requestRecordingPermissions()) !== 'Granted') return this.fail('micDenied');
    microphoneInUse(true);
    this.holdsMicrophone = true;
    this.callbacks.onState('connecting');

    const params = new URLSearchParams({ path: where.path });
    if (where.ideaId) params.set('idea_id', where.ideaId);
    if (where.ideaTitle) params.set('idea_title', where.ideaTitle.slice(0, 200));
    const url = `${config.baseURL.replace(/^http/, 'ws')}/api/voice-agent/live?${params.toString()}`;

    // React Native's WebSocket takes headers as a third argument; the server reads the bearer token.
    const Socket = WebSocket as unknown as new (url: string, protocols: string[] | undefined, options: { headers: Record<string, string> }) => WebSocket;
    const socket = new Socket(url, undefined, { headers: { Authorization: `Bearer ${token}` } });
    socket.binaryType = 'arraybuffer';
    this.socket = socket;

    socket.onopen = () => this.send(rtvi('client-ready', { version: RTVI_VERSION, about: { library: 'manifest-ios' } }));
    socket.onmessage = (event) => {
      if (typeof event.data === 'string') return;
      const frame = decode(new Uint8Array(event.data as ArrayBuffer));
      if (frame.kind === 'audio') this.play(frame.pcm);
      else if (frame.kind === 'message') this.handle(frame.message);
    };
    socket.onerror = () => {
      if (!this.stopped) this.fail('network');
    };
    socket.onclose = (event) => {
      if (this.stopped) return;
      const reason = CLOSE_REASONS[event.code];
      if (reason === 'signIn' || reason === 'needsKey') this.fail(reason);
      else if (reason) this.fail('unavailable');
      else void this.stop();
    };
  }

  /** Ends the conversation and releases the microphone. Safe to call more than once. */
  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    if (this.holdsMicrophone) microphoneInUse(false);
    this.holdsMicrophone = false;
    try {
      this.socket?.close();
    } catch {
      // already closed
    }
    this.socket = null;
    this.recorder?.clearOnAudioReady();
    await this.recorder?.stop().catch(() => undefined);
    this.recorder = null;
    this.player = null;
    await this.context?.close().catch(() => undefined);
    this.context = null;
    this.callbacks.onLevel(0);
    this.callbacks.onState('ended');
  }

  private fail(problem: LiveProblem) {
    this.callbacks.onProblem(problem);
    void this.stop();
  }

  private send(message: RTVIMessage) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(encodeMessage(message));
  }

  private async startAudio() {
    AudioManager.setSystemOptions({
      ios: { category: 'playAndRecord', mode: 'voiceChat', options: ['defaultToSpeaker', 'allowBluetoothHFP'] },
    });
    const context = new AudioContext({ sampleRate: OUT_RATE });
    const player = context.createBufferQueueSource();
    player.connect(context.destination);
    player.start();
    this.context = context;
    this.player = player;

    const recorder = new AudioRecorder({ iosVoiceProcessing: true });
    recorder.onAudioReady({ sampleRate: IN_RATE, bufferLength: IN_RATE / 50, channelCount: 1 }, ({ buffer }) => {
      if (this.stopped || this.socket?.readyState !== WebSocket.OPEN) return;
      const samples = buffer.getChannelData(0);
      this.callbacks.onLevel(levelOf(samples));
      this.socket.send(encodeAudio(toPcm16(samples, buffer.sampleRate)));
    });
    this.recorder = recorder;
    const result = await recorder.start();
    if (result.status === 'error') this.fail('micDenied');
  }

  private play(pcm: Uint8Array) {
    const { context, player } = this;
    if (!context || !player || pcm.byteLength < 2) return;
    const samples = fromPcm16(pcm);
    const buffer = context.createBuffer(1, samples.length, OUT_RATE);
    buffer.copyToChannel(samples, 0);
    player.enqueueBuffer(buffer);
  }

  private handle(message: RTVIMessage) {
    const data = (message.data ?? {}) as Record<string, unknown>;
    switch (message.type) {
      case 'bot-ready':
        this.callbacks.onState('listening');
        void this.startAudio().catch(() => this.fail('micDenied'));
        break;
      case 'user-started-speaking':
        // The person talked over the reply: stop playing what's queued.
        this.player?.clearBuffers();
        this.callbacks.onState('listening');
        break;
      case 'bot-started-speaking':
        this.callbacks.onState('speaking');
        break;
      case 'bot-stopped-speaking':
        this.callbacks.onState('listening');
        break;
      case 'user-transcription':
        if (data.final && typeof data.text === 'string' && data.text.trim()) this.callbacks.onHeard(data.text.trim());
        break;
      case 'bot-output':
      case 'bot-transcription':
      case 'bot-tts-text':
        if (typeof data.text === 'string' && data.text.trim()) this.callbacks.onReply(data.text.trim());
        break;
      case 'server-message': {
        const kind = data.type;
        if (kind === 'manifest.changed') this.callbacks.onChanged();
        else if (kind === 'manifest.end') void this.stop();
        break;
      }
      case 'error': {
        const text = String(data.message ?? data.error ?? '');
        const code = Number(/Code: (\d+)/.exec(text)?.[1]);
        const reason = CLOSE_REASONS[code];
        if (reason === 'signIn' || reason === 'needsKey') this.fail(reason);
        else if (data.fatal) this.fail('unavailable');
        break;
      }
    }
  }
}
