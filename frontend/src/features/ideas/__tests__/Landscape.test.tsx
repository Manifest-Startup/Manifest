import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { landscapePanelRequestVar, landscapeVar } from "features/core/apollo/localState";
import type { IdeaLandscape } from "features/core/apollo/operationTypes";
import { LandscapeExplorer, LandscapeStrip, landscapeSentence } from "../components/Landscape";
import { highlights, sortByKind } from "../utils/landscape";

jest.mock("features/core/apollo/client", () => ({ client: { query: jest.fn() } }));

const mockAppend = jest.fn(() => true);
jest.mock("features/ideas/utils/noteDictation", () => ({
  appendCitationToNote: (...args: unknown[]) => mockAppend(...(args as [])),
}));

const landscape: IdeaLandscape = {
  query: "meal plan receipt",
  terms: ["meal plan", "receipt"],
  aiAvailable: false,
  items: [
    { kind: "research", title: "Meal planning and food waste", source: "OpenAlex", url: "https://doi.org/1", snippet: null, year: 2024, metric: "8 citations", ideaId: null },
    { kind: "product", title: "Eat This Much", source: "Hacker News", url: "https://eatthismuch.com", snippet: null, year: 2013, metric: "747 points", ideaId: null },
    { kind: "product", title: "fridge-planner", source: "GitHub", url: "https://github.com/x/fridge-planner", snippet: "Tracks your fridge", year: 2026, metric: null, ideaId: null },
    { kind: "idea", title: "Pantry-aware list", source: "Manifest", url: "/ideas/x1", snippet: null, year: 2026, metric: null, ideaId: "x1" },
  ],
  sources: [
    { name: "OpenAlex", ok: true, count: 1 },
    { name: "Hacker News", ok: true, count: 1 },
    { name: "GitHub", ok: false, count: 0 },
  ],
};

const renderWithRouter = (node: React.ReactElement) => render(<MemoryRouter>{node}</MemoryRouter>);

describe("Landscape", () => {
  beforeEach(() => {
    act(() => {
      landscapeVar({ "idea-1": { loading: false, error: null, data: landscape, customQuery: "" } });
    });
    mockAppend.mockClear();
  });

  it("summarises the landscape in a sentence", () => {
    expect(landscapeSentence(landscape.items)).toBe("2 products, 1 paper and 1 idea on Manifest");
  });

  it("orders products first and picks highlights from different sources", () => {
    expect(sortByKind(landscape.items).map((i) => i.kind)).toEqual(["product", "product", "idea", "research"]);
    expect(new Set(highlights(landscape.items, 3).map((i) => i.source)).size).toBe(3);
  });

  it("shows the strip inside the note and opens the panel on Explore", () => {
    renderWithRouter(<LandscapeStrip ideaId="idea-1" />);
    expect(screen.getByText(/2 products, 1 paper and 1 idea on Manifest match meal plan, receipt/)).toBeInTheDocument();
    const before = landscapePanelRequestVar();
    fireEvent.click(screen.getByRole("button", { name: "Explore" }));
    expect(landscapePanelRequestVar()).toBe(before + 1);
  });

  it("shows the search terms, filters by kind, cites into the note and names every source", () => {
    renderWithRouter(<LandscapeExplorer ideaId="idea-1" />);

    expect(screen.getByText("From your note")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "meal plan" })).toBeInTheDocument();
    expect(screen.getByText(/GitHub unavailable/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Papers/ }));
    expect(screen.getByText("Meal planning and food waste")).toBeInTheDocument();
    expect(screen.queryByText("Eat This Much")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cite Meal planning and food waste in your note" }));
    expect(mockAppend).toHaveBeenCalledWith("Meal planning and food waste", "https://doi.org/1", "OpenAlex");
  });

  it("renders nothing before a search has run", () => {
    act(() => {
      landscapeVar({});
    });
    const { container } = renderWithRouter(<LandscapeStrip ideaId="idea-1" />);
    expect(container).toBeEmptyDOMElement();
  });
});
