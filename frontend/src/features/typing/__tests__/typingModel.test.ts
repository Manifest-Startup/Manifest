import { TypingModel, forgetTyping, learnFromMessage, loadVocabulary, typingModel } from "../typingModel";
import { WORDS } from "../words";

const ready = () => {
  const model = new TypingModel();
  model.setVocabulary(WORDS.split(" "));
  return model;
};

describe("what comes next while typing", () => {
  it("finishes common words and leaves finished or very short ones alone", () => {
    const model = ready();
    expect(model.suggest("Our custo")).toBe("mer");
    expect(model.suggest("We did some resea")).toBe("rch");
    expect(model.suggest("a")).toBe("");
    expect(model.suggest("I see the ")).toBe("");
    expect(model.suggest("Use this form")).toBe("");
  });

  it("offers everyday phrases once the start is clear", () => {
    const model = ready();
    expect(model.suggest("Looking forward to hea")).toBe("ring from you");
    expect(model.suggest("Hi Ada. Let me know if ")).toMatch(/^you have any questions/);
    expect(model.suggest("We spoke to potential cust")).toBe("omers");
  });

  it("prefers the person's own words, spelled their way, and replaces what a note taught before", () => {
    const model = ready();
    model.learn("n1", "We call it TideLine. Then TideLine tells surfers about the wind, and surfers about the swell.");
    expect(model.suggest("Try Tide")).toBe("Line");
    expect(model.suggest("It helps surf")).toBe("ers");
    model.learn("n1", "Something else.");
    expect(model.suggest("Try TideL")).toBe("");
  });

  it("doesn't learn a half-typed word", () => {
    const model = ready();
    model.learn("n1", "The harbourmas");
    expect(model.suggest("the harb")).not.toContain("harbourmas".slice(4));
  });

  it("stays out of addresses, links, tags, numbers and other languages", () => {
    const model = ready();
    for (const text of ["mail ada@custo", "see example.custo", "#custo", "https://exa/custo", "12custo"]) {
      expect(model.suggest(text)).toBe("");
    }
    expect(model.suggest("Die Kunden wollen morgens schnell entscheiden, ob sie comp")).toBe("");
  });

  it("matches capitals", () => {
    expect(ready().suggest("CUSTO")).toBe("MER");
  });

  it("answers fast enough for every keystroke", () => {
    const model = ready();
    model.learn("long", "Surfers check the tide before they drive to the beach. ".repeat(400));
    const started = performance.now();
    for (let i = 0; i < 200; i += 1) model.suggest("We asked people what they compa");
    expect((performance.now() - started) / 200).toBeLessThan(5);
  });

  it("forgets everything on sign-out", async () => {
    await loadVocabulary();
    learnFromMessage("Meet me at Zanzaroo. Zanzaroo is by the pier.");
    expect(typingModel().suggest("at Zanz")).toBe("aroo");
    forgetTyping();
    await loadVocabulary();
    expect(typingModel().suggest("at Zanz")).toBe("");
  });
});
