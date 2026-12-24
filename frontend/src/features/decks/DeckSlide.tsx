import React, { useLayoutEffect, useRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import type { DeckSlideContent } from "./deckSlides";

const SMALLEST_FIT = 0.5;

interface DeckSlideProps {
  slide: DeckSlideContent;
  deckTitle: string;
  number: number;
  count: number;
}

/** One 16:9 slide. Long text is set smaller, so a slide never loses its last lines. */
export const DeckSlide: React.FC<DeckSlideProps> = ({ slide, deckTitle, number, count }) => {
  const bodyRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    let fit = 1;
    body.style.setProperty("--fit", "1");
    while (fit > SMALLEST_FIT && body.scrollHeight > body.clientHeight + 1) {
      fit -= 0.05;
      body.style.setProperty("--fit", fit.toFixed(2));
    }
  }, [slide]);

  return (
    <article className="manifest-pitch-slide" data-cover={slide.cover} aria-label={`Slide ${number} of ${count}: ${slide.title}`}>
      <div>
        <h3>{slide.title}</h3>
        {slide.body ? (
          <div ref={bodyRef} className="manifest-pitch-body">
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              disallowedElements={["img"]}
              components={{
                a: ({ href, children }) => (
                  <a href={href} target="_blank" rel="noopener noreferrer nofollow">
                    {children}
                  </a>
                ),
              }}
            >
              {slide.body}
            </ReactMarkdown>
          </div>
        ) : null}
      </div>
      {slide.cover ? null : (
        <footer>
          <span>{deckTitle}</span>
          <span>{number}</span>
        </footer>
      )}
    </article>
  );
};

export default DeckSlide;
