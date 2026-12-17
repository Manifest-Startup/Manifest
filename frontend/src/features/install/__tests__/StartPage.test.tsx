import React from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import StartPage from "../StartPage";
import { START_PROMPTS } from "../startPrompts";

const renderPage = () =>
  render(
    <MemoryRouter>
      <StartPage />
    </MemoryRouter>,
  );

describe("StartPage", () => {
  it("shows one card per starter prompt and copies the full prompt", async () => {
    const user = userEvent.setup();
    const writeText = jest.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    renderPage();

    expect(screen.getByRole("heading", { level: 1, name: /Your AI does the setup/i })).toBeInTheDocument();
    const plugin = screen.getByRole("article", { name: "Set up the plugin" });
    await user.click(within(plugin).getByRole("button", { name: /Copy prompt/i }));

    expect(writeText).toHaveBeenCalledWith(START_PROMPTS.find((p) => p.id === "plugin")?.prompt);
    expect(within(plugin).getByRole("button", { name: /Copied/i })).toBeInTheDocument();
    expect(within(plugin).getByRole("status")).toHaveTextContent(/paste it into your AI/i);
    expect(screen.getAllByRole("article")).toHaveLength(START_PROMPTS.length);
  });

  it("expands the prompt to read it in full", async () => {
    const user = userEvent.setup();
    renderPage();
    const app = screen.getByRole("article", { name: "Set up the app" });
    const more = within(app).getByRole("button", { name: /Read the whole prompt/i });
    expect(more).toHaveAttribute("aria-expanded", "false");
    await user.click(more);
    expect(within(app).getByRole("button", { name: /Show less/i })).toHaveAttribute("aria-expanded", "true");
  });
});

describe("starter prompts", () => {
  it.each(START_PROMPTS)("$id never asks for a key or password in chat", ({ prompt }) => {
    expect(prompt).toMatch(/never (ask me to paste the key into this chat|in this chat|ask me for a password, key or token)/i);
    expect(prompt).toContain("https://manifeststartup.com");
  });

  it.each(START_PROMPTS)("$id keeps going instead of asking to confirm each step", ({ prompt }) => {
    expect(prompt).not.toMatch(/wait for me to confirm|one step at a time/i);
  });

  it("the plugin prompt covers every documented install route", () => {
    const plugin = START_PROMPTS.find((p) => p.id === "plugin")!.prompt;
    for (const route of [
      "claude plugin install manifest@manifest",
      "codex plugin add manifest@manifest",
      "gemini extensions install https://github.com/Manifest-Startup/Manifest",
      "https://manifeststartup.com/mcp",
    ]) {
      expect(plugin).toContain(route);
    }
  });
});
