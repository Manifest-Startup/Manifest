import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, Linking } from 'react-native';

import { haptics } from '@/design/haptics';

import { LiveVoiceSession, type LiveContext, type LiveProblem, type LiveState } from './liveSession';

const PROBLEMS: Record<LiveProblem, { title: string; message: string }> = {
  signIn: { title: 'Sign in again', message: 'Your session ended. Sign in to talk to Manifest.' },
  needsKey: { title: 'Add your OpenAI key', message: 'Talking to Manifest uses your own OpenAI key. Add it in Account → AI.' },
  micDenied: { title: 'Microphone is off', message: 'Allow Manifest to use the microphone in Settings to talk to it.' },
  unavailable: { title: 'Voice isn’t available', message: 'Manifest voice isn’t available right now. Try again in a moment.' },
  network: { title: 'Couldn’t connect', message: 'Check your connection and try again.' },
};

/** A conversation with Manifest, the blue orb on the web. One session at a time. */
export function useLiveVoice() {
  const router = useRouter();
  const client = useQueryClient();
  const session = useRef<LiveVoiceSession | null>(null);
  const [state, setState] = useState<LiveState>('ended');
  const [level, setLevel] = useState(0);
  const [reply, setReply] = useState('');

  useEffect(() => () => void session.current?.stop(), []);

  function showProblem(problem: LiveProblem) {
    haptics.error();
    const { title, message } = PROBLEMS[problem];
    const action =
      problem === 'needsKey'
        ? { text: 'Open Account', onPress: () => router.push('/account') }
        : problem === 'micDenied'
          ? { text: 'Settings', onPress: () => void Linking.openSettings() }
          : null;
    Alert.alert(title, message, action ? [{ text: 'Not now', style: 'cancel' }, action] : undefined);
  }

  function start(where: LiveContext) {
    if (session.current) return;
    haptics.medium();
    setReply('');
    const live = new LiveVoiceSession({
      onState: (next) => {
        setState(next);
        if (next === 'ended') {
          session.current = null;
          setReply('');
        }
      },
      onLevel: setLevel,
      onReply: (text) => setReply(text),
      onHeard: () => setReply(''),
      onChanged: () => void client.invalidateQueries(),
      onProblem: showProblem,
    });
    session.current = live;
    void live.start(where);
  }

  function stop() {
    haptics.light();
    void session.current?.stop();
  }

  return { state, active: state !== 'ended', level, reply, start, stop };
}
