import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@apollo/client/react";

import Button from "features/common-ui/Button";
import LoadingState from "features/common-ui/LoadingState";
import { GET_SHARED_DECK } from "features/core/apollo/queries";

import { DeckSlide } from "./DeckSlide";
import { DeckStage } from "./DeckStage";
import { slidesOf } from "./deckSlides";

const PHONE = "(max-width: 700px) and (orientation: portrait)";

function useIsPhone(): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia?.(PHONE).matches ?? false);
  useEffect(() => {
    const media = window.matchMedia?.(PHONE);
    if (!media) return;
    const onChange = () => setMatches(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return matches;
}

/** What a person sees when they open a deck link: the slides, with no account and no app around them. */
const SharedDeckPage: React.FC<{ token: string }> = ({ token }) => {
  const { data, loading, error, refetch } = useQuery(GET_SHARED_DECK, { variables: { token }, fetchPolicy: "network-only" });
  const isPhone = useIsPhone();
  const deck = data?.sharedDeck;
  const slides = useMemo(() => (deck ? slidesOf(deck.title, deck.deck) : []), [deck]);

  useEffect(() => {
    if (deck) document.title = deck.title;
  }, [deck]);

  if (loading && !data) return <LoadingState variant="page" label="Opening the deck…" />;
  if (error) {
    return (
      <main className="manifest-deck-message">
        <h1>The deck didn't open</h1>
        <p>Check your connection and try again.</p>
        <div><Button variant="primary" onClick={() => refetch()}>Try again</Button></div>
      </main>
    );
  }
  if (!deck || slides.length === 0) {
    return (
      <main className="manifest-deck-message">
        <h1>This link is off</h1>
        <p>The person who shared this deck turned the link off, or the address is incomplete. Ask them for a new one.</p>
      </main>
    );
  }
  if (isPhone) {
    return (
      <main className="manifest-deck-scroll">
        {slides.map((slide, index) => (
          <DeckSlide key={index} slide={slide} deckTitle={deck.title} number={index + 1} count={slides.length} />
        ))}
      </main>
    );
  }
  return <main><DeckStage title={deck.title} slides={slides} /></main>;
};

export default SharedDeckPage;
