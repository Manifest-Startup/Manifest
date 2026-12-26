import { Extension } from "@tiptap/core";
import { isChangeOrigin } from "@tiptap/extension-collaboration";
import { Plugin, PluginKey, type EditorState, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";

import { countAccepted, hasKeyboard, isAcceptKey, showsKeyHint } from "./hint";
import { loadVocabulary, typingModel } from "./typingModel";

/**
 * Suggestions while writing a note: the rest of the word or phrase in grey after the cursor.
 * Tab or → takes it, Esc or typing on dismisses it.
 *
 * It is only drawn (a ProseMirror decoration), never part of the document, so it can't be saved,
 * copied, or seen by others in a live note.
 */
const suggestionKey = new PluginKey<string>("manifestTypingSuggestion");
const LEARN_AFTER_MS = 2000;

/** Only the person's own typing asks for a suggestion: not a paste, undo, dictation or someone else. */
function isTyping(tr: Transaction): boolean {
  if (!tr.docChanged || tr.getMeta("paste") || tr.getMeta("history$") || tr.getMeta("addToHistory") === false) return false;
  if (tr.getMeta("manifestDictation") || isChangeOrigin(tr)) return false;
  const grown = tr.doc.content.size - tr.before.content.size;
  return grown > 0 && grown <= 2;
}

function suggestionFor(state: EditorState): string {
  const { empty, $from } = state.selection;
  const block = $from.parent;
  if (!empty || !block.isTextblock || block.type.spec.code || $from.parentOffset !== block.content.size) return "";
  if ($from.marks().some((mark) => mark.type.name === "code" || mark.type.name === "link")) return "";
  return typingModel().suggest(block.textBetween(0, $from.parentOffset, "\n", " "));
}

export function ghostElement(text: string): HTMLElement {
  const ghost = document.createElement("span");
  ghost.className = "typing-ghost";
  ghost.setAttribute("aria-hidden", "true");
  ghost.contentEditable = "false";
  ghost.textContent = text;
  if (showsKeyHint()) {
    const key = document.createElement("kbd");
    key.textContent = "tab";
    ghost.append(key);
  }
  return ghost;
}

/** Take away the suggestion on screen; false when there is none. */
export function dismissSuggestion(view: EditorView): boolean {
  if (!suggestionKey.getState(view.state)) return false;
  view.dispatch(view.state.tr.setMeta(suggestionKey, ""));
  return true;
}

export const TypingSuggestion = Extension.create<{ sourceKey: () => string }>({
  name: "typingSuggestion",
  // Before the list keys, so Tab takes the suggestion instead of indenting.
  priority: 1000,
  addOptions: () => ({ sourceKey: () => "note" }),
  addProseMirrorPlugins() {
    const { sourceKey } = this.options;
    let current: EditorView | null = null;
    return [
      new Plugin<string>({
        key: suggestionKey,
        state: {
          init: () => "",
          apply: (tr, shown, _before, state) => {
            const set = tr.getMeta(suggestionKey) as string | undefined;
            if (set !== undefined) return set;
            if (!tr.docChanged) return tr.selectionSet ? "" : shown;
            return hasKeyboard() && isTyping(tr) ? suggestionFor(state) : "";
          },
        },
        props: {
          decorations: (state) => {
            const text = suggestionKey.getState(state);
            if (!text || current?.composing) return null;
            return DecorationSet.create(state.doc, [
              Decoration.widget(state.selection.from, () => ghostElement(text), {
                side: 1,
                key: `typing-${state.selection.from}-${text}`,
                ignoreSelection: true,
              }),
            ]);
          },
          handleKeyDown: (view, event) => {
            const text = suggestionKey.getState(view.state);
            if (!text || view.composing || !isAcceptKey(event)) return false;
            event.preventDefault();
            view.dispatch(view.state.tr.insertText(text).setMeta(suggestionKey, "").scrollIntoView());
            countAccepted();
            return true;
          },
        },
        view: (view) => {
          current = view;
          let timer = 0;
          const learn = () =>
            typingModel().learn(sourceKey(), view.state.doc.textBetween(0, view.state.doc.content.size, "\n", " "));
          const start = () => {
            void loadVocabulary();
            learn();
          };
          view.dom.addEventListener("focus", start);
          return {
            update: (_view, before) => {
              if (before.doc.eq(view.state.doc) || !view.hasFocus()) return;
              window.clearTimeout(timer);
              timer = window.setTimeout(learn, LEARN_AFTER_MS);
            },
            destroy: () => {
              window.clearTimeout(timer);
              view.dom.removeEventListener("focus", start);
              current = null;
            },
          };
        },
      }),
    ];
  },
});
