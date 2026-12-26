import { bodyParagraphs, isLongBody } from "../messageBody";

const link = (text: string, url = "https://bank.example/x") => ({ __typename: "InboxTextSegment" as const, text, url });
const text = (value: string) => ({ __typename: "InboxTextSegment" as const, text: value, url: null });
const shown = (body: Parameters<typeof bodyParagraphs>[0]) =>
  bodyParagraphs(body).map((paragraph) => paragraph.map((segment) => segment.text).join(""));

describe("bodyParagraphs", () => {
  it("shows a site's repeated unnamed links once, and keeps a named link apart from the next", () => {
    expect(
      shown([
        link("bank.example ↗", "https://bank.example/1"),
        link("bank.example ↗", "https://bank.example/2"),
        text(" "),
        link("bank.example ↗", "https://bank.example/3"),
        text("\n\nBalance alert\n\n\n\n"),
        link("See your balance"),
        link("bank.example ↗"),
        text("\n \u200c \n\nHere are the details:\n"),
      ]),
    ).toEqual(["bank.example ↗", "Balance alert", "See your balance bank.example ↗", "Here are the details:"]);
  });

  it("keeps links with their own names, single line breaks and links between words", () => {
    expect(shown([text("Hi,\nsee "), link("the plan"), text(" and "), link("the plan"), text(".")])).toEqual([
      "Hi,\nsee the plan and the plan.",
    ]);
    expect(shown([link("Yes"), link("No")])).toEqual(["Yes No"]);
  });

  it("keeps every address and never shows an empty paragraph", () => {
    expect(bodyParagraphs([text("\n\n"), link("Track it", "https://shop.example/t"), text("\n\n")])).toEqual([
      [{ text: "Track it", url: "https://shop.example/t" }],
    ]);
    expect(bodyParagraphs([text(" \n ")])).toEqual([]);
  });
});

it("shortens only bodies that really are long, not ones with many blank lines", () => {
  expect(isLongBody(bodyParagraphs([text("One\n\n\n\n\nTwo\n\n\n\n\nThree\n\n\n\n")]))).toBe(false);
  expect(isLongBody(bodyParagraphs([text("word ".repeat(260))]))).toBe(true);
});
