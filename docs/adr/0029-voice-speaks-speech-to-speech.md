# 0029. Voice answers speech to speech

- Status: Accepted (2026-12-08). Changes the engine chosen in [0013](0013-voice-runs-on-pipecat.md); keeps its pipeline, tools and client protocol.

## Context

Live voice ran a cascade: OpenAI's streaming transcription waited for the end of the turn, a chat model wrote the reply, and OpenAI TTS spoke it one sentence at a time. Each stage waits for the one before, so the reply started about 1.8 to 3.2 s after the person stopped talking (end-of-turn wait plus transcript, then the model's first token on a ~6.5k-token prompt, then the first audio of the first sentence). The goal is a conversation that feels like talking to a person, under about 800 ms.

ADR 0013 left OpenAI's speech-to-speech path because it ran in the browser over WebRTC with its own tool surface and no terminal client, and because it cost more per turn.

## Decision

- **The default engine is OpenAI Realtime speech to speech (`gpt-realtime-2.1`), inside the same server-side Pipecat pipeline** (`OpenAIRealtimeLLMService`): mic → WebSocket → one model that hears, calls Manifest's tools and speaks → WebSocket → speaker. It starts answering from the audio itself, about half a second after the person stops.
- What 0013 cared about stays: the same generated tool catalog and handlers run as the person, the same system prompt and memory notes, the same RTVI client protocol (web app and `manifest voice`), the same `manifest.*` server messages, and the same bring-your-own-key rule.
- Turn ending: OpenAI server VAD, 400 ms of silence (was 500), with barge-in. The input transcript still streams to the app.
- The cascade stays one setting away: `VOICE_ENGINE=cascade`. `VOICE_SPEECH_MODEL` picks the realtime model (for example `gpt-realtime-2.1-mini` for lower cost). The greeting is now one short model response instead of TTS.

## Consequences

- Replies start roughly 1 to 1.5 s sooner; interruptions stop the voice at once.
- Audio tokens cost more than transcription + text + TTS on the person's own key (gpt-realtime-2.1: $32 / $64 per 1M audio tokens in / out; the mini model about a third of that). Sessions still stop after 30 minutes or 5 idle minutes.
- The voice style is part of the model's instructions instead of a TTS setting; `VOICE_TTS_VOICE` names the realtime voice (default `coral`).
- Render still relays the audio over one event loop; moving voice to its own service (`VOICE_ORIGIN`) remains the next step if the shared CPU becomes the bottleneck.
