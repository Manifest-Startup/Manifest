import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { useApolloClient } from '@apollo/client/react';
import { useLocation, useNavigate } from 'react-router-dom';

import { createLogger } from '../core/logError';
import { INITIAL_LIVE_VOICE_STATE, liveVoiceReducer } from './liveVoice';
import {
  browserSpeechAvailable,
  createBridgeSpeaker,
  createSilentSpeaker,
  isBargeIn,
  isEcho,
  NATURAL_VOICE_MISSING_NOTE,
  bridgeNotReadyMessage,
  naturalVoiceMissing,
  probeBridge,
  runBridgeTurn,
  startRecognition,
  VOICE_SETUP_COMMAND,
  voiceAudioContext,
  warmBridgeSpeech,
  type BridgeMemory,
  type RecognitionHandle,
  type Speaker,
} from './localAgent';
import { recallForVoice } from './voiceMemory';
import {
  setToneReading,
  startProsodyMeter,
  TONE_NOTICE,
  toneCommand,
  toneReadingEnabled,
  type ProsodyMeter,
  type ToneCue,
} from './voiceProsody';
import { contextFromPath, withIdeaTitle, type LiveVoiceLevels, type PipecatVoiceSessionApi } from './usePipecatVoiceSession';

const log = createLogger('useLocalAgentVoiceSession');

/** Send the question this long after the last final words (the person may go on). */
export const FINAL_SETTLE_MS = 350;
/** …or after the words in progress stop changing this long (faster than waiting for final). */
export const INTERIM_SETTLE_MS = 700;
/** No words yet after this long: say a short "one moment" (pre-made, so it's instant). */
export const NUDGE_AFTER_MS = 2000;
/** Said while a slow answer is on its way; varied so it doesn't sound like a machine. */
/** Below this a tone cue is too weak to pass on (measured: an early baseline misread a calm turn at 0.22). */
export const MIN_TONE_CONFIDENCE = 0.3;
export const HOLD_ON = ['One moment.', 'Let me think.', 'Hang on, looking.', 'Give me a second.'];
/** The first question waits at most this long for what Manifest remembers. */
export const MEMORY_WAIT_MS = 1200;
/** While the natural voice is still loading, look again this often (and switch to it). */
/** For this long after it stops talking, words that repeat what it said are its own echo. */
export const ECHO_TAIL_MS = 1500;

/** The mic with the browser's echo cancellation, so the voice playing here isn't heard. */
async function echoCancelledMic(): Promise<MediaStream | null> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch {
    return null; // recognition opens the mic itself; the word filter still drops echo
  }
}

/**
 * Voice with no OpenAI key, built to feel instant: the browser hears (streaming recognition)
 * and speaks (its own voice starts in milliseconds), and the person's own agent (Claude
 * Code, Codex, via `manifest bridge`) answers sentence by sentence.
 *
 * - The question goes out as soon as the person pauses, not after the browser's slower
 *   "final" result.
 * - The mic stays open while it talks, so the person can talk over it: their words stop
 *   the voice and the agent's answer (the bridge interrupts it) and become the next
 *   question. Its own voice coming back through the speakers is told apart and ignored.
 * - Tapping the orb (or Space) also stops it mid-sentence.
 */
export function useLocalAgentVoiceSession(): PipecatVoiceSessionApi {
  const location = useLocation();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const apollo = useApolloClient();
  const [state, dispatch] = useReducer(liveVoiceReducer, INITIAL_LIVE_VOICE_STATE);
  const levelsRef = useRef<LiveVoiceLevels>({ mic: 0, bot: 0 });
  const context = useMemo(() => contextFromPath(location.pathname), [location.pathname]);
  const contextRef = useRef(context);
  contextRef.current = context;

  const recognitionRef = useRef<RecognitionHandle | null>(null);
  const speakerRef = useRef<Speaker | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mutedRef = useRef(false);
  const activeRef = useRef(false);
  const turnRef = useRef(0); // the current turn; answers of older ones are dropped
  const freshRef = useRef(false); // the next turn follows Start over
  const heardRef = useRef({ final: '', interim: '' });
  const settleRef = useRef<number | null>(null);
  const decayRef = useRef<number | null>(null);
  const naturalRef = useRef(false); // the bridge speaks in the natural voice
  const micRef = useRef<MediaStream | null>(null);
  const quietSinceRef = useRef(0); // when it last stopped talking
  const warmedRef = useRef(false); // woke the voice for this question already
  const agentRef = useRef<string | null>(null); // the bridge's agent, named in the saved conversation
  // What Manifest remembers (ADR 0021), sent with the first question about each idea.
  const memoryRef = useRef<{ key: string | null; items: Promise<BridgeMemory[]>; sent: boolean }>({
    key: null,
    items: Promise.resolve([]),
    sent: true,
  });

  /** Fetch what's remembered for this idea once (also called early, while the mic opens). */
  const memoryFor = useCallback(
    (ideaId: string | null | undefined) => {
      const key = ideaId ?? '';
      if (memoryRef.current.key !== key) {
        memoryRef.current = { key, items: recallForVoice(apollo, ideaId), sent: false };
      }
      return memoryRef.current;
    },
    [apollo],
  );
  // Opt-in: read the tone of voice on this device (pitch, loudness, pace), never sent as audio.
  const toneOnRef = useRef(toneReadingEnabled());
  const meterRef = useRef<ProsodyMeter | null>(null);

  const clearSettle = () => {
    if (settleRef.current !== null) window.clearTimeout(settleRef.current);
    settleRef.current = null;
  };

  /** Stop talking and stop the agent's answer in progress. */
  const interrupt = useCallback(() => {
    turnRef.current += 1;
    abortRef.current?.abort(); // the bridge interrupts the agent when the turn hangs up
    abortRef.current = null;
    speakerRef.current?.cancel();
  }, []);

  const turn = useCallback(
    async (text: string, tone: ToneCue | null = null) => {
      const trimmed = text.trim();
      if (!trimmed || !activeRef.current) return;
      interrupt(); // a new question replaces an answer still coming
      const id = turnRef.current;
      const controller = new AbortController();
      abortRef.current = controller;
      dispatch({ type: 'userInput', text: trimmed, final: true });
      dispatch({ type: 'userStopped' });
      let usedTools = false;
      let spoke = false;
      let step = 0;
      const current = () => id === turnRef.current && activeRef.current;
      const nudge = window.setTimeout(() => {
        if (!spoke && current()) speakerRef.current?.say(HOLD_ON[id % HOLD_ON.length]); // varied, like a person
      }, NUDGE_AFTER_MS);
      const remembered = memoryFor(contextRef.current.ideaId);
      let memory: BridgeMemory[] | undefined;
      if (!remembered.sent) {
        remembered.sent = true;
        memory = await Promise.race([
          remembered.items,
          new Promise<BridgeMemory[]>(resolve => window.setTimeout(() => resolve([]), MEMORY_WAIT_MS)),
        ]);
        if (!current()) {
          window.clearTimeout(nudge);
          return;
        }
      }
      try {
        const fresh = freshRef.current;
        freshRef.current = false;
        await runBridgeTurn(
          trimmed,
          { ...withIdeaTitle(contextRef.current, apollo.cache), ...(fresh ? { fresh } : {}) },
          event => {
            if (!current()) return;
            if (event.kind === 'say' || event.kind === 'error') {
              spoke = true;
              const said = event.kind === 'error' ? 'Something went wrong. The details are in the bridge log.' : event.text;
              dispatch({ type: 'botOutput', text: event.kind === 'error' ? event.text : said });
              speakerRef.current?.say(said);
            } else if (event.kind === 'navigate') {
              navigateRef.current(event.text);
            } else if (event.kind === 'tool') {
              if (!spoke && !usedTools) {
                // A tool takes a while: say so at once instead of leaving silence.
                window.clearTimeout(nudge);
                spoke = true;
                speakerRef.current?.say(HOLD_ON[id % HOLD_ON.length]);
              }
              usedTools = true;
              step += 1;
              dispatch({ type: 'tool', activity: { id: `local-${id}-${step}`, label: event.text, status: 'done' } });
            }
          },
          controller.signal,
          memory,
          tone,
        );
      } catch (error) {
        if (!controller.signal.aborted && current()) {
          log.warn('bridge turn failed', error);
          dispatch({
            type: 'error',
            error: {
              kind: 'unavailable',
              message: `Lost the connection to your agent on this Mac. Set it up again: ${VOICE_SETUP_COMMAND}`,
            },
          });
        }
      } finally {
        window.clearTimeout(nudge);
        if (abortRef.current === controller) abortRef.current = null;
      }
      if (current() && !speakerRef.current?.speaking) dispatch({ type: 'botStopped' });
      if (usedTools) {
        window.dispatchEvent(new Event('manifest:vault-sync-now'));
        void apollo.refetchQueries({ include: 'active' }).catch(() => undefined);
      }
    },
    [apollo, interrupt, memoryFor],
  );

  /** The person paused: send what they said (and let the browser forget its pending copy). */
  const commit = useCallback(() => {
    clearSettle();
    const { final, interim } = heardRef.current;
    heardRef.current = { final: '', interim: '' };
    const text = `${final} ${interim}`.trim();
    warmedRef.current = false;
    if (interim) recognitionRef.current?.restart(); // its "final" for these words would repeat them
    const wantsTone = text ? toneCommand(text) : null;
    if (wantsTone !== null) {
      // "Stop reading my tone" / "read my tone again": handled here, never sent to the agent.
      setToneReading(wantsTone);
      toneOnRef.current = wantsTone;
      meterRef.current?.stop();
      meterRef.current = wantsTone && micRef.current ? startProsodyMeter(micRef.current) : null;
      dispatch({ type: 'userInput', text, final: true });
      const said = wantsTone ? "Okay, I'll follow your tone again." : "Okay, I've stopped reading your tone.";
      dispatch({ type: 'botOutput', text: said });
      speakerRef.current?.say(said);
      return;
    }
    // How it was said, compared with how this person sounded earlier (opt-in, on this device).
    const cue = text ? (meterRef.current?.take(text.split(/\s+/).length) ?? null) : null;
    // A turn that sounds like their usual self, or a weak reading (an early baseline), adds
    // nothing: send no cue, so no extra tokens (the bridge drops these too).
    const tone = cue && cue.label !== 'steady' && cue.confidence >= MIN_TONE_CONFIDENCE ? cue : null;
    if (text) void turn(text, tone);
  }, [turn]);

  const onHeard = useCallback(
    (text: string, final: boolean) => {
      if (!activeRef.current || mutedRef.current) return;
      const speaker = speakerRef.current;
      if (speaker?.speaking) {
        if (!isBargeIn(text, speaker.recent)) return; // its own voice through the speakers
        interrupt();
      } else if (speaker && Date.now() - quietSinceRef.current < ECHO_TAIL_MS && isEcho(text, speaker.recent)) {
        return; // the late tail of its own voice
      }
      if (naturalRef.current && !warmedRef.current) {
        warmedRef.current = true;
        warmBridgeSpeech(); // page the voice in while they're still talking
      }
      const heard = heardRef.current;
      if (!heard.final && !heard.interim) meterRef.current?.begin(); // a new turn starts
      if (final) heardRef.current = { final: `${heard.final} ${text}`.trim(), interim: '' };
      else heardRef.current = { ...heard, interim: text };
      levelsRef.current.mic = 0.7;
      dispatch({ type: 'userStarted' });
      dispatch({ type: 'userInput', text: `${heardRef.current.final} ${heardRef.current.interim}`.trim(), final: false });
      clearSettle();
      settleRef.current = window.setTimeout(commit, final ? FINAL_SETTLE_MS : INTERIM_SETTLE_MS);
    },
    [commit, interrupt],
  );

  const end = useCallback(async () => {
    activeRef.current = false;
    clearSettle();
    interrupt();
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    meterRef.current?.stop();
    meterRef.current = null;
    micRef.current?.getTracks().forEach(track => track.stop());
    micRef.current = null;
    speakerRef.current = null;
    if (decayRef.current !== null) window.clearInterval(decayRef.current);
    decayRef.current = null;
    levelsRef.current = { mic: 0, bot: 0 };
    dispatch({ type: 'disconnected' });
  }, [interrupt]);

  const start = useCallback(async () => {
    if (activeRef.current) return;
    dispatch({ type: 'connecting' });
    if (!browserSpeechAvailable()) {
      dispatch({
        type: 'error',
        error: { kind: 'unavailable', message: "This browser can't listen. Use Chrome, Edge or Safari, or type instead." },
      });
      return;
    }
    const bridge = await probeBridge();
    if (!bridge) {
      dispatch({
        type: 'error',
        error: { kind: 'setup', message: `Connect Claude Code or Codex on this Mac once: ${VOICE_SETUP_COMMAND}` },
      });
      return;
    }
    const notReady = bridgeNotReadyMessage(bridge);
    if (notReady) {
      // The bridge runs but its agent can't answer (issue #132): say what to do, don't fail later.
      dispatch({ type: 'error', error: { kind: 'setup', message: notReady } });
      return;
    }
    activeRef.current = true;
    agentRef.current = bridge.agent ?? 'Your agent';
    memoryRef.current = { key: null, items: Promise.resolve([]), sent: true }; // a new conversation
    memoryFor(contextRef.current.ideaId); // fetched while the mic opens
    if (bridge.warning) {
      // It can talk, but can't reach Manifest's tools: say so up front, with the fix.
      dispatch({
        type: 'tool',
        activity: { id: 'bridge-warning', label: `${bridge.warning.message} ${bridge.warning.fix}`, status: 'failed' },
      });
    }
    let preloaded = false;
    const onSpeaking = (speaking: boolean) => {
      if (!speaking && !preloaded) {
        // Once the first answer is over and the voice is idle, make the "one moment" lines,
        // so later they play instantly without competing with a real answer for the voice.
        preloaded = true;
        speakerRef.current?.preload?.(HOLD_ON);
      }
      if (!speaking) quietSinceRef.current = Date.now();
      levelsRef.current.bot = speaking ? 0.6 : 0;
      dispatch({ type: speaking ? 'botStarted' : 'botStopped' });
    };
    // Always the natural voice (Kokoro on this Mac's GPU, or Cartesia with a key), never the
    // browser's flat one. While it is still loading, the first answers wait for it. If this
    // Mac can't run it at all, answers show as words, and the person is told how to fix it.
    const canPlay = voiceAudioContext() !== null;
    const missing = naturalVoiceMissing(bridge.speechStatus);
    naturalRef.current =
      canPlay && !missing && (Boolean(bridge.speech) || (bridge.speechStatus ?? 'off') !== 'off');
    speakerRef.current = naturalRef.current ? createBridgeSpeaker(onSpeaking) : createSilentSpeaker();

    if (!naturalRef.current) {
      dispatch({
        type: 'tool',
        activity: {
          id: 'natural-voice-missing',
          label: canPlay
            ? NATURAL_VOICE_MISSING_NOTE
            : "This browser can't play the natural voice, so answers appear as text. Try Safari or Chrome.",
          status: 'failed',
        },
      });
    }
    decayRef.current = window.setInterval(() => {
      const levels = levelsRef.current;
      const speaker = speakerRef.current;
      const loud = speaker?.level?.();
      levels.bot = !speaker?.speaking ? 0 : loud !== undefined ? loud : Math.max(0.3, levels.bot * 0.85);
      levels.mic = mutedRef.current ? 0 : Math.max(0.12, levels.mic * 0.85);
    }, 50);
    micRef.current = await echoCancelledMic();
    if (toneOnRef.current && micRef.current) {
      meterRef.current = startProsodyMeter(micRef.current);
      // Say it's on, once, when it starts: no button, the person turns it off by saying so.
      if (meterRef.current) dispatch({ type: 'tool', activity: { id: 'tone-reading', label: TONE_NOTICE, status: 'done' } });
    }
    recognitionRef.current = startRecognition(
      {
        onText: onHeard,
        onError: message => dispatch({ type: 'error', error: { kind: 'microphone', message } }),
      },
      micRef.current?.getAudioTracks()[0] ?? null,
    );
    if (!recognitionRef.current) {
      void end();
      dispatch({ type: 'error', error: { kind: 'microphone', message: 'Allow microphone access to talk.' } });
      return;
    }
    // No spoken greeting: it listens at once, like a phone call that's already connected.
    dispatch({ type: 'ready' });
  }, [end, memoryFor, onHeard]);

  const toggleMute = useCallback(() => {
    const muted = !mutedRef.current;
    mutedRef.current = muted;
    if (muted) {
      clearSettle();
      heardRef.current = { final: '', interim: '' };
      recognitionRef.current?.pause();
      levelsRef.current.mic = 0;
    } else recognitionRef.current?.resume();
    dispatch({ type: 'muted', muted });
  }, []);

  const sendText = useCallback((text: string) => turn(text), [turn]);

  /** Start over: a clean screen, and the agent drops the request it was stuck on. */
  const restart = useCallback(async () => {
    await end();
    freshRef.current = true;
    await start();
  }, [end, start]);


  useEffect(() => () => void end(), [end]);

  const agentName = useCallback(() => agentRef.current, []);
  return {
    state,
    levelsRef,
    context,
    start,
    end,
    toggleMute,
    sendText,
    interrupt,
    agentName,
    restart,
  };
}
