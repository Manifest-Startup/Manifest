import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useRef, useState } from 'react';

/**
 * Dictation into a note, the phone's version of the web's mic button. Speech is turned
 * into text on the iPhone when it can be (no key, nothing leaves the device), otherwise
 * by Apple's speech service. `onText` gets each finished sentence; `interim` is the
 * sentence still being spoken, for showing live.
 */
export function useDictation(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [level, setLevel] = useState(0);
  const wanted = useRef(false);

  const begin = () => {
    ExpoSpeechRecognitionModule.start({
      interimResults: true,
      continuous: true,
      addsPunctuation: true,
      requiresOnDeviceRecognition: ExpoSpeechRecognitionModule.supportsOnDeviceRecognition(),
      volumeChangeEventOptions: { enabled: true, intervalMillis: 120 },
      iosTaskHint: 'dictation',
    });
  };

  useSpeechRecognitionEvent('start', () => setListening(true));
  useSpeechRecognitionEvent('end', () => {
    setInterim('');
    setLevel(0);
    // iOS ends a session after a long pause; keep listening until the person taps stop.
    if (wanted.current) begin();
    else setListening(false);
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
    wanted.current = false;
    setListening(false);
    setInterim('');
  });

  /** Returns false when the person hasn't allowed the microphone or speech recognition. */
  async function start(): Promise<boolean> {
    const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!permission.granted) return false;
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
