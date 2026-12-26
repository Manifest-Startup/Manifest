import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

/**
 * Dictation: spoken words are written at the cursor as they arrive.
 *
 * The open note registers itself as the target. Anywhere else, words go to the text box last
 * used on the page, or the one marked `data-dictation` (a conversation's message box). The
 * voice dock asks for a writer and feeds it transcript pieces. Words still being heard (`interim`) show in a lighter colour
 * and are replaced once the sentence is final (`commit`). Other people's edits (live notes)
 * move the dictation point along with them.
 */
export interface DictationWriter {
  /** The words heard so far in the current sentence (replaces the previous interim text). */
  interim: (text: string) => void;
  /** The final text of the current sentence. */
  commit: (text: string) => void;
  /** Stop; any interim text stays as typed. */
  end: () => void;
}

type Range = { from: number; to: number };

const dictationKey = new PluginKey<Range | null>("manifestDictation");
const OURS = "manifestDictation";

/** Shows the words still being heard in a lighter colour. */
export const DictationHighlight = Extension.create({
  name: "dictationHighlight",
  addProseMirrorPlugins() {
    return [
      new Plugin<Range | null>({
        key: dictationKey,
        state: {
          init: () => null,
          apply: (tr, value) => {
            const meta = tr.getMeta(dictationKey) as Range | null | undefined;
            if (meta !== undefined) return meta;
            if (!value) return null;
            return { from: tr.mapping.map(value.from, -1), to: tr.mapping.map(value.to, 1) };
          },
        },
        props: {
          decorations: (state) => {
            const range = dictationKey.getState(state);
            if (!range || range.to <= range.from) return null;
            return DecorationSet.create(state.doc, [
              Decoration.inline(range.from, range.to, { class: "manifest-dictation-interim" }),
            ]);
          },
        },
      }),
    ];
  },
});

/** Join a new sentence to the text before it with exactly one space. */
export function joinToPrevious(before: string, text: string): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  if (!trimmed) return "";
  return before && !/\s$/.test(before) ? ` ${trimmed}` : trimmed;
}

let target: Editor | null = null;
const listeners = new Set<(available: boolean) => void>();

function announce(): void {
  listeners.forEach((listener) => listener(Boolean(target)));
}

/** The note editor offers itself as the place dictation writes into. */
export function registerDictationTarget(editor: Editor): () => void {
  target = editor;
  announce();
  return () => {
    if (target === editor) {
      target = null;
      announce();
    }
  };
}

export function onDictationTargetChange(listener: (available: boolean) => void): () => void {
  listeners.add(listener);
  listener(Boolean(target));
  return () => listeners.delete(listener);
}

type TextField = HTMLInputElement | HTMLTextAreaElement;

const TEXT_FIELD = "textarea, input:not([type]), input[type=text], input[type=search]";

const usableField = (node: Element | null | undefined): TextField | null => {
  const field = node?.isConnected && node.matches(TEXT_FIELD) ? (node as TextField) : null;
  return field && !field.disabled && !field.readOnly ? field : null;
};

/** The rich text editor around this element, if there is one (Tiptap keeps itself on its node). */
const usableEditor = (node: Element | null | undefined): Editor | null => {
  const dom = node?.isConnected ? node.closest(".ProseMirror") : null;
  const editor = (dom as (Element & { editor?: Editor }) | null)?.editor;
  return editor && !editor.isDestroyed && editor.isEditable ? editor : null;
};

let lastFocused: Element | null = null;

/** Remember the text box last used, so the mic still finds it after a click elsewhere. */
export function trackDictationFocus(): () => void {
  const remember = (event: FocusEvent) => {
    const node = event.target instanceof Element ? event.target : null;
    if (usableField(node) || usableEditor(node)) lastFocused = node;
  };
  document.addEventListener("focusin", remember);
  return () => document.removeEventListener("focusin", remember);
}

/** A writer at the cursor: the open note, else the text box in use. Null when there is neither. */
export function startDictation(): DictationWriter | null {
  if (target && !target.isDestroyed && target.isEditable) return editorWriter(target);
  for (const node of [document.activeElement, lastFocused, document.querySelector("[data-dictation]")]) {
    const field = usableField(node);
    if (field) return fieldWriter(field);
    const editor = usableEditor(node);
    if (editor) return editorWriter(editor);
  }
  return null;
}

/** Writes into a plain text box as if typed, so React and undo see ordinary input. */
function fieldWriter(field: TextField): DictationWriter {
  const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")?.set;
  const caret = () => {
    const at = field.selectionEnd ?? field.value.length;
    return { from: at, to: at };
  };
  let segment: Range = caret();
  let expected = field.value;
  let ended = false;

  const write = (text: string, final: boolean) => {
    if (ended || !usableField(field)) return;
    // Typed in or sent meanwhile: carry on from where the cursor is now.
    if (field.value !== expected) segment = caret();
    const { value } = field;
    const piece = joinToPrevious(value.slice(0, segment.from), text);
    const end = segment.from + piece.length;
    setValue?.call(field, value.slice(0, segment.from) + piece + value.slice(segment.to));
    field.setSelectionRange(end, end);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    expected = field.value;
    segment = { from: final ? end : segment.from, to: end };
  };

  field.focus({ preventScroll: true });
  return {
    interim: (text) => write(text, false),
    commit: (text) => write(text, true),
    end: () => {
      ended = true;
    },
  };
}

function editorWriter(editor: Editor): DictationWriter {
  let segment: Range = (() => {
    const { to } = editor.state.selection;
    return { from: to, to };
  })();
  let ended = false;

  // Keep our range where it belongs when someone else edits the note meanwhile.
  const follow = ({ transaction }: { transaction: Transaction }) => {
    if (transaction.getMeta(OURS) || !transaction.docChanged) return;
    segment = {
      from: transaction.mapping.map(segment.from, -1),
      to: transaction.mapping.map(segment.to, 1),
    };
  };
  editor.on("transaction", follow);

  const write = (text: string, final: boolean) => {
    if (ended || editor.isDestroyed || !editor.isEditable) return;
    const { state } = editor;
    const from = Math.min(segment.from, state.doc.content.size);
    const to = Math.min(Math.max(segment.to, from), state.doc.content.size);
    const before = state.doc.textBetween(Math.max(0, from - 1), from, "\n", "\n");
    const piece = joinToPrevious(before, text);
    const tr = state.tr.insertText(piece, from, to).setMeta(OURS, true);
    const end = from + piece.length;
    tr.setMeta(dictationKey, final || !piece ? null : { from, to: end });
    tr.setMeta("addToHistory", final);
    editor.view.dispatch(tr.scrollIntoView());
    segment = final ? { from: end, to: end } : { from, to: end };
  };

  return {
    interim: (text) => write(text, false),
    commit: (text) => write(text, true),
    end: () => {
      if (ended) return;
      ended = true;
      editor.off("transaction", follow);
      if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(dictationKey, null));
    },
  };
}

