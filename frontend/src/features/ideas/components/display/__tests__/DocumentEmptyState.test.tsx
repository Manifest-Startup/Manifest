import React from "react";
import { MemoryRouter } from "react-router-dom";
import { fireEvent, render, screen } from "@testing-library/react";

import { userVar } from "features/core/apollo/localState";
import { AI_KEY_SETTINGS_PATH } from "features/ai/aiKeyRequired";
import DocumentEmptyState from "../DocumentEmptyState";
import { MarkdownDisplay } from "../MarkdownDisplay";

const renderAt = (ui: React.ReactElement) => render(<MemoryRouter initialEntries={["/ideas/i1/pitch-deck"]}>{ui}</MemoryRouter>);

describe("a document that is not drafted yet", () => {
  afterEach(() => userVar({ isLoggedIn: false, authChecked: false, isGuest: false, userData: null }));

  it("asks for an OpenAI key instead of showing a template, with one primary action", () => {
    userVar({ isLoggedIn: true, authChecked: true, isGuest: false, userData: null });
    renderAt(
      <MarkdownDisplay
        content={null}
        emptyState={<DocumentEmptyState title="Pitch Deck" aiKey="missing" />}
      />,
    );
    expect(screen.getByRole("heading", { name: "Pitch Deck" })).toBeInTheDocument();
    expect(screen.getByText(/Claude Code or Codex on your computer, with no key/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add your OpenAI key" })).toHaveAttribute("href", AI_KEY_SETTINGS_PATH);
    expect(screen.getByRole("link", { name: "Get a key from OpenAI" })).toBeInTheDocument();
    expect(screen.queryByText(/Not drafted yet/)).not.toBeInTheDocument();
  });

  it("offers guests to continue with Open Media so the key and workspace are kept", () => {
    userVar({ isLoggedIn: true, authChecked: true, isGuest: true, userData: null });
    renderAt(<DocumentEmptyState title="Business Model Canvas" aiKey="missing" />);
    expect(screen.getByRole("link", { name: "Add your OpenAI key" })).toBeInTheDocument();
    expect(screen.getByTestId("ai-key-needed-continue").getAttribute("href")).toContain("/api/auth/open-media/start");
  });

  it("offers Generate once a key exists", () => {
    const onGenerate = jest.fn();
    renderAt(<DocumentEmptyState title="Pitch Deck" aiKey="ready" onGenerate={onGenerate} />);
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(onGenerate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("link", { name: "Add your OpenAI key" })).not.toBeInTheDocument();
  });

  it("says to write the note first when it is empty", () => {
    renderAt(<DocumentEmptyState title="Pitch Deck" aiKey="ready" />);
    expect(screen.getByText(/Write a few sentences in your note first/)).toBeInTheDocument();
  });
});
