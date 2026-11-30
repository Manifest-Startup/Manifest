import { renderHook } from "@testing-library/react";

import { useWarnBeforeUnload } from "../useWarnBeforeUnload";

const leave = () => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("useWarnBeforeUnload", () => {
  it("warns only while there are unsaved changes, checked when leaving", () => {
    let dirty = false;
    const { unmount } = renderHook(() => useWarnBeforeUnload(() => dirty));
    expect(leave()).toBe(false);
    dirty = true;
    expect(leave()).toBe(true);
    unmount();
    expect(leave()).toBe(false);
  });
});
