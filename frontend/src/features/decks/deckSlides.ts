import { parsePitchDeckDocument, parseSlideTitle } from "features/ideas/utils/pitchDeckDocument";

export interface DeckSlideContent {
  title: string;
  body: string;
  cover: boolean;
}

/** Headings that name the slide's job, not the idea: the cover shows the idea's name instead. */
const COVER_LABEL = /^(title|cover|title slide|cover slide|intro|introduction)$/i;

export function slidesOf(title: string, deck: string): DeckSlideContent[] {
  return parsePitchDeckDocument(deck, title).sections.map((section, index) => {
    const { slideTitle } = parseSlideTitle(section.title, index);
    const cover = index === 0;
    return { title: cover && COVER_LABEL.test(slideTitle.trim()) ? title : slideTitle, body: section.body, cover };
  });
}
