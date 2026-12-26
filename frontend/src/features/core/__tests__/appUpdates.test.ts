import {
  applyNewBuildOnNavigation,
  checkForNewBuild,
  entryFromHtml,
  isNewBuildWaiting,
  refreshFailedFile,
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

  it("downloads a failed file again instead of trusting the saved copy", async () => {
    // jsdom has no AbortSignal.timeout.
    AbortSignal.timeout ??= () => new AbortController().signal;
    const fetchImpl = respond("");
    await refreshFailedFile(
      new TypeError("Failed to fetch dynamically imported module: https://manifeststartup.com/assets/AccountPage-Dt_m-1.js"),
      fetchImpl,
    );
    expect(fetchImpl).toHaveBeenCalledWith("/assets/AccountPage-Dt_m-1.js", expect.objectContaining({ cache: "reload" }));
    const offline = jest.fn(() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
    await expect(refreshFailedFile(new Error("Unable to preload CSS for /assets/a.css"), offline)).resolves.toBeUndefined();
    await refreshFailedFile(new Error("Importing a module script failed."), offline);
    expect(offline).toHaveBeenCalledTimes(1);
  });

  it("does nothing in development (no fingerprinted entry)", async () => {
    document.head.innerHTML = '<script type="module" src="/src/index.tsx"></script>';
    const fetchImpl = respond(page("/assets/index-NEW.js"));
    await expect(checkForNewBuild(fetchImpl)).resolves.toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
