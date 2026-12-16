import React from "react";
import { useReactiveVar } from "@apollo/client/react";
import { Link, useLocation } from "react-router-dom";

import { trackEvent } from "features/analytics/projectAnalytics";
import { clearLogoutRedirectInProgress } from "features/auth/logout";
import { useStartGuestSession } from "features/auth/hooks/useStartGuestSession";
import { openMediaSignInUrl, signedInBefore, signInErrorMessage } from "features/auth/openMediaSignIn";
import { chooseVaultFolder, vaultSupported } from "features/vault/mode";
import { userVar } from "features/core/apollo/localState";
import ManifestLogo from "features/common-ui/ManifestLogo";
import { BRAND } from "features/marketing/brand";
import MarketingShell from "features/marketing/components/MarketingShell";

interface LoginLocationState {
  from?: { pathname?: string; search?: string };
}

/** The Open Media mark, drawn dark on light and light on dark. */
export const OpenMediaMark: React.FC<{ className?: string }> = ({ className = "h-5 w-5" }) => (
  <>
    <img src="/brand/open-media-mark-light.png" alt="" aria-hidden="true" className={`${className} dark:hidden`} />
    <img src="/brand/open-media-mark-dark.png" alt="" aria-hidden="true" className={`${className} hidden dark:block`} />
  </>
);

/**
 * Sign in to Manifest. Open Media is the only identity provider: one account for
 * Manifest and Open Media. One tap here; Open Media then opens the passkey sheet by
 * itself for people who used a passkey before, and skips its consent screen for
 * people who already connected Manifest, so a returning person is back in with one
 * tap and Touch ID or Face ID.
 */
const LoginPage: React.FC = () => {
  const location = useLocation();
  const { start: startGuest, loading: guestLoading } = useStartGuestSession("login");
  const [redirecting, setRedirecting] = React.useState(false);
  // A guest who opens this page already has a workspace: signing in merges it.
  const { isGuest } = useReactiveVar(userVar);

  const error = React.useMemo(
    () => signInErrorMessage(new URLSearchParams(location.search).get("error")),
    [location.search],
  );

  React.useEffect(() => {
    clearLogoutRedirectInProgress();
  }, []);

  const from = (location.state as LoginLocationState | null)?.from;
  // `/login?next=/path` (e.g. the Manifest CLI approval page) works like a redirect state.
  const nextParam = new URLSearchParams(location.search).get("next") ?? undefined;
  const next = from?.pathname ? `${from.pathname}${from.search ?? ""}` : nextParam;

  // Only browsers that can open folders offer a local vault (ADR 0011).
  const canUseFolder = vaultSupported();
  const openVault = async () => {
    if (await chooseVaultFolder()) {
      trackEvent("vault_opened", { surface: "login" });
      window.location.assign("/ideas");
    }
  };

  const onContinue = () => {
    setRedirecting(true);
    trackEvent("auth_started", { method: "open_media" });
  };

  // People with an account here see sign-in first; new visitors on browsers that can open folders
  // see the folder first (ADR 0011) and sign-in second.
  const folderFirst = canUseFolder && !isGuest && !signedInBefore();
  const signInButton = (
    <a
      href={openMediaSignInUrl(next)}
      onClick={onContinue}
      aria-busy={redirecting}
      data-testid="continue-with-open-media"
      className={`manifest-auth-button ${folderFirst ? "manifest-auth-button-secondary" : "manifest-auth-button-primary"}`}
    >
      <span className="manifest-auth-button-mark" aria-hidden="true">
        <OpenMediaMark className="h-4 w-4" />
      </span>
      {redirecting ? "Opening Open Media…" : "Continue with Open Media"}
    </a>
  );

  return (
    <MarketingShell footer={false}>
    <div className="manifest-page manifest-page-auth">
      <div className="manifest-auth-shell px-4">
        <section className="manifest-auth-card" aria-labelledby="login-title">
          <ManifestLogo size={48} />

          <h1 id="login-title" className="manifest-auth-title">
            {folderFirst ? `Start with ${BRAND.name}` : `Sign in to ${BRAND.name}`}
          </h1>
          <p className="manifest-auth-lead">
            {folderFirst
              ? "Keep your ideas in a folder on this computer, or in your account."
              : `Use your passkey. One account for ${BRAND.name} and Open Media.`}
          </p>

          {error ? (
            <p role="alert" className="manifest-auth-error">
              {error}
            </p>
          ) : null}

          <div className="manifest-auth-actions">
            {folderFirst ? (
              <>
                <button
                  type="button"
                  className="manifest-auth-button manifest-auth-button-primary"
                  onClick={openVault}
                  data-testid="vault-entry"
                >
                  Open a vault folder
                </button>
                <p className="manifest-auth-hint">Markdown files in any folder, like iCloud Drive. No account needed.</p>
                {signInButton}
                <p className="manifest-auth-hint">Sign in with a passkey for sync, sharing and collaboration.</p>
              </>
            ) : (
              signInButton
            )}
          </div>

          <div className="manifest-auth-links">
            {isGuest ? (
              <Link to="/ideas" data-testid="back-to-guest-workspace" className="manifest-auth-link">
                Keep trying without an account
              </Link>
            ) : (
              <button
                type="button"
                onClick={startGuest}
                disabled={guestLoading}
                data-testid="try-without-account"
                className="manifest-auth-link"
              >
                {guestLoading ? "Opening a guest workspace…" : "Try without an account"}
              </button>
            )}
            {canUseFolder && !folderFirst && !isGuest ? (
              <button type="button" onClick={openVault} data-testid="vault-entry" className="manifest-auth-link">
                Use a folder instead
              </button>
            ) : null}
          </div>
        </section>

        <p className="manifest-auth-legal">
          By continuing, you agree to the{" "}
          <Link to="/legal/terms">Terms of Service</Link> and{" "}
          <Link to="/legal/privacy">Privacy Policy</Link>.
        </p>
      </div>
    </div>
    </MarketingShell>
  );
};

export default LoginPage;
