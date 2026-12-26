import React, { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { ArrowUpIcon } from "features/common-ui/icons";
import SuggestTextarea from "features/typing/SuggestTextarea";
import { learnFromMessage } from "features/typing/typingModel";

/** The composer grows with the text up to six lines, like Open Media's. */
const COMPOSER_LINE = 24;
const COMPOSER_MAX_LINES = 6;

interface InboxComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  placeholder: string;
  label: string;
  /** Shown under the box, before the keyboard hint. */
  hint?: React.ReactNode;
  disabled?: boolean;
  sending?: boolean;
}

/** The message box at the bottom of every conversation: the same in a chat, an email and an outreach. */
const InboxComposer = forwardRef<HTMLTextAreaElement | null, InboxComposerProps>(function InboxComposer(
  { value, onChange, onSend, placeholder, label, hint, disabled, sending },
  ref,
) {
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle<HTMLTextAreaElement | null, HTMLTextAreaElement | null>(ref, () => inputRef.current, []);

  // Grow with the text (and shrink back), measured from zero each time.
  useLayoutEffect(() => {
    const node = inputRef.current;
    if (!node) return;
    node.style.height = "0px";
    // Empty: one line (a long placeholder must not make it taller).
    const content = value ? node.scrollHeight : 0;
    const height = Math.min(Math.max(content, COMPOSER_LINE + 12), COMPOSER_LINE * COMPOSER_MAX_LINES + 12);
    node.style.height = `${height}px`;
    node.style.overflowY = node.scrollHeight > height ? "auto" : "hidden";
  }, [value]);

  const canSend = Boolean(value.trim()) && !disabled && !sending;
  const send = () => {
    learnFromMessage(value);
    onSend();
  };
  return (
    <div className="om-composer">
      <div className="om-composer-shell" data-busy={sending || undefined}>
        <SuggestTextarea
          ref={inputRef}
          value={value}
          rows={1}
          disabled={disabled}
          onValueChange={onChange}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (canSend) send();
            }
          }}
          placeholder={placeholder}
          aria-label={label}
          data-dictation
          data-testid="inbox-composer"
        />
        <button type="button" className="om-send" onClick={send} disabled={!canSend} aria-label="Send" data-testid="inbox-send">
          <ArrowUpIcon />
        </button>
      </div>
      <p className="om-composer-hint">
        {hint}
        <span className="om-composer-keys">Enter to send · Shift+Enter for a new line</span>
      </p>
    </div>
  );
});

export default InboxComposer;
