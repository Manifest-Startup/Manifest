import type { LandscapeItem } from "features/core/apollo/operationTypes";
import { mixResults } from "../utils/landscape";

const item = (source: string, title: string): LandscapeItem => ({
  kind: "product",
  title,
  source,
  url: null,
  snippet: null,
  year: null,
  metric: null,
  ideaId: null,
});

describe("mixResults", () => {
  it("interleaves sources so the top rows mix products, launches and papers", () => {
    const mixed = mixResults([
      item("OpenAlex", "paper 1"),
      item("OpenAlex", "paper 2"),
      item("Hacker News", "launch 1"),
      item("GitHub", "repo 1"),
      item("Hacker News", "launch 2"),
    ]);
    expect(mixed.map((i) => i.title)).toEqual(["launch 1", "repo 1", "paper 1", "launch 2", "paper 2"]);
  });
});
