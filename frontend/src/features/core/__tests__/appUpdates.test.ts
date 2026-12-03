import {
  applyNewBuildOnNavigation,
  checkForNewBuild,
  entryFromHtml,
  isNewBuildWaiting,
  resetUpdateStateForTests,
} from "../appUpdates";

const page = (entry: string) =>
  `<!doctype html><html><head><script type="module" crossorigin src="${entry}"></script>` +
  `<link rel="modulepreload" href="/assets/vendor-1.js"></head><body></body></html>`;

const respond = (html: string) =>
  jest.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve(html) } as Response)) as unknown as typeof fetch;

describe("appUpdates", () => {
  beforeEach(() => {
    resetUpdateStateForTests();
    document.head.innerHTML = '<script type="module" src="/assets/index-OLD.js"></script>';
    window.sessionStorage.clear();
  });

  it("reads the entry script from a page", () => {
    expect(entryFromHtml(page("/assets/index-NEW.js"))).toBe("/assets/index-NEW.js");
    expect(entryFromHtml("<script src='/x.js'></script>")).toBeNull();
  });

  it("stays put when the server serves the running build", async () => {
    await expect(checkForNewBuild(respond(page("/assets/index-OLD.js")))).resolves.toBe(false);
    expect(applyNewBuildOnNavigation()).toBe(false);
  });

  it("notices a new release and ignores network failures", async () => {
    const failing = jest.fn(() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
    await expect(checkForNewBuild(failing)).resolves.toBe(false);
    await expect(checkForNewBuild(respond(page("/assets/index-NEW.js")))).resolves.toBe(true);
    expect(isNewBuildWaiting()).toBe(true);
  });

  it("does nothing in development (no fingerprinted entry)", async () => {
    document.head.innerHTML = '<script type="module" src="/src/index.tsx"></script>';
    const fetchImpl = respond(page("/assets/index-NEW.js"));
    await expect(checkForNewBuild(fetchImpl)).resolves.toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
