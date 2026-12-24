import React, { useEffect } from "react";
import { createPortal } from "react-dom";

import { DeckSlide } from "./DeckSlide";
import type { DeckSlideContent } from "./deckSlides";

/** Every slide on its own page, handed to the browser's print dialog (Save as PDF), then gone. */
export const DeckPrint: React.FC<{ title: string; slides: DeckSlideContent[]; onDone: () => void }> = ({ title, slides, onDone }) => {
  useEffect(() => {
    const pageTitle = document.title;
    document.title = title; // the browser names the PDF after the page
    document.body.dataset.printingDeck = "true";
    window.addEventListener("afterprint", onDone);
    const frame = window.requestAnimationFrame(() => window.print());
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("afterprint", onDone);
      delete document.body.dataset.printingDeck;
      document.title = pageTitle;
    };
  }, [title, onDone]);

  return createPortal(
    <div className="manifest-deck-print" aria-hidden="true">
      {slides.map((slide, index) => (
        <DeckSlide key={index} slide={slide} deckTitle={title} number={index + 1} count={slides.length} />
      ))}
    </div>,
    document.body,
  );
};

export default DeckPrint;
