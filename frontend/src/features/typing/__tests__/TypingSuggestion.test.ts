import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";

import { TypingSuggestion, dismissSuggestion } from "../TypingSuggestion";
import { loadVocabulary } from "../typingModel";

let editor: Editor;
const ghost = () => editor.view.dom.querySelector(".typing-ghost");
const type = (text: string) => [...text].forEach((c) => editor.view.dispatch(editor.state.tr.insertText(c)));
const press = (key: string) =>
  editor.view.someProp("handleKeyDown", (f) => f(editor.view, new KeyboardEvent("keydown", { key }))) ?? false;

beforeEach(async () => {
  window.matchMedia = ((query: string) => ({ matches: query.includes("fine") })) as unknown as typeof window.matchMedia;
  await loadVocabulary();
  editor = new Editor({ element: document.createElement("div"), extensions: [StarterKit, TypingSuggestion] });
});
afterEach(() => editor.destroy());

it("draws the rest of the word without changing the note, and Tab writes it", () => {
  type("Our custo");
  expect(ghost()?.firstChild?.textContent).toBe("mer");
  expect(editor.getText()).toBe("Our custo");
  expect(press("Tab")).toBe(true);
  expect(editor.getText()).toBe("Our customer");
  expect(ghost()).toBeNull();
});

it("Esc takes it away, and says when there is none", () => {
  type("Our custo");
  expect(dismissSuggestion(editor.view)).toBe(true);
  expect(ghost()).toBeNull();
  expect(dismissSuggestion(editor.view)).toBe(false);
});

it("stays quiet after a paste, in code and in the middle of a line", () => {
  editor.commands.setContent("<p>Our custo</p>");
  expect(ghost()).toBeNull();
  editor.commands.setContent("<p>x is here</p>");
  editor.commands.setTextSelection(1);
  type("custo");
  expect(ghost()).toBeNull();
  editor.commands.setContent("<pre><code></code></pre>");
  type("custo");
  expect(ghost()).toBeNull();
});
