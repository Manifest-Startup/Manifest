import React, { useCallback, useEffect, useState } from "react";
import {
  accountKnown,
  chooseVaultFolder,
  cloudSyncEnabled,
  folderFirst,
  isVaultMode,
  loadVaultHandle,
  rememberAccount,
  switchToCloudStorage,
  usesVaultFolder,
  vaultPermission,
} from "./mode";
import type { ApolloClient } from "@apollo/client";

type State = { kind: "checking" } | { kind: "ready" } | { kind: "allow"; name: string } | { kind: "missing" };

/** How long to wait, once, for the account before opening the folder on its own. */
const ACCOUNT_WAIT_MS = 4000;

/** A folder that syncs with a signed-in account, but hasn't opened on it here yet. */
async function findAccount(): Promise<boolean> {
  if (!isVaultMode() || !cloudSyncEnabled() || accountKnown() || folderFirst() || !navigator.onLine) return false;
  const { graphqlCloud } = await import("./cloudSync");
  const late = new Promise<null>((resolve) => window.setTimeout(resolve, ACCOUNT_WAIT_MS, null));
  return Boolean(await Promise.race([graphqlCloud().account(), late]));
}

/**
 * With a vault folder, the app waits until the browser may read the vault folder again: after a
 * restart, Chrome asks for one click before a site can reopen a folder. Cloud mode renders
 * straight through.
 */
export const VaultGate: React.FC<{ client: ApolloClient; children: React.ReactNode }> = ({ client, children }) => {
  const vault = usesVaultFolder();
  const [state, setState] = useState<State>(vault ? { kind: "checking" } : { kind: "ready" });

  const start = useCallback(() => {
    setState({ kind: "ready" });
    void import("./runtime").then(({ watchVault }) => watchVault(client));
    // Opens without a connection next time (app files only; the ideas are in the folder).
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/vault-sw.js").catch(() => undefined);
    }
  }, [client]);

  useEffect(() => {
    if (!vault) return;
    let alive = true;
    void (async () => {
      if (await findAccount().catch(() => false)) {
        if (!alive) return;
        rememberAccount(true);
        if (accountKnown()) return window.location.reload(); // starts on the account from now on
      }
      if (!alive) return;
      const handle = await loadVaultHandle();
      if (!alive) return;
      if (!handle) return setState({ kind: "missing" });
      const permission = await vaultPermission(handle);
      if (!alive) return;
      if (permission === "granted") start();
      else setState({ kind: "allow", name: handle.name });
    })();
    return () => {
      alive = false;
    };
  }, [vault, start]);

  if (state.kind === "ready") return <>{children}</>;
  if (state.kind === "checking") return null;

  const allow = async () => {
    const handle = await loadVaultHandle();
    if (handle && (await vaultPermission(handle, true)) === "granted") start();
  };
  const choose = async () => {
    if (await chooseVaultFolder()) window.location.reload();
  };
  const cloud = () => {
    switchToCloudStorage();
    window.location.reload();
  };

  return (
    <main className="manifest-vault-gate" aria-labelledby="vault-gate-title">
      <div>
        <p className="manifest-vault-gate__eyebrow">Your vault</p>
        <h1 id="vault-gate-title">
          {state.kind === "allow" ? `Open “${state.name}”` : "Choose your vault folder"}
        </h1>
        <p>
          {state.kind === "allow"
            ? "Your ideas are Markdown files in this folder. Allow Manifest to open it again in this browser."
            : "This browser no longer remembers your vault folder. Pick it again; nothing in it has changed."}
        </p>
        <div className="manifest-vault-gate__actions">
          <button type="button" className="manifest-vault-primary" onClick={state.kind === "allow" ? allow : choose}>
            {state.kind === "allow" ? "Open vault" : "Choose folder…"}
          </button>
          <button type="button" className="manifest-vault-link" onClick={cloud}>
            Use my Manifest account instead
          </button>
        </div>
      </div>
    </main>
  );
};

export default VaultGate;
