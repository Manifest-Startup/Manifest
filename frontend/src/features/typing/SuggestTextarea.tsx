import React, { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";

import { countAccepted, hasKeyboard, isAcceptKey, showsKeyHint } from "./hint";
import { loadVocabulary, typingModel } from "./typingModel";

interface SuggestTextareaProps extends Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> {
  value: string;
  onValueChange: (value: string) => void;
}

/**
 * A text box that suggests the rest of the word or phrase in grey, as notes do. The suggestion is
 * drawn over the box by a copy of its text in the same type, so the value never contains it.
 */
const SuggestTextarea = forwardRef<HTMLTextAreaElement | null, SuggestTextareaProps>(function SuggestTextarea(
  { value, onValueChange, onKeyDown, onFocus, onBlur, onSelect, ...props },
  ref,
) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const copyRef = useRef<HTMLDivElement>(null);
  const [ghost, setGhost] = useState<{ after: string; text: string } | null>(null);
  useImperativeHandle<HTMLTextAreaElement | null, HTMLTextAreaElement | null>(ref, () => inputRef.current, []);
  // Anything else that changes the text (sent, dictated, another conversation) ends the suggestion.
  const shown = ghost && ghost.after === value ? ghost.text : "";

  // A suggestion never makes the box grow or scroll: one that doesn't fit isn't shown.
  useLayoutEffect(() => {
    const [input, copy] = [inputRef.current, copyRef.current];
    if (!input || !copy) return;
    copy.style.visibility = copy.scrollHeight > input.clientHeight + 1 ? "hidden" : "";
  }, [shown, value]);

  const change = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    const { value: next, selectionStart } = event.target;
    onValueChange(next);
    const typed = next.length - value.length;
    const composing = (event.nativeEvent as InputEvent).isComposing;
    const text =
      hasKeyboard() && !composing && typed > 0 && typed <= 2 && selectionStart === next.length
        ? typingModel().suggest(next.slice(next.lastIndexOf("\n") + 1))
        : "";
    setGhost(text ? { after: next, text } : null);
  };

  return (
    <div className="typing-box">
      <textarea
        {...props}
        ref={inputRef}
        value={value}
        onChange={change}
        onFocus={(event) => {
          void loadVocabulary();
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setGhost(null);
          onBlur?.(event);
        }}
        onSelect={(event) => {
          if (event.currentTarget.selectionStart !== value.length) setGhost(null);
          onSelect?.(event);
        }}
        onKeyDown={(event) => {
          const visible = shown && copyRef.current?.style.visibility !== "hidden";
          if (visible && !event.nativeEvent.isComposing) {
            if (isAcceptKey(event)) {
              event.preventDefault();
              onValueChange(value + shown);
              setGhost(null);
              countAccepted();
              return;
            }
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setGhost(null);
              return;
            }
          }
          onKeyDown?.(event);
        }}
      />
      {shown ? (
        <div ref={copyRef} className="typing-copy" aria-hidden="true">
          <span className="typing-copy-text">{value}</span>
          <span className="typing-ghost" data-testid="typing-ghost">
            {shown}
            {showsKeyHint() ? <kbd>tab</kbd> : null}
          </span>
        </div>
      ) : null}
    </div>
  );
});

export default SuggestTextarea;
