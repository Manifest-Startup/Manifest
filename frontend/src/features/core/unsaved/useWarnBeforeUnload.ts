import { useEffect, useRef } from "react";

/**
 * Ask "Leave site?" only while `hasUnsavedChanges()` is true when the person tries to
 * leave. It is read at that moment, so callers can pass refs that change without
 * re-rendering (a pending autosave).
 */
export function useWarnBeforeUnload(hasUnsavedChanges: () => boolean): void {
  const check = useRef(hasUnsavedChanges);
  check.current = hasUnsavedChanges;

  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!check.current()) {
        return;
      }
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);
}
