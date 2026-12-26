import { SCROLLBAR_LINGER_MS, showScrollbarsWhileScrolling } from "../scrollbars";

describe("scroll bars", () => {
  it("are marked visible only while a pane scrolls", () => {
    jest.useFakeTimers();
    const pane = document.body.appendChild(document.createElement("div"));
    const stop = showScrollbarsWhileScrolling();
    expect(pane).not.toHaveAttribute("data-scrolling");
    pane.dispatchEvent(new Event("scroll"));
    jest.advanceTimersByTime(SCROLLBAR_LINGER_MS - 1);
    pane.dispatchEvent(new Event("scroll")); // still scrolling: the wait starts again
    jest.advanceTimersByTime(SCROLLBAR_LINGER_MS - 1);
    expect(pane).toHaveAttribute("data-scrolling");
    jest.advanceTimersByTime(1);
    expect(pane).not.toHaveAttribute("data-scrolling");
    stop();
    jest.useRealTimers();
  });
});
