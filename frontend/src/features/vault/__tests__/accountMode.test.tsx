import React from "react";
import { render, screen, waitFor } from "@testing-library/react";

const mockAccount = jest.fn();
jest.mock("../cloudSync", () => ({ graphqlCloud: () => ({ account: mockAccount }) }));
jest.mock("../runtime", () => ({ watchVault: () => undefined }));

/** The app as it starts with this storage: what it reads from is decided once, on load. */
const start = (storage: Record<string, string>) => {
  localStorage.clear();
  Object.entries(storage).forEach(([key, value]) => localStorage.setItem(key, value));
  let mode!: typeof import("../mode");
  let gate!: typeof import("../VaultGate");
  jest.isolateModules(() => {
    jest.doMock("react", () => React); // the same React the test renders with
    mode = require("../mode");
    gate = require("../VaultGate");
  });
  return { mode, VaultGate: gate.VaultGate };
};
const FOLDER = { "manifest.storage.v1": "vault" };
const SYNCED = { ...FOLDER, "manifest.vaultSync.v1": "on" };
const KNOWN = { ...SYNCED, "manifest.vaultSync.account.v1": "yes" };

beforeEach(() => {
  sessionStorage.clear();
  mockAccount.mockReset();
  Object.assign(window, { isSecureContext: true, showDirectoryPicker: jest.fn() });
});
afterEach(() => {
  delete (window as unknown as Record<string, unknown>).showDirectoryPicker;
  jest.restoreAllMocks();
});

it("a folder that syncs with a known account opens the whole app", () => {
  expect(start(KNOWN).mode.isVaultMode()).toBe(false);
  expect(start(KNOWN).mode.usesVaultFolder()).toBe(true);
});

it("the folder answers by itself with sync off, no known account, or no connection", () => {
  expect(start(FOLDER).mode.isVaultMode()).toBe(true);
  expect(start(SYNCED).mode.isVaultMode()).toBe(true);
  expect(start({ ...KNOWN, "manifest.vaultSync.v1": "off" }).mode.isVaultMode()).toBe(true);
  jest.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
  expect(start(KNOWN).mode.isVaultMode()).toBe(true);
});

it("doesn't change halfway through", () => {
  const { mode } = start(SYNCED);
  mode.rememberAccount(true);
  expect(mode.isVaultMode()).toBe(true);
});

it("the first start looks for the account and remembers it", async () => {
  mockAccount.mockResolvedValue({ userId: "u1", email: null });
  const { VaultGate } = start(SYNCED);
  render(<VaultGate client={{} as never}>app</VaultGate>);
  await waitFor(() => expect(localStorage.getItem("manifest.vaultSync.account.v1")).toBe("yes"));
});

it("signed out: opens the folder, and never asks again in this tab", async () => {
  mockAccount.mockResolvedValue(null);
  let { VaultGate } = start(SYNCED);
  const { unmount } = render(<VaultGate client={{} as never}>app</VaultGate>);
  await screen.findByRole("heading"); // the folder step
  expect(localStorage.getItem("manifest.vaultSync.account.v1")).toBeNull();
  unmount();
  mockAccount.mockClear();
  sessionStorage.setItem("manifest.vault.folderFirst", "yes");
  ({ VaultGate } = start(SYNCED));
  render(<VaultGate client={{} as never}>app</VaultGate>);
  await screen.findByRole("heading");
  expect(mockAccount).not.toHaveBeenCalled();
});
