import { stripFrontMatter } from "../MarkdownDocument";

describe("stripFrontMatter", () => {
  it("removes leading YAML front matter", () => {
    const md = '---\ntitle: "About Manifest"\ncanonical: "https://manifeststartup.com/about"\n---\n\n# About Manifest\n';
    expect(stripFrontMatter(md)).toBe("# About Manifest\n");
  });

  it("leaves markdown without front matter and later rules alone", () => {
    const md = "# Title\n\n---\n\nText";
    expect(stripFrontMatter(md)).toBe(md);
  });
});
