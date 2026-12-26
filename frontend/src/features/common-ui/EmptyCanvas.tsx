import React, { useId } from "react";

interface EmptyCanvasProps {
  /** What the drawing shows: note pages (ideas) or chat bubbles (messages). */
  art: "pages" | "bubbles";
  title: string;
  copy: string;
  /** The one thing to do from here. */
  children: React.ReactNode;
}

/** The calm canvas beside a list when nothing in it is open: a small fanned drawing, a line and one action. */
const EmptyCanvas: React.FC<EmptyCanvasProps> = ({ art, title, copy, children }) => {
  const titleId = useId();
  return (
    <section className="manifest-empty" aria-labelledby={titleId}>
      <div className="manifest-empty-inner">
        <div className={`manifest-empty-art manifest-empty-${art}`} aria-hidden="true">
          <span />
          <span />
          <span><i /><i /><i /><i /></span>
        </div>
        <h2 id={titleId} className="manifest-empty-title">{title}</h2>
        <p className="manifest-empty-copy">{copy}</p>
        <div className="manifest-empty-action">{children}</div>
      </div>
    </section>
  );
};

export default EmptyCanvas;
