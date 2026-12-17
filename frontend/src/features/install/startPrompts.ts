/**
 * Starter prompts: text a person copies into their own AI to set Manifest up for them.
 * One source for /start, its tests and anything else that shows them. Keep every step to
 * what the product does today, and never ask the AI to handle a password or key: Manifest
 * gives it a link where the person pastes those themselves.
 */

export type StartPromptId = "app" | "plugin";

export interface StartPrompt {
  id: StartPromptId;
  /** Card title. */
  title: string;
  /** Who it is for, in one line. */
  summary: string;
  /** Where to paste it. */
  worksWith: string[];
  /** What the person ends up with, shown as checks under the prompt. */
  outcomes: string[];
  prompt: string;
}

const APP_PROMPT = `Help me set up Manifest (https://manifeststartup.com), a free, open-source workspace for finding out whether an idea is worth pursuing. Go one step at a time and wait for me to confirm each one. If you can use my browser, do the steps yourself; otherwise tell me exactly what to click.

1. Try it first, no account: open https://manifeststartup.com, write an idea in a sentence or two, and show me the similar ideas and competitors it finds, each with its source.
2. Install the app: open https://manifeststartup.com/download and follow the steps for my device. Mac, Windows, Linux and Android install from the browser; iPhone and iPad use the TestFlight beta.
3. Keep my work: choose "Continue with Open Media" to create my account. The idea I tried moves into it.
4. Turn on AI drafts: Manifest uses my own OpenAI API key, with no markup. Have me create one at https://platform.openai.com/api-keys, then paste it myself in Manifest under Account → AI, where I can also set a monthly spend cap. Never ask me to paste the key into this chat.
5. Finish with my idea: open it, draft its business model canvas, and tell me what Manifest suggests I do next.

My ideas stay private until I share them. If a screen doesn't match these steps, ask me what I see instead of guessing.`;

const PLUGIN_PROMPT = `Install the Manifest plugin so you can work on my ideas in Manifest (https://manifeststartup.com) for me. Install guide: https://github.com/Manifest-Startup/Manifest/blob/main/agent-plugin/README.md#install

1. Install it the way that fits the app you're running in:
   - Claude Code: claude plugin marketplace add Manifest-Startup/Manifest, then claude plugin install manifest@manifest
   - Codex: codex plugin marketplace add Manifest-Startup/Manifest, then codex plugin add manifest@manifest
   - Gemini CLI: gemini extensions install https://github.com/Manifest-Startup/Manifest
   - Anything else with MCP (Cursor, VS Code, Claude or ChatGPT connectors, OpenCode, Windsurf): add the remote MCP server https://manifeststartup.com/mcp
   If you can't run commands here, tell me exactly what to type or click.
2. Reload so the Manifest tools appear, then let me finish the sign-in in my browser.
3. Check what's connected with the connectors tool (/manifest:connect in Claude Code). If my OpenAI key isn't set, start the OpenAI connection and give me the link: I'll paste the key on Manifest's page, never in this chat. Then confirm with the AI key status.
4. Show me it works: ask me for an idea in a sentence, save it in Manifest, research similar ideas and competitors, and give me the link to the idea.

Ask before anything that deletes or shares, and never ask me for a password, key or token.`;

export const START_PROMPTS: StartPrompt[] = [
  {
    id: "app",
    title: "Set up the app",
    summary: "For anyone. Your assistant walks you through trying an idea, installing the app and turning on AI.",
    worksWith: ["ChatGPT", "Claude", "Gemini", "Copilot"],
    outcomes: ["The app on your device", "Your account, with your first idea", "AI drafts on your own key"],
    prompt: APP_PROMPT,
  },
  {
    id: "plugin",
    title: "Set up the plugin",
    summary: "For your AI agent. It installs Manifest, signs you in, connects your key and saves your first idea.",
    worksWith: ["Claude Code", "Codex", "Cursor", "Gemini CLI", "VS Code"],
    outcomes: ["Manifest's tools in your agent", "Signed in, with your key connected", "Your first idea, researched"],
    prompt: PLUGIN_PROMPT,
  },
];
