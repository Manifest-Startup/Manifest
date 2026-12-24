import React, { useCallback, useEffect, useRef, useState } from "react";

import { ChevronLeftIcon, ChevronRightIcon } from "features/common-ui/icons";
import { DeckSlide } from "./DeckSlide";
import type { DeckSlideContent } from "./deckSlides";

interface DeckStageProps {
  title: string;
  slides: DeckSlideContent[];
  startAt?: number;
  /** Shown as "Done" when the deck was opened over something else. */
  onClose?: () => void;
}

const SWIPE = 48;

/** The deck on the whole window: arrow keys, space, swipe or the buttons change slides. */
export const DeckStage: React.FC<DeckStageProps> = ({ title, slides, startAt = 0, onClose }) => {
  const [index, setIndex] = useState(startAt);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const touchX = useRef<number | null>(null);
  const last = slides.length - 1;
  const go = useCallback((step: number) => setIndex((i) => Math.min(Math.max(i + step, 0), last)), [last]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const onControl = event.target instanceof Element && event.target.closest("a, button");
      if (event.key === "ArrowRight" || event.key === "PageDown") go(1);
      else if (event.key === "ArrowLeft" || event.key === "PageUp") go(-1);
      else if (event.key === " " && !onControl) go(event.shiftKey ? -1 : 1);
      else if (event.key === "Home") setIndex(0);
      else if (event.key === "End") setIndex(last);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, last]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      if (document.fullscreenElement) void document.exitFullscreen?.();
    };
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stageRef.current?.requestFullscreen?.().catch(() => undefined);
  };

  return (
    <div ref={stageRef} className="manifest-deck-stage">
      <div
        className="manifest-deck-stage-slide"
        aria-live="polite"
        onTouchStart={(event) => (touchX.current = event.touches[0]?.clientX ?? null)}
        onTouchEnd={(event) => {
          const moved = touchX.current === null ? 0 : event.changedTouches[0].clientX - touchX.current;
          if (Math.abs(moved) > SWIPE) go(moved < 0 ? 1 : -1);
          touchX.current = null;
        }}
      >
        <DeckSlide key={index} slide={slides[index]} deckTitle={title} number={index + 1} count={slides.length} />
      </div>
      <div className="manifest-deck-bar">
        <div><span>{title}</span></div>
        <div>
          <button type="button" className="manifest-deck-button" aria-label="Previous slide" disabled={index === 0} onClick={() => go(-1)}>
            <ChevronLeftIcon className="h-[18px] w-[18px]" strokeWidth={1.8} />
          </button>
          <span className="manifest-deck-count">{index + 1} of {slides.length}</span>
          <button type="button" className="manifest-deck-button" aria-label="Next slide" disabled={index === last} onClick={() => go(1)}>
            <ChevronRightIcon className="h-[18px] w-[18px]" strokeWidth={1.8} />
          </button>
        </div>
        <div>
          {document.fullscreenEnabled ? (
            <button type="button" className="manifest-deck-button" onClick={toggleFullscreen}>
              {isFullscreen ? "Exit full screen" : "Full screen"}
            </button>
          ) : null}
          {onClose ? (
            <button type="button" className="manifest-deck-button" onClick={onClose}>Done</button>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default DeckStage;
