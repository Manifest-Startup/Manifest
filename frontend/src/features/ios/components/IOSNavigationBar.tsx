import React, { useState, useCallback, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useMessage } from "features/notifications/context/MessageContext";
import { useQuery } from '@apollo/client/react';
import { GET_UNREAD_MESSAGE_COUNT } from 'features/core/apollo/queries';
import { livePollInterval, useLiveUpdates } from "features/core/live/useLiveUpdates";
import { useOpenMediaLink } from 'features/open-media/useOpenMediaLink';
import { useReactiveVar } from "@apollo/client/react";
import { userVar, accountVar } from "features/core/apollo/localState";
import { avatarFallback, getAvatarUrl } from "features/account/utils/gravatar";
import { performLogout } from "features/auth/logout";
import { createLogger } from "features/core/logError";
import { safeNavigate } from 'utils/safeNavigate';
import ManifestLogo from "features/common-ui/ManifestLogo";

const logger = createLogger("IOSNavigationBar");

/**
 * iOS-styled navigation bar with native iOS design patterns
 */
/** The unread badge's poll while live updates are down (they refetch it on every message). */
const UNREAD_POLL_MS = 120_000;

const IOSNavigationBar: React.FC = () => {
  logger.log('rendered');
  const navigate = useNavigate();
  const location = useLocation();
  const { setMessage, clearMessage } = useMessage();
  const [showMenu, setShowMenu] = useState(false);
  const { isLoggedIn } = useReactiveVar(userVar);
  const { accountData } = useReactiveVar(accountVar);
  const openMedia = useOpenMediaLink();
  const unreadEnabled = isLoggedIn && openMedia.ready;
  const refetchUnreadRef = useRef<() => void>(() => undefined);
  const unreadLive = useLiveUpdates(
    ['messages'],
    () => refetchUnreadRef.current(),
    unreadEnabled,
  );
  const { data: unreadData, refetch: refetchUnread } = useQuery(GET_UNREAD_MESSAGE_COUNT, {
    skip: !unreadEnabled,
    pollInterval: livePollInterval(unreadLive, UNREAD_POLL_MS),
    fetchPolicy: 'cache-first',
    nextFetchPolicy: 'cache-first',
  });
  refetchUnreadRef.current = () => void refetchUnread();
  const unreadTotal = unreadData?.unreadMessageCount?.count ?? 0;

  const handleLogout = useCallback(async () => {
    logger.log('handleLogout called');
    try {
      await performLogout();
      clearMessage();
      setShowMenu(false);
      navigate("/login", { replace: true });
    } catch (error) {
      logger.error("Logout failed:", error);
      setMessage("Couldn't sign you out. Try again.", "error");
    }
  }, [clearMessage, navigate, setMessage]);

  const handleLogoClick = useCallback(() => {
    safeNavigate(navigate, setMessage, isLoggedIn ? "/ideas" : "/");
  }, [isLoggedIn, navigate, setMessage]);

  const isActive = (path: string) => location.pathname === path;

  return (
    <nav className="ios-nav-bar bg-white/95 dark:bg-neutral800/95 backdrop-blur-xl border-b border-gray-200/50 dark:border-neutral700/50 safe-area-top transition-colors">
      <div className="mx-auto flex h-14 max-w-screen-sm items-center justify-between ps-[max(1rem,env(safe-area-inset-left,0px))] pe-[max(1rem,env(safe-area-inset-right,0px))]">
        <div
          className="flex cursor-pointer items-center gap-2 text-lg font-bold tracking-[-0.02em] text-gray-900 dark:text-white"
          onClick={handleLogoClick}
        >
          <ManifestLogo size={28} />
          Manifest
        </div>

        <div className="relative flex items-center gap-3">
          {isLoggedIn ? (
            <>
              <button type="button"
                onClick={() => setShowMenu(!showMenu)}
                className="w-8 h-8 rounded-full overflow-hidden border border-gray-200 dark:border-neutral600 active:scale-95 transition-transform"
              >
                <img
                  src={getAvatarUrl({
                    profilePictureUrl: accountData?.account?.profilePictureUrl || accountData?.profilePictureUrl,
                    gravatarHash: accountData?.account?.gravatarHash || accountData?.gravatarHash,
                    size: 32,
                  })}
                  alt="Profile"
                  onError={avatarFallback(accountData?.account?.gravatarHash || accountData?.gravatarHash, 32)}
                  className="w-full h-full object-cover"
                />
              </button>

              {showMenu && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setShowMenu(false)}
                  />
                  <div className="absolute end-[max(1rem,env(safe-area-inset-right,0px))] top-full z-50 mt-2 w-[min(14rem,calc(100vw-2rem))] rounded-xl border border-gray-100 bg-white py-2 shadow-xl animate-scale-in transition-colors dark:border-neutral700 dark:bg-neutral800">
                    {openMedia.enabled ? (
                      <button
                        type="button"
                        onClick={() => {
                          safeNavigate(navigate, setMessage, "/messages");
                          setShowMenu(false);
                        }}
                        className="w-full px-4 py-3 text-left text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-neutral700 active:bg-gray-100 dark:active:bg-neutral600 transition-colors flex items-center justify-between gap-2"
                      >
                        <span>Messages</span>
                        {unreadTotal > 0 ? (
                          <span className="flex h-6 min-w-[1.5rem] items-center justify-center rounded-full bg-neutral900 px-2 text-xs font-bold text-white dark:bg-white dark:text-neutral900">
                            {unreadTotal > 9 ? '9+' : unreadTotal}
                          </span>
                        ) : null}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => {
                        safeNavigate(navigate, setMessage, "/account");
                        setShowMenu(false);
                      }}
                      className="w-full px-4 py-3 text-left text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-neutral700 active:bg-gray-100 dark:active:bg-neutral600 transition-colors"
                    >
                      Account
                    </button>
                    <div className="border-t border-gray-100 dark:border-neutral700 my-1" />
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full px-4 py-3 text-left text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 active:bg-red-100 dark:active:bg-red-900/30 transition-colors"
                    >
                      Logout
                    </button>
                  </div>
                </>
              )}
            </>
          ) : (
            <button type="button"
              onClick={() => safeNavigate(navigate, setMessage, "/login")}
              className="px-4 py-2 text-sm font-medium text-accent-600 dark:text-accent-400 hover:text-accent-700 dark:hover:text-accent-300 active:opacity-70 transition-opacity"
            >
              Sign In
            </button>
          )}
        </div>
      </div>
    </nav>
  );
};

export default IOSNavigationBar;
