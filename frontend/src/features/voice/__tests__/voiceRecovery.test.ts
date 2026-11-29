import { isClarifyingAsk, isStuckInClarification, splitConnectLink } from '../voiceRecovery';

test('clarifying asks are recognised; ordinary answers are not', () => {
  expect(isClarifyingAsk("Sorry, I didn't catch that.")).toBe(true);
  expect(isClarifyingAsk('Did you say pilot or pivot?')).toBe(true);
  expect(isClarifyingAsk("I'm hearing 'sife'. Could you spell it?")).toBe(true);
  expect(isClarifyingAsk('Your pitch deck is ready.')).toBe(false);
  expect(isClarifyingAsk('Which idea should I open next week?')).toBe(false);
});

test('a reply split over two captions still counts as one turn', () => {
  expect(
    isStuckInClarification([
      { id: 1, role: 'assistant', text: 'Did you say safe?', final: true },
      { id: 2, role: 'assistant', text: 'Or something else?', final: true },
    ]),
  ).toBe(false);
});

test('the connect link becomes a button and the words still read well', () => {
  const split = splitConnectLink(
    'Your Open Media connection expired. Reconnect it with one tap: https://manifeststartup.com/api/auth/open-media/start?next=%2Fmessages — then this continues.',
  );
  expect(split.url).toBe('https://manifeststartup.com/api/auth/open-media/start?next=%2Fmessages');
  expect(split.reconnect).toBe(true);
  expect(split.text).toBe('Your Open Media connection expired.');
  // An agent's own wording keeps its words, minus the URL.
  expect(splitConnectLink('Tap here to link it: https://manifeststartup.com/api/auth/open-media/start').text).toBe(
    'Tap here to link it.',
  );
  expect(splitConnectLink('No link here.')).toEqual({ text: 'No link here.', url: null, reconnect: false });
});
