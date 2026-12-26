import React, { useEffect, useRef } from "react";
import { CloseIcon } from "features/common-ui/icons";
import { hasMod, isApple, isTypingTarget, requestListFocus } from "../utils/noteFocus";

/**
 * Every keyboard shortcut in Manifest, in one sheet (⌘/ or ? anywhere in the app).
 * Navigation follows Apple Notes and Notion; writing follows Google Docs and the editor
 * (Tiptap) defaults, so the keys people already know work here.
 */
type Row = [keys: string, what: string];

export function shortcutGroups(apple = isApple()): { title: string; rows: Row[] }[] {
  const mod = apple ? "⌘" : "Ctrl";
  const alt = apple ? "⌥" : "Alt";
  const shift = apple ? "⇧" : "Shift";
  const enter = apple ? "Return" : "Enter";
  // Mac order is ⌥⇧⌘ then the key; elsewhere Ctrl comes first (Ctrl+Shift+F).
  const join = (...keys: string[]) =>
    apple ? keys.join("") : [...keys].sort((a, b) => Number(b === mod) - Number(a === mod)).join("+");
  return [
    {
      title: "Everywhere",
      rows: [
        [join(mod, "K") + "  /", "Search everything or ask Manifest"],
        [join(alt, mod, "V"), "Talk to Manifest (voice)"],
        [join(alt, mod, "N"), "New idea"],
        [join(mod, ","), "Account and settings"],
        [join(mod, "/") + "  ?", "Show these shortcuts"],
        ["Esc", "Close a dialog, voice or search"],
      ],
    },
    {
      title: "Move around",
      rows: [
        ["↑  ↓", "Previous or next idea (in the ideas list)"],
        ["Home  End", "First or last idea"],
        [enter, "Open the note, where you left off"],
        ["Esc", "Back to the ideas list"],
        ["→  ←", "Show or hide an idea's documents"],
        // The browser's own keys, which differ by platform.
        [apple ? "⌘[" : "Alt+←", "Back"],
        [apple ? "⌘]" : "Alt+→", "Forward"],
      ],
    },
    {
      title: "Ideas",
      rows: [
        [join(mod, "S"), "Save now (it also saves as you type)"],
        [join(mod, "\\"), "Show or hide the ideas list"],
        [join(shift, mod, "F"), "Focus mode"],
        [join(shift, mod, "D"), "Dictate at the cursor (Esc stops)"],
      ],
    },
    {
      title: "Write",
      rows: [
        [join(mod, "B"), "Bold"],
        [join(mod, "I"), "Italic"],
        [join(mod, "U"), "Underline"],
        [join(shift, mod, "S"), "Strikethrough"],
        [join(mod, "E"), "Inline code"],
        [join(alt, mod, "1–3"), "Heading 1–3"],
        [join(alt, mod, "0"), "Plain text"],
        [join(shift, mod, "7"), "Numbered list"],
        [join(shift, mod, "8"), "Bulleted list"],
        [join(shift, mod, "B"), "Quote"],
        ["Tab  " + join(shift, "Tab"), "Indent or outdent a list item"],
        ["Tab  →", "Accept the suggested words"],
        [join(mod, "Z"), "Undo"],
        [join(shift, mod, "Z"), "Redo"],
        [join(mod, "A"), "Select all"],
      ],
    },
    {
      title: "Shorts, messages and decks",
      rows: [
        ["↑  ↓  K  J", "Previous or next short"],
        [enter, "Send a message"],
        [join(shift, enter), "New line in a message"],
        ["←  →", "Previous or next slide"],
      ],
    },
  ];
}

export const ShortcutsDialog: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      previous?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="manifest-modal-backdrop" onClick={onClose}>
      <div
        className="manifest-modal manifest-shortcuts"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="manifest-modal-header">
          <h2 id="shortcuts-title" className="text-2xl font-semibold tracking-[-0.03em]">
            Keyboard shortcuts
          </h2>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="manifest-shortcuts-close">
            <CloseIcon />
          </button>
        </div>
        <div className="manifest-modal-body manifest-shortcuts-body">
          {shortcutGroups().map((group) => (
            <section key={group.title} aria-label={group.title}>
              <h3>{group.title}</h3>
              <dl>
                {group.rows.map(([keys, what]) => (
                  <div key={what}>
                    <dt>{what}</dt>
                    <dd>
                      {keys.split("  ").map((k) => (
                        <kbd key={k}>{k}</kbd>
                      ))}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};

export default ShortcutsDialog;

/**
 * The ideas workspace's own shortcuts, rendered once on the ideas page; `onToggleLibrary`
 * shows or hides the ideas list. The sheet itself (⌘/ or ?) is app-wide: AppShortcuts.
 */
export const WorkspaceShortcuts: React.FC<{
  onToggleLibrary?: () => void;
}> = ({ onToggleLibrary }) => {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const mod = hasMod(event);
      const key = event.key.toLowerCase();
      if (mod && !event.altKey && key === "\\" && onToggleLibrary) {
        event.preventDefault();
        onToggleLibrary();
        return;
      }
      if (isTypingTarget(event.target) || mod || event.altKey) return;
      // Arrows with nothing focused go to the ideas list, so they always walk the notes.
      if ((event.key === "ArrowDown" || event.key === "ArrowUp") && document.activeElement === document.body) {
        event.preventDefault();
        requestListFocus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onToggleLibrary]);
  return null;
};
