import { render } from "@testing-library/react";
import { readdirSync, readFileSync } from "fs";
import { join, relative } from "path";
import { HeartIcon, HistoryIcon, ICON_SIZES, type IconSize } from "../icons";

const SRC = join(__dirname, "../../..");
/** The logo and the two charts are drawings, not icons. */
const DRAWINGS = ["features/common-ui/ManifestLogo.tsx", "features/ideas/components/InsightVisuals.tsx"];

const components = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : components(path);
    return entry.name.endsWith(".tsx") ? [path] : [];
  });

describe("icons", () => {
  it("draws every size with the same line thickness", () => {
    for (const size of Object.keys(ICON_SIZES) as IconSize[]) {
      const { container } = render(<HistoryIcon size={size} />);
      const svg = container.querySelector("svg")!;
      expect(svg).toHaveAttribute("width", String(ICON_SIZES[size]));
      expect(svg).toHaveAttribute("aria-hidden", "true");
      expect((Number(svg.getAttribute("stroke-width")) * ICON_SIZES[size]) / 24).toBeCloseTo(1.6, 1);
    }
  });

  it("fills only when asked", () => {
    expect(render(<HeartIcon />).container.querySelector("svg")).toHaveAttribute("fill", "none");
    expect(render(<HeartIcon filled />).container.querySelector("svg")).toHaveAttribute("fill", "currentColor");
  });

  it("is the only place icons come from", () => {
    const strays = components(SRC)
      .map((path) => relative(SRC, path))
      .filter((path) => path !== "features/common-ui/icons.tsx" && !DRAWINGS.includes(path))
      .filter((path) => /<svg\b|from ["']react-icons\//.test(readFileSync(join(SRC, path), "utf8")));
    expect(strays).toEqual([]);
  });
});
