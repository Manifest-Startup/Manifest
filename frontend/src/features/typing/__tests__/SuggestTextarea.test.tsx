import React, { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";

import SuggestTextarea from "../SuggestTextarea";
import { loadVocabulary } from "../typingModel";

const onKeyDown = jest.fn();
const Box = () => {
  const [value, setValue] = useState("");
  return <SuggestTextarea aria-label="Message" value={value} onValueChange={setValue} onKeyDown={onKeyDown} />;
};
const box = () => screen.getByLabelText("Message") as HTMLTextAreaElement;
const type = (text: string) => {
  for (let i = box().value.length; i < text.length; i += 1) fireEvent.change(box(), { target: { value: text.slice(0, i + 1) } });
};

beforeEach(async () => {
  localStorage.clear();
  window.matchMedia = ((query: string) => ({ matches: query.includes("fine") })) as unknown as typeof window.matchMedia;
  await act(async () => loadVocabulary());
});

it("Tab takes the suggestion, and only a drawn one is swallowed", () => {
  render(<Box />);
  type("Our custo");
  expect(screen.getByTestId("typing-ghost").firstChild?.textContent).toBe("mer");
  expect(box().value).toBe("Our custo"); // never part of the text
  expect(fireEvent.keyDown(box(), { key: "Tab" })).toBe(false);
  expect(box().value).toBe("Our customer");
  expect(screen.queryByTestId("typing-ghost")).toBeNull();
  expect(fireEvent.keyDown(box(), { key: "Tab" })).toBe(true); // moves on as usual
});

it("Esc dismisses it and Enter still reaches the message box", () => {
  render(<Box />);
  type("Our custo");
  fireEvent.keyDown(box(), { key: "Escape" });
  expect(screen.queryByTestId("typing-ghost")).toBeNull();
  onKeyDown.mockClear();
  type("Our custom");
  fireEvent.keyDown(box(), { key: "Enter" });
  expect(onKeyDown).toHaveBeenCalledTimes(1);
  expect(box().value).toBe("Our custom");
});

it("stops teaching the key after three uses", () => {
  localStorage.setItem("manifest.typing.accepted", "2");
  render(<Box />);
  type("Our custo");
  expect(screen.getByTestId("typing-ghost").querySelector("kbd")).not.toBeNull();
  fireEvent.keyDown(box(), { key: "ArrowRight" });
  type("Our customer resea");
  expect(screen.getByTestId("typing-ghost").querySelector("kbd")).toBeNull();
});

it("shows nothing on a touch screen", () => {
  window.matchMedia = (() => ({ matches: false })) as unknown as typeof window.matchMedia;
  render(<Box />);
  type("Our custo");
  expect(screen.queryByTestId("typing-ghost")).toBeNull();
});
