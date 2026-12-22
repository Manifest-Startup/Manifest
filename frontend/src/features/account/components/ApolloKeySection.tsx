import React, { useState } from "react";
import { useMutation, useQuery } from "@apollo/client/react";

import Button from "features/common-ui/Button";
import Input from "features/common-ui/Input";
import {
  DISCONNECT_INTEGRATION,
  GET_APOLLO_KEY_STATUS,
  REMOVE_APOLLO_API_KEY,
  SAVE_APOLLO_API_KEY,
} from "features/core/apollo/queries";
import { userFacingError } from "features/core/userFacingError";
import InlineMessage from "features/common-ui/InlineMessage";

/** Where Sign in with Apollo stores its token (separate from a saved key). */
const APOLLO_SIGN_IN_SERVICE_ID = "apollo_oauth";

/**
 * Apollo.io for finding potential customers, on the person's own Apollo account and credits.
 * Where the server has Sign in with Apollo switched on, that is the way to connect: the person
 * approves Manifest on Apollo's own page and nobody pastes a key. A key saved earlier keeps
 * working (verified, encrypted, only its last four characters shown) until they remove it.
 */
const ApolloKeySection: React.FC = () => {
  const { data, loading } = useQuery(GET_APOLLO_KEY_STATUS, { fetchPolicy: "cache-and-network" });
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const options = { refetchQueries: [{ query: GET_APOLLO_KEY_STATUS }], errorPolicy: "all" as const };
  const [saveKey, { loading: saving }] = useMutation(SAVE_APOLLO_API_KEY, options);
  const [removeKey, { loading: removing }] = useMutation(REMOVE_APOLLO_API_KEY, options);

  const [disconnect, { loading: disconnecting }] = useMutation(DISCONNECT_INTEGRATION, options);
  const [starting, setStarting] = useState(false);

  const status = data?.apolloKeyStatus;
  const connected = Boolean(status?.connected);
  const signedIn = status?.method === "sign_in";
  const hasKey = Boolean(status?.last4);
  const signInAvailable = Boolean(status?.signInAvailable);

  // Same flow as the other partner sign-ins: the server returns Apollo's consent page and the
  // callback lands back on /account.
  const onSignIn = async () => {
    setError(null);
    setNotice(null);
    setStarting(true);
    try {
      const response = await fetch("/auth/apollo/start", { method: "GET", credentials: "include" });
      const body = response.headers.get("content-type")?.includes("application/json")
        ? await response.json()
        : {};
      if (!response.ok || !body.auth_url) {
        setError(body.message || body.detail || "Couldn't open Apollo's sign-in. Try again.");
        setStarting(false);
        return;
      }
      window.location.assign(body.auth_url);
    } catch (err) {
      setError(userFacingError(err, "Couldn't open Apollo's sign-in. Try again."));
      setStarting(false);
    }
  };

  const onDisconnect = async () => {
    setError(null);
    setNotice(null);
    try {
      const result = await disconnect({ variables: { serviceId: APOLLO_SIGN_IN_SERVICE_ID } });
      if (result?.error) {
        setError(result.error.message);
        return;
      }
      setNotice("Apollo.io sign-in disconnected.");
    } catch (err) {
      setError(userFacingError(err, "Couldn't disconnect Apollo.io. Try again."));
    }
  };

  const onSave = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const result = await saveKey({ variables: { apiKey: apiKey.trim() } });
      if (result?.error || !result?.data?.saveApolloApiKey) {
        setError(result?.error?.message || "Couldn't save the key. Try again.");
        return;
      }
      setApiKey("");
      setNotice("Key verified and saved. Prospect searches now use your Apollo.io account.");
    } catch (err) {
      setError(userFacingError(err, "Couldn't save the key. Try again."));
    }
  };

  const onRemove = async () => {
    setError(null);
    setNotice(null);
    try {
      const result = await removeKey();
      if (result?.error) {
        setError(result.error.message);
        return;
      }
      setNotice("Key removed. Prospects now come from web search only.");
    } catch (err) {
      setError(userFacingError(err, "Couldn't remove the key. Try again."));
    }
  };

  return (
    <div className="space-y-4" data-testid="apollo-key-section">
      <p className="text-sm text-gray500 dark:text-gray400" aria-live="polite">
        {loading && !status
          ? "Checking your Apollo.io connection…"
          : signedIn
            ? "Connected: signed in with Apollo."
            : connected
              ? `Connected: Apollo.io key ending in ${status?.last4}.`
              : "Optional. Without it, potential customers come from web search."}
      </p>

      {signInAvailable ? (
        <div className="flex flex-wrap items-center gap-3">
          {signedIn ? (
            <Button type="button" variant="secondary" onClick={onDisconnect} disabled={disconnecting}>
              {disconnecting ? "Disconnecting…" : "Disconnect Apollo.io"}
            </Button>
          ) : (
            <Button type="button" onClick={onSignIn} disabled={starting}>
              {starting ? "Opening Apollo…" : "Connect with Apollo"}
            </Button>
          )}
        </div>
      ) : null}

      {signInAvailable && !hasKey ? null : (
      <form onSubmit={onSave} className="space-y-3">
        <Input
          id="apollo-api-key"
          name="apolloApiKey"
          label={connected ? "Replace your Apollo.io API key" : "Apollo.io API key"}
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setApiKey(e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={!apiKey.trim() || saving}>
            {saving ? "Verifying…" : connected ? "Replace key" : "Save key"}
          </Button>
          {connected ? (
            <Button type="button" variant="secondary" onClick={onRemove} disabled={removing}>
              {removing ? "Removing…" : "Remove key"}
            </Button>
          ) : null}
          <a
            className="text-sm underline text-gray500 dark:text-gray400"
            href="https://docs.apollo.io/docs/create-api-key"
            target="_blank"
            rel="noreferrer"
          >
            How to get an Apollo.io key
          </a>
        </div>
      </form>
      )}

      {error ? <InlineMessage tone="error">{error}</InlineMessage> : null}
      {notice ? <InlineMessage tone="success">{notice}</InlineMessage> : null}
    </div>
  );
};

export default ApolloKeySection;
