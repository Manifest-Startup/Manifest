import { isVaultMode } from "features/vault/mode";
import React, { Suspense, lazy, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { routeTitle } from "features/common-ui/hooks/usePageTitle";
import { useReactiveVar } from "@apollo/client/react";

import { ThemeProvider } from "context/ThemeContext";
import { useAccountSync } from "features/account/hooks/useAccountSync";
import { useAuthSync } from "features/auth/hooks/useAuthSync";
import ErrorBoundary from "features/core/ErrorBoundary";
import { applyNewBuildOnNavigation } from "features/core/appUpdates";
import { userVar } from "features/core/apollo/localState";
import { createLogger } from "features/core/logError";
import AppFooter from "features/navigation/components/AppFooter";
import AppShortcuts from "features/navigation/components/AppShortcuts";
import NavigationBar from "features/navigation/components/NavigationBar";
import MessageBanner from "features/notifications/components/MessageBanner";
import AiKeyRequiredNotice from "features/ai/AiKeyRequiredNotice";
import { MessageProvider } from "features/notifications/context/MessageContext";
import { ConfirmProvider } from "features/common-ui/ConfirmDialog";
import { detectDevice } from "features/ios/utils/deviceDetection";
import { getViewMode, shouldShowIOSView } from "features/ios/utils/viewMode";
import { loadPitchReelsPage } from "features/pitch-reels/loadPitchReelsPage";
import PrivacyConsentBanner from "features/privacy/PrivacyConsentBanner";
// The landing page and the auth gate are tiny and on almost every first paint:
// ship them in the boot chunk so "/" and signed-in routes skip a round trip.
import PitchPage from "features/marketing/components/PitchPage";
import PrivateRoute from "features/auth/components/PrivateRoute";
import { usePrivacyConsent } from "features/privacy/PrivacyConsentContext";
import ManifestLogo from "features/common-ui/ManifestLogo";
import LoadingState from "features/common-ui/LoadingState";

/** Public pages rendered inside MarketingShell (besides home and download). */
const PUBLIC_MARKETING_PATHS = new Set([
  "/learn-more", "/company", "/start", "/login", "/docs", "/docs/guide", "/docs/api", "/pricing", "/legal/terms", "/legal/privacy", "/about", "/contact",
]);

const PricingPage = lazy(() => import("features/marketing/components/PricingPage"));
const LoginPage = lazy(() => import("features/auth/components/LoginPage"));
const VaultSettingsPage = lazy(() => import("features/vault/StorageSection"));
const GuestSessionBanner = lazy(() => import("features/auth/components/GuestSessionBanner"));
const loadIdeasPage = () => import("features/ideas/components/IdeasPage");
const IdeasPage = lazy(loadIdeasPage);
if (typeof window !== "undefined" && window.location.pathname.startsWith("/ideas")) {
  // Deep links into the workspace: fetch the page and the idea view now,
  // instead of after auth sync and the route render.
  void loadIdeasPage();
  void import("features/ideas/components/Idea");
  // The note editor (TipTap) is the next thing an idea page asks for: fetch it alongside.
  void import("features/common-ui/TextArea");
}
const IdeaQualificationPage = lazy(() => import("features/ideas/components/IdeaQualificationPage"));
const PitchReelsPage = lazy(loadPitchReelsPage);
const MessagesPage = lazy(() => import("features/messaging/components/MessagesPage"));
const NotesPage = lazy(() => import("features/notes/NotesPage"));
const LearnMorePage = lazy(() => import("features/marketing/components/LearnMorePage"));
const CompanyPage = lazy(() => import("features/marketing/components/CompanyPage"));
const DownloadPage = lazy(() => import("features/install/DownloadPage"));
const StartPage = lazy(() => import("features/install/StartPage"));
const AccountPage = lazy(() => import("features/account/components/AccountPage"));
const BillingDashboardPage = lazy(() => import("features/account/components/BillingDashboardPage"));
const AdminCostDashboardPage = lazy(() => import("features/admin/components/AdminCostDashboardPage"));
const AppIOS = lazy(() => import("features/ios/AppIOS"));
const PullToRefresh = lazy(() => import("features/core/refresh/PullToRefresh"));
const RememberedToast = lazy(() => import("features/memory/RememberedToast"));
const FloatingVoiceButton = lazy(() => import("features/voice/FloatingVoiceButton"));
const ProductFeedbackSurveyPrompt = lazy(() => import("features/feedback/ProductFeedbackSurveyPrompt"));
const ResearchSurveyPage = lazy(() => import("features/survey/ResearchSurveyPage"));
const ProductFeedbackSurveyPage = lazy(() => import("features/survey/ProductFeedbackSurveyPage"));
const DocsHubPage = lazy(() => import("features/docs/DocsHubPage"));
const UserGuidePage = lazy(() => import("features/docs/UserGuidePage"));
const ApiDocsPage = lazy(() => import("features/docs/ApiDocsPage"));
const LegalDocumentPage = lazy(() => import("features/docs/LegalDocumentPage"));
const CompanyInfoPage = lazy(() => import("features/docs/CompanyInfoPage"));

const logger = createLogger("App");

const SharedDeckPage = lazy(() => import("features/decks/SharedDeckPage"));

const RouteFallback: React.FC = () => <LoadingState variant="page" label="Loading…" />;

const IdeaDetailRedirect: React.FC = () => {
  const { idea_id } = useParams();

  if (!idea_id) {
    return <Navigate to="/ideas" replace />;
  }

  return <Navigate to={`/ideas/${idea_id}/description`} replace />;
};

const App = () => {
  useAuthSync();
  useAccountSync();
  const location = useLocation();
  useEffect(() => {
    const title = routeTitle(location.pathname);
    if (title) document.title = title;
  }, [location.pathname]);
  // A new release came out while this window was open: load it as the person changes pages.
  const firstPath = React.useRef(location.pathname);
  useEffect(() => {
    if (location.pathname === firstPath.current) return;
    firstPath.current = location.pathname;
    applyNewBuildOnNavigation();
  }, [location.pathname]);
  const { consent: privacyConsent, loading: privacyLoading } = usePrivacyConsent();

  const { isLoggedIn, isGuest } = useReactiveVar(userVar);
  // Pitch shorts share the standard navigation, with their own scrolling content.
  const isImmersiveShorts =
    location.pathname.startsWith("/pitch-reels") ||
    location.pathname.startsWith("/shorts");
  // Messages is an app surface like Mail: it fills the window and scrolls its own panes.
  const isMessages = location.pathname === "/messages" || location.pathname.startsWith("/messages/");
  // The ideas workspace too: its panes scroll themselves, so the page never does.
  const isWorkspace = /^\/ideas\/(?!qualify(\/|$))[^/]+/.test(location.pathname);
  const isFixedFrame = isMessages || isWorkspace;
  const isSurveyFlow = location.pathname === "/research" || location.pathname === "/feedback/survey";
  const isLandingPage = location.pathname === "/" || location.pathname === "/home" || location.pathname === "/download";
  // Public pages bring their own marketing header and footer (MarketingShell).
  const isPublicPage = isLandingPage || PUBLIC_MARKETING_PATHS.has(location.pathname);
  const hideTopChrome = isSurveyFlow || isPublicPage;
  const showPrivacyBanner = !(isSurveyFlow || isLandingPage) && !privacyLoading && !privacyConsent.hasStoredPreference;
  const [viewMode, setViewMode] = useState<"desktop" | "ios">(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const urlView = urlParams.get("view");

    if (urlView === "ios") {
      if (typeof window !== "undefined") {
        localStorage.setItem("manifest_view_mode", "ios");
      }
      return "ios";
    }

    if (urlView === "desktop") {
      if (typeof window !== "undefined") {
        localStorage.setItem("manifest_view_mode", "desktop");
      }
      return "desktop";
    }

    const mode = getViewMode();
    const device = detectDevice();
    return shouldShowIOSView(mode, device.isIOS) ? "ios" : "desktop";
  });

  useEffect(() => {
    const handleStorageChange = () => {
      const mode = getViewMode();
      const device = detectDevice();
      setViewMode(shouldShowIOSView(mode, device.isIOS) ? "ios" : "desktop");
    };

    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, []);

  logger.log("Rendering App component", { viewMode });

  // A pitch deck someone shared: only the slides, on every device, signed in or not (ADR 0032).
  const sharedDeck = /^\/deck\/([^/]+)\/?$/.exec(location.pathname);
  if (sharedDeck) {
    return (
      <ThemeProvider>
        <ErrorBoundary>
          <Suspense fallback={<RouteFallback />}>
            <SharedDeckPage token={sharedDeck[1]} />
          </Suspense>
        </ErrorBoundary>
      </ThemeProvider>
    );
  }

  if (viewMode === "ios") {
    return (
      <ThemeProvider>
        <Suspense fallback={<RouteFallback />}>
          <AppIOS />
        </Suspense>
        {isLoggedIn ? (
          <Suspense fallback={null}>
            <PullToRefresh />
            <RememberedToast />
          </Suspense>
        ) : null}
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <MessageProvider>
      <ConfirmProvider>
        <div className={`manifest-app-frame flex flex-col${isFixedFrame ? " manifest-app-frame-fixed" : ""}`}>
          <a href="#main-content" className="manifest-skip-link">Skip to content</a>
          {hideTopChrome ? null : <NavigationBar />}
          <MessageBanner />
          <AiKeyRequiredNotice />
          {hideTopChrome ? null : (
            <Suspense fallback={null}>
              <GuestSessionBanner />
            </Suspense>
          )}
          {isSurveyFlow || isLandingPage ? null : <PrivacyConsentBanner />}
          <main id="main-content" tabIndex={-1} className="flex min-h-0 flex-1 flex-col overflow-hidden focus:outline-none">
            <div
              className={`min-h-0 flex-1 ${isImmersiveShorts || isMessages ? "overflow-hidden" : "overflow-y-auto overflow-x-hidden"} [-webkit-overflow-scrolling:touch]`}
              // Exactly the room the privacy banner takes, measured by the banner itself.
              style={showPrivacyBanner ? { paddingBottom: "var(--privacy-banner-space, 10rem)" } : undefined}
            >
              <ErrorBoundary>
                <Suspense fallback={<RouteFallback />}>
                  <Routes>
                    <Route path="/" element={<PitchPage />} />
                    <Route path="/home" element={<PitchPage />} />
                    <Route path="/research" element={<ResearchSurveyPage />} />
                    <Route path="/feedback/survey" element={<PrivateRoute><ProductFeedbackSurveyPage /></PrivateRoute>} />
                    <Route path="/ideas" element={<PrivateRoute><IdeasPage /></PrivateRoute>} />
                    <Route path="/ideas/qualify" element={<PrivateRoute><IdeaQualificationPage /></PrivateRoute>} />
                    <Route path="/ideas/:idea_id" element={<PrivateRoute><IdeaDetailRedirect /></PrivateRoute>} />
                    <Route path="/ideas/:idea_id/:ideaAspect" element={<PrivateRoute><IdeasPage /></PrivateRoute>} />
                    <Route
                      path="/account"
                      element={isVaultMode() ? <VaultSettingsPage /> : <PrivateRoute><AccountPage /></PrivateRoute>}
                    />
                    <Route path="/account/billing" element={<PrivateRoute><BillingDashboardPage /></PrivateRoute>} />
                    <Route path="/admin/cost" element={<PrivateRoute><AdminCostDashboardPage /></PrivateRoute>} />
                    <Route path="/login" element={isLoggedIn && !isGuest ? <Navigate to="/ideas" replace /> : <LoginPage />} />
                    {/* Sign-up, password reset and MFA screens were removed (sign-in is Open Media only); old links land on /login. */}
                    <Route path="/signup" element={<Navigate to="/login" replace />} />
                    <Route path="/auth" element={<Navigate to="/login" replace />} />
                    <Route path="/auth/forgot-password" element={<Navigate to="/login" replace />} />
                    <Route path="/auth/reset-password" element={<Navigate to="/login" replace />} />
                    <Route path="/learn-more" element={<LearnMorePage />} />
                    <Route path="/company" element={<CompanyPage />} />
                    <Route path="/download" element={<DownloadPage />} />
                    <Route path="/start" element={<StartPage />} />
                    <Route path="/messages/:conversationId" element={<PrivateRoute><MessagesPage /></PrivateRoute>} />
                    <Route path="/messages" element={<PrivateRoute><MessagesPage /></PrivateRoute>} />
                    {/* Pitch shorts: canonical URL is /pitch-reels (regression #25 — the user-facing label has always been "Pitch Reels"; /shorts was an internal name). The legacy paths redirect so external bookmarks keep working. */}
                    <Route path="/notes" element={<PrivateRoute><NotesPage /></PrivateRoute>} />
                    <Route path="/pitch-reels" element={<PrivateRoute><PitchReelsPage /></PrivateRoute>} />
                    <Route path="/shorts" element={<Navigate to="/pitch-reels" replace />} />
                    <Route path="/discover" element={<Navigate to="/pitch-reels" replace />} />
                    <Route path="/pitch-shorts" element={<Navigate to="/pitch-reels" replace />} />
                    <Route path="/portfolio" element={<Navigate to="/account" replace />} />
                    <Route path="/docs" element={<DocsHubPage />} />
                    <Route path="/docs/guide" element={<UserGuidePage />} />
                    <Route path="/pricing" element={<PricingPage />} />
                    <Route path="/docs/api" element={<ApiDocsPage />} />
                    <Route path="/legal/terms" element={<LegalDocumentPage />} />
                    <Route path="/legal/privacy" element={<LegalDocumentPage />} />
                    <Route path="/privacy" element={<Navigate to="/legal/privacy" replace />} />
                    <Route path="/about" element={<CompanyInfoPage />} />
                    <Route path="/contact" element={<CompanyInfoPage />} />
                    <Route path="/developers" element={<Navigate to="/docs/api" replace />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Suspense>
              </ErrorBoundary>
            </div>
          </main>
          {hideTopChrome || isFixedFrame ? null : <AppFooter />}
          <AppShortcuts signedIn={Boolean(isLoggedIn)} />
          {isLoggedIn ? (
            <Suspense fallback={null}>
              <PullToRefresh />
              <RememberedToast />
            </Suspense>
          ) : null}
          {!hideTopChrome && isLoggedIn ? (
            <Suspense fallback={null}>
              <FloatingVoiceButton />
            </Suspense>
          ) : null}
          {isLoggedIn ? (
            <Suspense fallback={null}>
              <ProductFeedbackSurveyPrompt immersiveShorts={isImmersiveShorts} />
            </Suspense>
          ) : null}
        </div>
      </ConfirmProvider>
      </MessageProvider>
    </ThemeProvider>
  );
};

export default App;
