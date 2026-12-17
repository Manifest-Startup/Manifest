import fs from "fs";
import path from "path";

import {
  captureInstallPrompt,
  detectInstallPlatform,
  promptInstall,
  resetInstallStateForTests,
} from "../installApp";

const CHROME_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SAFARI_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";

describe("detectInstallPlatform", () => {
  it.each([
    [CHROME_MAC, 0, "chromium"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0", 0, "chromium"],
    [SAFARI_MAC, 0, "safari-mac"],
    [SAFARI_MAC, 5, "iphone"], // iPadOS
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile Safari/604.1", 5, "iphone"],
    ["Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36", 5, "android"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 14.0; rv:133.0) Gecko/20100101 Firefox/133.0", 0, "other"],
  ])("%s → %s", (ua, touch, expected) => {
    expect(detectInstallPlatform(ua, touch)).toBe(expected);
  });
});

describe("promptInstall", () => {
  beforeEach(() => resetInstallStateForTests());

  it("is unavailable until the browser offers an install", async () => {
    await expect(promptInstall()).resolves.toBe("unavailable");
  });

  it("uses the captured prompt once", async () => {
    captureInstallPrompt();
    const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & Record<string, unknown>;
    event.prompt = jest.fn(() => Promise.resolve());
    event.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);

    await expect(promptInstall()).resolves.toBe("accepted");
    expect(event.prompt).toHaveBeenCalledTimes(1);
    await expect(promptInstall()).resolves.toBe("unavailable");
  });
});

/**
 * Parity guard: the installed app is the website (public/manifest.json → the same build).
 * These fail if the install path drifts from the app.
 */
describe("installed app stays the website", () => {
  const root = path.resolve(__dirname, "../../../..");
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "public/manifest.json"), "utf8"));
  const indexHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const appRoutes = fs.readFileSync(path.join(root, "src/App.tsx"), "utf8");

  it("is linked from the page and installable", () => {
    expect(indexHtml).toContain('<link rel="manifest" href="/manifest.json"');
    expect(manifest.id).toBe("/"); // changing it would orphan everyone's installed app
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    const sizes = manifest.icons.map((icon: { sizes: string }) => icon.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  });

  it("only points at files and routes the website has", () => {
    for (const icon of manifest.icons) {
      expect(fs.existsSync(path.join(root, "public", icon.src))).toBe(true);
    }
    for (const shortcut of manifest.shortcuts) {
      expect(shortcut.url.startsWith("/")).toBe(true);
      expect(appRoutes).toContain(`path="${shortcut.url}"`);
    }
    expect(appRoutes).toContain('path="/download"');
  });
});

describe("inside the Manifest app (ADR 0030)", () => {
  it("counts as installed, so no install prompt shows", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { isRunningAsApp } = require("../installApp");
    const spy = jest
      .spyOn(window.navigator, "userAgent", "get")
      .mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 ManifestApp/1.0.0");
    expect(isRunningAsApp()).toBe(true);
    spy.mockReturnValue(SAFARI_MAC);
    expect(isRunningAsApp()).toBe(false);
    spy.mockRestore();
  });
});
