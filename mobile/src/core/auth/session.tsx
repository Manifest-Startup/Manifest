import { useIsRestoring } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import * as API from '../api/operations';
import { onSignedOut } from '../api/client';
import { APIError, isAPIError, messageFor } from '../api/errors';
import type { User } from '../api/types';
import { clearQueryCache, queryClient } from '../query/client';
import { keys } from '../query/keys';
import * as OAuth from './oauth';
import { tokenStore } from './token-store';

export type SessionPhase = 'launching' | 'signedOut' | 'signedIn';

interface SessionValue {
  phase: SessionPhase;
  user: User | null;
  isGuest: boolean;
  isWorking: boolean;
  error: string | null;
  signIn: () => Promise<void>;
  continueAsGuest: () => Promise<void>;
  signOut: () => Promise<void>;
  setUser: (user: User) => void;
  clearError: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

/** Guest workspaces use a synthetic address. */
export const isGuestUser = (user: User | null) => !!user && user.email.endsWith('@guest.manifest');

/** Who is signed in, and the transitions between signed out, guest and member. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<SessionPhase>('launching');
  const [user, setUserState] = useState<User | null>(null);
  const [isWorking, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isRestoring = useIsRestoring();

  const setUser = useCallback((next: User) => {
    setUserState(next);
    queryClient.setQueryData(keys.me, next);
  }, []);

  const resetLocalState = useCallback(async () => {
    await tokenStore.store(null);
    await clearQueryCache();
    setUserState(null);
    setPhase('signedOut');
  }, []);

  const loadUser = useCallback(async () => {
    const fresh = await API.me();
    setUser(fresh);
    setPhase('signedIn');
  }, [setUser]);

  // Restore: paint from the persisted cache at once, then confirm with the server.
  useEffect(() => {
    if (isRestoring) return;
    let cancelled = false;
    (async () => {
      const credentials = await tokenStore.load();
      if (!credentials) {
        if (!cancelled) setPhase('signedOut');
        return;
      }
      const cached = queryClient.getQueryData<User>(keys.me);
      if (cached && !cancelled) {
        setUserState(cached);
        setPhase('signedIn');
      }
      try {
        const fresh = await API.me();
        if (cancelled) return;
        setUser(fresh);
        setPhase('signedIn');
      } catch (e) {
        if (cancelled) return;
        if (isAPIError(e, 'unauthorized')) await resetLocalState();
        // Offline with a valid token: stay signed in on cached data.
        else if (!cached) setPhase('signedIn');
      }
    })();
    return () => {
      cancelled = true;
    };
    // Runs once, after the persisted cache is back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRestoring]);

  useEffect(
    () =>
      onSignedOut(() => {
        void resetLocalState();
        setError(APIError.defaultMessage('unauthorized'));
      }),
    [resetLocalState],
  );

  const signIn = useCallback(async () => {
    if (isWorking) return;
    setWorking(true);
    setError(null);
    try {
      const credentials = await OAuth.signInWithBrowser();
      await tokenStore.store(credentials);
      await loadUser();
    } catch (e) {
      if (!isAPIError(e, 'cancelled')) setError(messageFor(e));
    } finally {
      setWorking(false);
    }
  }, [isWorking, loadUser]);

  const continueAsGuest = useCallback(async () => {
    if (isWorking) return;
    setWorking(true);
    setError(null);
    try {
      const guest = await API.startGuestSession();
      await tokenStore.store({
        accessToken: guest.token,
        refreshToken: null,
        expiresAt: Date.now() + 7 * 86_400_000,
        isGuest: true,
      });
      await loadUser();
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setWorking(false);
    }
  }, [isWorking, loadUser]);

  const signOut = useCallback(async () => {
    const credentials = tokenStore.current;
    if (credentials) {
      if (credentials.isGuest) await API.logout().catch(() => undefined);
      else await OAuth.revoke(credentials.refreshToken ?? credentials.accessToken, tokenStore.clientId);
    }
    await resetLocalState();
  }, [resetLocalState]);

  const value = useMemo<SessionValue>(
    () => ({
      phase,
      user,
      isGuest: isGuestUser(user),
      isWorking,
      error,
      signIn,
      continueAsGuest,
      signOut,
      setUser,
      clearError: () => setError(null),
    }),
    [phase, user, isWorking, error, signIn, continueAsGuest, signOut, setUser],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}
