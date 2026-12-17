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

const APP_PROMPT = `Set up Manifest (https://manifeststartup.com) for me: a free, open-source workspace for finding out whether an idea is worth pursuing. Do as much as you can yourself and keep going between steps without asking me to confirm. If you can use my browser, do the steps there; otherwise give me all the clicks in one short list.

1. Check where I am: open https://manifeststartup.com/ideas. If I already have ideas or I'm signed in, skip what's done.
2. My idea: if I haven't given you one, ask me for it once, in a sentence or two. Write it in Manifest and show me the similar ideas and competitors it finds, each with its source.
3. Install the app: open https://manifeststartup.com/download and choose Install Manifest. If my browser needs its own install button (the icon in the address bar), tell me that one click and carry on. iPhone and iPad use the TestFlight beta linked on that page.
4. Turn on AI. If you are Claude Code or Codex running on my computer, use yourself, with no key: run curl -fsSL https://manifeststartup.com/voice.sh | sh to connect Manifest to you, and write my documents yourself with the Manifest plugin. Otherwise, hand me the only steps you can't do, together in one message:
   - Create an OpenAI API key at https://platform.openai.com/api-keys (Manifest uses my own key, with no markup).
   - Sign in at https://manifeststartup.com/api/auth/open-media/start?next=%2Faccount%23ai-key with "Continue with Open Media". My ideas move into the account, and it lands me where I paste the key and can set a monthly spend cap.
   Never ask me to paste the key into this chat, or any password.
5. Then, once any step of mine is done, open my idea, draft its business model canvas, and tell me the next step Manifest suggests.

My ideas stay private until I share them. If a screen looks different from these steps, work it out from what's on the page; ask me only if you're truly stuck.`;

const PLUGIN_PROMPT = `Install the Manifest plugin so you can work on my ideas in Manifest (https://manifeststartup.com) for me. Install guide: https://github.com/Manifest-Startup/Manifest/blob/main/agent-plugin/README.md#install

1. Install it the way that fits the app you're running in:
   - Claude Code: claude plugin marketplace add Manifest-Startup/Manifest, then claude plugin install manifest@manifest
   - Codex: codex plugin marketplace add Manifest-Startup/Manifest, then codex plugin add manifest@manifest
   - Gemini CLI: gemini extensions install https://github.com/Manifest-Startup/Manifest
   - Anything else with MCP (Cursor, VS Code, Claude or ChatGPT connectors, OpenCode, Windsurf): add the remote MCP server https://manifeststartup.com/mcp
   If you can't run commands here, tell me exactly what to type or click.
2. Reload so the Manifest tools appear, then give me the sign-in link and carry on once I've finished it in my browser. Don't stop to ask me to confirm between steps.
3. Check what's connected with the connectors tool (/manifest:connect in Claude Code). If my OpenAI key isn't set, start the OpenAI connection and give me the link: I'll paste the key on Manifest's page, never in this chat. Then confirm with the AI key status.
4. Show me it works: ask me for an idea in a sentence, save it in Manifest, research similar ideas and competitors, and give me the link to the idea.

Ask before anything that deletes or shares, and never ask me for a password, key or token.`;

export const START_PROMPTS: StartPrompt[] = [
  {
    id: "app",
    title: "Set up the app",
    summary: "For anyone. Your assistant tries your idea, installs the app and turns on AI, and asks you only for what it can't do.",
    worksWith: ["ChatGPT", "Claude", "Gemini", "Copilot"],
    outcomes: ["The app on your device", "Your account, with your first idea", "AI on your own agent or key"],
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
