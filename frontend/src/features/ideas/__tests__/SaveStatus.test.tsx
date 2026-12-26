import { act, render, screen } from "@testing-library/react";

import { editorStatusVar } from "features/core/apollo/localState";
import { SaveStatus } from "../components/SaveStatus";

afterEach(() => act(() => void editorStatusVar("idle")));

it("says in one word whether the note is saved", () => {
  render(<SaveStatus />);
  const status = screen.getByRole("status");
  expect(status).toHaveTextContent(/^Saved$/);
  act(() => void editorStatusVar("typing"));
  expect(status).toHaveTextContent(/^Edited$/);
  act(() => void editorStatusVar("saving"));
  expect(status).toHaveTextContent(/^Saving…$/);
  act(() => void editorStatusVar("error"));
  expect(status).toHaveTextContent(/^Not saved$/);
});
