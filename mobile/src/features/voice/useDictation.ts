import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useEffect, useRef, useState } from 'react';

import { microphoneInUse } from '@/design/sounds';

/**
 * Dictation into a note, the phone's version of the web's mic button. Speech is turned
 * into text on the iPhone when it can be (no key, nothing leaves the device), otherwise
 * by Apple's speech service. `onText` gets each finished sentence; `interim` is the
 * sentence still being spoken, for showing live.
 */
export function useDictation(onText: (text: string) => void, onUnavailable: () => void) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [level, setLevel] = useState(0);
  const wanted = useRef(false);
  /** On-device first; if the phone has no speech model for the language, Apple's service. */
  const onDevice = useRef(true);

  const begin = () => {
    ExpoSpeechRecognitionModule.start({
      interimResults: true,
      continuous: true,
      addsPunctuation: true,
      requiresOnDeviceRecognition: onDevice.current && ExpoSpeechRecognitionModule.supportsOnDeviceRecognition(),
      volumeChangeEventOptions: { enabled: true, intervalMillis: 120 },
      iosTaskHint: 'dictation',
    });
  };

  const holding = useRef(false);
  const hold = (inUse: boolean) => {
    if (holding.current === inUse) return;
    holding.current = inUse;
    microphoneInUse(inUse);
  };

  // Leaving the note mid-dictation removes the event listeners before 'end' arrives: let go here.
  useEffect(() => () => hold(false), []);

  useSpeechRecognitionEvent('start', () => {
    hold(true);
    setListening(true);
  });
  useSpeechRecognitionEvent('end', () => {
    setInterim('');
    setLevel(0);
    // iOS ends a session after a long pause; keep listening until the person taps stop.
    if (wanted.current) begin();
    else {
      hold(false);
      setListening(false);
    }
  });
  useSpeechRecognitionEvent('result', (event) => {
    const text = event.results[0]?.transcript?.trim() ?? '';
    if (event.isFinal) {
      setInterim('');
      if (text) onText(text);
    } else setInterim(text);
  });
  useSpeechRecognitionEvent('volumechange', (event) => setLevel(Math.max(0, Math.min(1, (event.value + 2) / 12))));
  useSpeechRecognitionEvent('error', (event) => {
    if (event.error === 'no-speech' || event.error === 'aborted') return;
    const modelMissing = event.error === 'not-allowed' || event.error === 'language-not-supported';
    if (modelMissing && onDevice.current && wanted.current) {
      onDevice.current = false;
      begin();
      return;
    }
    const wasWanted = wanted.current;
    wanted.current = false;
    setListening(false);
    setInterim('');
    if (wasWanted && event.error !== 'interrupted') onUnavailable();
  });

  /** Returns false when the person hasn't allowed the microphone or speech recognition. */
  async function start(): Promise<boolean> {
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) return false;
    if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
      onUnavailable();
      return true;
    }
    wanted.current = true;
    begin();
    return true;
  }

  function stop() {
    wanted.current = false;
    ExpoSpeechRecognitionModule.stop();
  }

  return { listening, interim, level, start, stop };
}
