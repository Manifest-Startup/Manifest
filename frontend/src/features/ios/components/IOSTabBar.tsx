import React from "react";
import { LightbulbIcon, ShortsIcon, UserIcon } from "features/common-ui/icons";
import { useNavigate, useLocation } from "react-router-dom";
import { useReactiveVar } from "@apollo/client/react";
import { userVar } from "features/core/apollo/localState";
import { safeNavigate } from 'utils/safeNavigate';
import { useMessage } from "features/notifications/context/MessageContext";
import { loadPitchReelsPage } from "features/pitch-reels/loadPitchReelsPage";

interface TabItem {
  label: string;
  path: string;
  icon: React.ReactNode;
  activeIcon: React.ReactNode;
}

const IOSTabBar: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isLoggedIn } = useReactiveVar(userVar);
  const { setMessage } = useMessage();

  if (!isLoggedIn) return null;

  const tabs: TabItem[] = [
    {
      label: "Ideas",
      path: "/ideas",
      icon: <LightbulbIcon size="lg" />,
      activeIcon: <LightbulbIcon filled size="lg" />,
    },
    {
      label: "Shorts",
      // #25: canonical path matches the user-visible label.
      path: "/pitch-reels",
      icon: <ShortsIcon size="lg" />,
      activeIcon: <ShortsIcon size="lg" />,
    },
    {
      label: "Account",
      path: "/account",
      icon: <UserIcon size="lg" />,
      activeIcon: <UserIcon filled size="lg" />,
    },
  ];

  const isActive = (path: string) => {
    if (path === "/ideas") {
      return location.pathname.startsWith("/ideas");
    }
    if (path === "/pitch-reels") {
      return (
        location.pathname === "/pitch-reels" ||
        location.pathname === "/shorts" ||
        location.pathname === "/discover" ||
        location.pathname === "/pitch-shorts"
      );
    }
    return location.pathname === path;
  };

  const handleTabClick = (path: string) => {
    safeNavigate(navigate, setMessage, path);
  };

  const prefetchTab = (path: string) => {
    if (path === "/pitch-reels" || path === "/shorts") {
      void loadPitchReelsPage();
    }
  };

  return (
    <div className="ios-tab-bar bg-white/95 dark:bg-neutral800/95 backdrop-blur-xl border-t border-gray-200/50 dark:border-neutral700/50 safe-area-bottom transition-colors">
      <div className="max-w-screen-sm mx-auto px-2 h-16 flex items-center justify-around relative">
        {tabs.map((tab) => (
          <button type="button"
            key={tab.path}
            onClick={() => handleTabClick(tab.path)}
            onTouchStart={() => prefetchTab(tab.path)}
            aria-current={isActive(tab.path) ? "page" : undefined}
            className={`flex-1 flex flex-col items-center justify-center gap-1 py-2 transition-colors relative ${
              isActive(tab.path)
                ? 'text-accent-600 dark:text-accent-400'
                : 'text-gray-500 dark:text-gray-400'
            }`}
          >
            {isActive(tab.path) ? tab.activeIcon : tab.icon}
            <span className="text-[10px] font-medium">{tab.label}</span>
            {isActive(tab.path) && (
              <div className="absolute bottom-0 left-1/2 transform -translate-x-1/2 w-6 h-0.5 bg-accent-600 dark:bg-accent-400 rounded-full" />
            )}
          </button>
        ))}
      </div>
    </div>
  );
};

export default IOSTabBar;
