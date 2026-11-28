import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import LiveVoicePanel from '../LiveVoicePanel';
import { INITIAL_LIVE_VOICE_STATE, LiveVoiceState } from '../liveVoice';

function renderPanel(state: Partial<LiveVoiceState>, extra: Record<string, unknown> = {}) {
  const session = {
    state: { ...INITIAL_LIVE_VOICE_STATE, ...state },
    levelsRef: { current: { mic: 0, bot: 0 } },
    context: { path: '/ideas' },
    start: jest.fn(),
    end: jest.fn(),
    toggleMute: jest.fn(),
    sendText: jest.fn(),
    ...extra,
  };
  render(
    <MemoryRouter>
      <LiveVoicePanel session={session as never} />
    </MemoryRouter>,
  );
}

test('before talking: one question, short suggestions and a Talk button', () => {
  renderPanel({});
  expect(screen.getByText('How can I help?')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'New idea' })).toBeInTheDocument();
  expect(screen.getByTestId('live-voice-start')).toHaveTextContent('Talk');
});

test('in conversation: only the latest reply and the latest action, with a confirm prompt', () => {
  renderPanel({
    phase: 'listening',
    captions: [
      { id: 1, role: 'assistant', text: 'Earlier line', final: true },
      { id: 2, role: 'user', text: 'Delete it', final: true },
      { id: 3, role: 'assistant', text: 'That deletes it for good. Should I?', final: true },
    ],
    activity: [{ id: 'a', label: 'Deleting the idea', status: 'confirm' }],
  });
  expect(screen.getByTestId('live-voice-reply')).toHaveTextContent('That deletes it for good. Should I?');
  expect(screen.queryByText('Earlier line')).not.toBeInTheDocument();
  expect(screen.getByText('Say “yes” to confirm')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'New idea' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'End' })).toBeInTheDocument();
});

test('no extra buttons: tone reading has no switch in the panel', () => {
  renderPanel({ phase: 'listening' });
  expect(screen.queryByRole('button', { name: /tone/i })).not.toBeInTheDocument();
});

describe('getting unstuck (#153)', () => {
  const loop = [
    { id: 1, role: 'user' as const, text: 'sife', final: true },
    { id: 2, role: 'assistant' as const, text: "Sorry, I didn't catch that. Did you say safe?", final: true },
    { id: 3, role: 'user' as const, text: 'sifa id', final: true },
    { id: 4, role: 'assistant' as const, text: "I'm hearing 'sifa id'. Could you spell it?", final: true },
  ];

  test('two clarifying questions in a row offer typing and a fresh start', () => {
    const restart = jest.fn().mockResolvedValue(undefined);
    renderPanel({ phase: 'listening', captions: loop }, { restart });
    const rescue = screen.getByTestId('live-voice-rescue');
    expect(rescue).toHaveTextContent('Not getting it?');
    fireEvent.click(screen.getByRole('button', { name: /Start over/ }));
    expect(restart).toHaveBeenCalled();
  });

  test('Type it instead opens the keyboard with the words that were heard', () => {
    renderPanel({ phase: 'listening', captions: loop });
    fireEvent.click(screen.getByRole('button', { name: /Type it instead/ }));
    expect(screen.getByLabelText('Message Manifest')).toHaveValue('sifa id');
  });

  test('one clarifying question is normal conversation, not a loop', () => {
    renderPanel({ phase: 'listening', captions: loop.slice(0, 2) });
    expect(screen.queryByTestId('live-voice-rescue')).not.toBeInTheDocument();
  });

  test('what was heard is one tap from being fixed', () => {
    renderPanel({ phase: 'listening', captions: [{ id: 1, role: 'user', text: 'sife', final: true }] });
    fireEvent.click(screen.getByTestId('live-voice-heard'));
    expect(screen.getByLabelText('Message Manifest')).toHaveValue('sife');
  });
});

test('an Open Media connect link shows as a button, not a URL (#129)', () => {
  const url = 'https://manifeststartup.com/api/auth/open-media/start?next=%2Fmessages';
  renderPanel({
    phase: 'listening',
    captions: [
      {
        id: 1,
        role: 'assistant',
        text: `Open Media isn't linked to this Manifest account yet. Connect it with one tap: ${url} — then this continues.`,
        final: true,
      },
    ],
  });
  expect(screen.getByTestId('live-voice-reply')).not.toHaveTextContent('https://');
  const link = screen.getByTestId('live-voice-connect');
  expect(link).toHaveAttribute('href', url);
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveTextContent('Continue with Open Media');
});
