import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import UniversalSearch from "../components/UniversalSearch";
import { sidebarVar } from "features/core/apollo/localState";

const mockNavigate = jest.fn();
const mockSetMessage = jest.fn();
const mockQuery = jest.fn();
const mockCreateIdea = jest.fn();
const mockUseSafeQuery = jest.fn();
const mockAskManifest = jest.fn();
const mockApolloClient = { query: mockQuery, refetchQueries: jest.fn(), cache: undefined };

jest.mock("features/voice/askManifest", () => {
  const actual = jest.requireActual("features/voice/askManifest");
  return { ...actual, askManifest: (...args: unknown[]) => mockAskManifest(...args) };
});

jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));

jest.mock("@apollo/client/react", () => {
  const actual = jest.requireActual("@apollo/client/react");
  return {
    ...actual,
    useApolloClient: () => mockApolloClient,
    useMutation: () => [
      mockCreateIdea,
      { loading: false },
    ],
  };
});

jest.mock("features/common-ui/api/useSafeQuery", () => ({
  useSafeQuery: (...args: unknown[]) => mockUseSafeQuery(...args),
}));

jest.mock("features/notifications/context/MessageContext", () => ({
  useMessage: () => ({
    setMessage: mockSetMessage,
    clearMessage: jest.fn(),
    message: { text: null, type: "info" as const },
  }),
}));

const renderSearch = () =>
  render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <UniversalSearch />
    </MemoryRouter>
  );

describe("UniversalSearch", () => {
  beforeAll(() => {
    window.requestAnimationFrame = ((callback: FrameRequestCallback) => window.setTimeout(callback, 0)) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((id: number) => window.clearTimeout(id)) as typeof window.cancelAnimationFrame;
  });

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockUseSafeQuery.mockReturnValue({
      data: {
        ideas: [
          {
            ideaId: "recent-1",
            title: "Recent Idea",
            description: "<p>Latest workspace note.</p>",
            isPublished: false,
          },
        ],
      },
    });
    sidebarVar({
      currentIdeaId: null,
      currentIdeaAspect: "description",
      allIdeaIds: [],
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("opens from the keyboard shortcut and shows quick start with recent notes", async () => {
    renderSearch();

    expect(
      screen.getByRole("button", { name: "Search ideas, messages, and the web" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/jump into recent work/i)).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });

    await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
    expect(screen.getByLabelText(/search everything/i)).toBeInTheDocument();
    expect(await screen.findByText("New blank idea")).toBeInTheDocument();
    expect(screen.getByText("What should I work on next?")).toBeInTheDocument();
    expect(await screen.findByText("Recent Idea")).toBeInTheDocument();
  });

  it("searches and opens an existing note with arrow keys", async () => {
    mockQuery
      .mockResolvedValueOnce({
        data: {
          universalSearch: {
            query: "factory ops",
            assistantSummary: null,
            webSummary: null,
            myIdeas: [
              {
                ideaId: "idea-1",
                title: "AI Supply Chain Copilot",
                snippet: "Predicts vendor and inventory issues for factories.",
                matchedIn: "Description",
                createdAt: "2026-03-13T18:00:00Z",
                userId: "test-user",
                isPublished: false,
              },
            ],
            publishedIdeas: [],
            webSources: [],
          },
        },
      })
      .mockResolvedValueOnce({
        data: {
          universalSearch: {
            query: "factory ops",
            assistantSummary: null,
            webSummary: null,
            myIdeas: [
              {
                ideaId: "idea-1",
                title: "AI Supply Chain Copilot",
                snippet: "Predicts vendor and inventory issues for factories.",
                matchedIn: "Description",
                createdAt: "2026-03-13T18:00:00Z",
                userId: "test-user",
                isPublished: false,
              },
            ],
            publishedIdeas: [],
            webSources: [],
          },
        },
      });

    renderSearch();

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const input = await screen.findByLabelText(/search everything/i);
    fireEvent.change(input, { target: { value: "factory ops" } });

    await act(async () => {
      jest.advanceTimersByTime(700);
      await Promise.resolve();
    });

    expect(await screen.findByText("AI Supply Chain Copilot")).toBeInTheDocument();

    fireEvent.keyDown(input, { key: "ArrowDown" });
    await waitFor(() =>
      expect(screen.getByText("AI Supply Chain Copilot").closest("button")).toHaveAttribute("aria-selected", "true")
    );
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/ideas/idea-1/description"));
  });

  it("finds a message and opens its conversation", async () => {
    const payload = {
      data: {
        universalSearch: {
          query: "term sheet",
          assistantSummary: null,
          webSummary: null,
          myIdeas: [],
          publishedIdeas: [],
          webSources: [],
          messages: [
            {
              conversationId: "company:acme.vc",
              kind: "email",
              title: "Acme Ventures",
              initials: "AV",
              avatarUrl: null,
              preview: "Term sheet attached",
              lastMessageAt: "2026-11-20T10:00:00Z",
              unreadCount: 1,
              ideaTitle: null,
            },
          ],
        },
      },
    };
    mockQuery.mockResolvedValue(payload);

    renderSearch();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const input = await screen.findByLabelText(/search everything/i);
    fireEvent.change(input, { target: { value: "term sheet" } });
    await act(async () => {
      jest.advanceTimersByTime(700);
      await Promise.resolve();
    });

    expect(await screen.findByText("Acme Ventures")).toBeInTheDocument();
    expect(screen.getByText("Term sheet attached")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Acme Ventures"));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/messages/company%3Aacme.vc"));
  });

    it("creates a new idea from the search", async () => {
    const query = "workflow ai";
    mockQuery.mockResolvedValue({
      data: {
        universalSearch: {
          query,
          myIdeas: [],
          publishedIdeas: [],
        },
      },
    });
    mockCreateIdea.mockResolvedValue({
      data: { createIdea: { ideaId: "created-1", title: "workflow ai", description: "Idea seed: workflow ai" } },
    });

    renderSearch();

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = await screen.findByLabelText(/search everything/i);
    fireEvent.change(input, { target: { value: query } });

    await act(async () => {
      jest.advanceTimersByTime(300);
      await Promise.resolve();
    });

    const create = await screen.findByText("New idea: workflow ai");
    fireEvent.click(create);

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith("/ideas/created-1/description"));
    expect(mockCreateIdea).toHaveBeenCalledWith({
      variables: { title: "workflow ai", description: "Idea seed: workflow ai" },
    });
    // Only the fast search runs; asking Manifest is a separate, explicit step.
    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockQuery.mock.calls[0][0].variables.includeWeb).toBe(false);
  });

  it("asks Manifest from the first row and keeps the conversation for follow-ups", async () => {
    mockQuery.mockResolvedValue({ data: { universalSearch: { query: "q", myIdeas: [], publishedIdeas: [] } } });
    mockAskManifest.mockImplementation(async ({ onEvent }: { onEvent: (event: unknown) => void }) => {
      onEvent({ kind: "activity", activity: { id: "c1", label: "List ideas", status: "done" } });
      onEvent({ kind: "text", text: "You have **two** ideas." });
      return { source: { via: "manifest" }, messages: [{ role: "user", content: "q" }] };
    });

    renderSearch();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const input = await screen.findByLabelText(/search everything/i);
    fireEvent.change(input, { target: { value: "How many ideas do I have?" } });
    expect(screen.getByRole("option", { name: /^How many ideas do I have\?/ })).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(input, { key: "Enter" });

    expect(await screen.findByText("two")).toBeInTheDocument();
    expect(screen.getByText("List ideas")).toBeInTheDocument();
    expect(mockAskManifest).toHaveBeenCalledWith(
      expect.objectContaining({ question: "How many ideas do I have?", messages: [], preferBridge: false })
    );
    expect(input).toHaveAttribute("placeholder", "Ask a follow-up");

    fireEvent.change(input, { target: { value: "Which is newest?" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(mockAskManifest).toHaveBeenCalledTimes(2));
    expect(mockAskManifest.mock.calls[1][0].messages).toEqual([{ role: "user", content: "q" }]);

    // Backspace on an empty field goes back to search.
    await waitFor(() => expect(input).toHaveValue(""));
    fireEvent.keyDown(input, { key: "Backspace" });
    await waitFor(() => expect(input).toHaveAttribute("placeholder", "Search or ask Manifest"));
  });

  it("explains how to turn asking on when there is no key and no local agent", async () => {
    mockAskManifest.mockRejectedValue(new Error("Add your OpenAI key in Account → AI settings."));
    renderSearch();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const input = await screen.findByLabelText(/search everything/i);
    fireEvent.change(input, { target: { value: "hello" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(await screen.findByText(/Add your OpenAI key/)).toBeInTheDocument();
  });
});
