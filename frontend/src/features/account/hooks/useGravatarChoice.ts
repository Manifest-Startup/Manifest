import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation } from "@apollo/client/react";

import { accountVar } from "features/core/apollo/localState";
import { GET_ACCOUNT, UPDATE_ACCOUNT } from "features/core/apollo/queries";
import { userFacingError } from "features/core/userFacingError";

/**
 * The Gravatar field on the account pages. Saving it is its own action: the server
 * turns a link, email, profile name or hash into the hash, and choosing a Gravatar
 * clears any uploaded picture so the Gravatar is what everyone sees.
 */
export function useGravatarChoice(savedHash: string | null | undefined) {
  const [updateAccount] = useMutation(UPDATE_ACCOUNT, {
    refetchQueries: [{ query: GET_ACCOUNT }],
    awaitRefetchQueries: true,
  });
  const [value, setValueState] = useState(savedHash ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  // Keep what the person pasted on screen after saving, rather than swapping it for the hash.
  const appliedHash = useRef<string | null>(null);
  const [appliedInput, setAppliedInput] = useState<string | null>(null);

  useEffect(() => {
    if (appliedHash.current !== null && appliedHash.current === (savedHash ?? "")) return;
    setValueState(savedHash ?? "");
  }, [savedHash]);

  const setValue = useCallback((next: string) => {
    setValueState(next);
    setMessage("");
    setFailed(false);
  }, []);

  const apply = useCallback(async () => {
    const input = value.trim();
    setSaving(true);
    setMessage("");
    setFailed(false);
    try {
      const { data } = await updateAccount({
        variables: { input: input ? { gravatarHash: input, profilePictureUrl: "" } : { gravatarHash: "" } },
      });
      const account = data?.updateAccount;
      if (account) {
        appliedHash.current = account.gravatarHash ?? "";
        setAppliedInput(input);
        accountVar({ accountData: account, loading: false, error: null });
      }
      setMessage(input ? "Your Gravatar is now your profile picture." : "Gravatar removed.");
    } catch (error) {
      setFailed(true);
      setMessage(userFacingError(error, "Couldn't save your Gravatar. Try again."));
    } finally {
      setSaving(false);
    }
  }, [updateAccount, value]);

  const lastSaved = appliedInput !== null && appliedHash.current === (savedHash ?? "") ? appliedInput : savedHash ?? "";
  const dirty = value.trim() !== lastSaved;

  return { value, setValue, apply, saving, message, failed, dirty };
}
