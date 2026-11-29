import React from "react";
import { act, render, screen } from "@testing-library/react";
import { Subject } from "rxjs";
import type { ApolloClient } from "@apollo/client";
import { ApolloProvider } from "@apollo/client/react";

import { markLiveSocketDown } from "features/core/apollo/liveStatus";
import { liveSocketUrl } from "features/core/apollo/liveSocket";
import type { LiveUpdate, LiveUpdateKind } from "features/core/apollo/operationTypes";
import {
  LIVE_SAFETY_POLL_MS,
  livePollInterval,
  resetLiveUpdatesForTests,
  useLiveUpdates,
} from "../useLiveUpdates";

type Result = { data?: { liveUpdates: LiveUpdate }; error?: Error };
let stream: Subject<Result>;
const mockSubscribe = jest.fn();
const mockClient = { subscribe: (...args: unknown[]) => mockSubscribe(...args) } as unknown as ApolloClient;

const event = (kind: LiveUpdateKind, extra: Partial<LiveUpdate> = {}): Result => ({
  data: {
    liveUpdates: { kind, ideaId: null, goalId: null, jobId: null, conversationId: null, reelId: null, ...extra },
  },
});

const POLL_MS = 30_000;

const Reader = ({ kinds, onUpdate }: { kinds: LiveUpdateKind[]; onUpdate: (u: LiveUpdate) => void }) => {
  const live = useLiveUpdates(kinds, onUpdate);
  return <span data-testid="poll">{livePollInterval(live, POLL_MS)}</span>;
};

const Probe = (props: { kinds: LiveUpdateKind[]; onUpdate: (u: LiveUpdate) => void }) => (
  <ApolloProvider client={mockClient}>
    <Reader {...props} />
  </ApolloProvider>
);

const poll = () => Number(screen.getByTestId("poll").textContent);

describe("useLiveUpdates", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    stream = new Subject<Result>();
    mockSubscribe.mockReset();
    mockSubscribe.mockImplementation(() => stream.asObservable());
  });

  afterEach(() => {
    resetLiveUpdatesForTests();
    jest.useRealTimers();
  });

  it("keeps the normal poll until the server says ready, then refetches once and slows the poll", () => {
    const onUpdate = jest.fn();
    render(<Probe kinds={["goals"]} onUpdate={onUpdate} />);
    expect(poll()).toBe(POLL_MS);

    act(() => {
      stream.next(event("ready"));
      jest.advanceTimersByTime(400);
    });
    expect(poll()).toBe(LIVE_SAFETY_POLL_MS);
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ kind: "ready" }));
  });

  it("a pushed event of the right kind triggers the update; other kinds do not", () => {
    const onUpdate = jest.fn();
    render(<Probe kinds={["goals"]} onUpdate={onUpdate} />);
    act(() => {
      stream.next(event("ready"));
      jest.advanceTimersByTime(400);
    });
    onUpdate.mockClear();

    act(() => {
      stream.next(event("messages", { conversationId: "c1" }));
      jest.advanceTimersByTime(400);
    });
    expect(onUpdate).not.toHaveBeenCalled();

    act(() => {
      stream.next(event("goals", { goalId: "g1" }));
      stream.next(event("goals", { goalId: "g2" }));
      jest.advanceTimersByTime(400);
    });
    // Bursts collapse into one refetch.
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ kind: "goals", goalId: "g2" }));
  });

  it("falls back to polling when the subscription fails or the socket drops, and retries later", () => {
    render(<Probe kinds={["goals"]} onUpdate={jest.fn()} />);
    act(() => stream.next(event("ready")));
    expect(poll()).toBe(LIVE_SAFETY_POLL_MS);

    act(() => markLiveSocketDown());
    expect(poll()).toBe(POLL_MS);

    act(() => stream.next(event("ready"))); // graphql-ws resubscribed after reconnecting
    expect(poll()).toBe(LIVE_SAFETY_POLL_MS);

    act(() => stream.error(new Error("Socket closed with event 4406")));
    expect(poll()).toBe(POLL_MS);
    expect(mockSubscribe).toHaveBeenCalledTimes(1);

    stream = new Subject<Result>();
    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(mockSubscribe).toHaveBeenCalledTimes(2);
  });

  it("stays off (polling) without an Apollo client", () => {
    render(<Reader kinds={["goals"]} onUpdate={jest.fn()} />);
    expect(mockSubscribe).not.toHaveBeenCalled();
    expect(poll()).toBe(POLL_MS);
  });

  it("treats a GraphQL error result (e.g. signed out) as unavailable", () => {
    render(<Probe kinds={["goals"]} onUpdate={jest.fn()} />);
    act(() => stream.next({ error: new Error("Authentication required") }));
    expect(poll()).toBe(POLL_MS);
  });

  it("shares one subscription between every listener and closes it with the last one", () => {
    const first = render(<Probe kinds={["goals"]} onUpdate={jest.fn()} />);
    const second = render(<Probe kinds={["messages"]} onUpdate={jest.fn()} />);
    expect(mockSubscribe).toHaveBeenCalledTimes(1);
    first.unmount();
    expect(stream.observed).toBe(true);
    second.unmount();
    expect(stream.observed).toBe(false);
  });
});

describe("liveSocketUrl", () => {
  it("uses the page's host for a relative endpoint and wss on https", () => {
    expect(liveSocketUrl("/graphql", { protocol: "https:", host: "manifeststartup.com" })).toBe(
      "wss://manifeststartup.com/graphql",
    );
    expect(liveSocketUrl("/graphql", { protocol: "http:", host: "localhost:5173" })).toBe(
      "ws://localhost:5173/graphql",
    );
    expect(liveSocketUrl("https://api.example.com/graphql", { protocol: "http:", host: "x" })).toBe(
      "wss://api.example.com/graphql",
    );
  });
});
