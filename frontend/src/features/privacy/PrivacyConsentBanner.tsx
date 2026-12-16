import React from "react";

import { FiShield } from "react-icons/fi";

import PrivacyPreferenceFields, { buildDraftFromConsent } from "./PrivacyPreferenceFields";
import { usePrivacyConsent } from "./PrivacyConsentContext";
import type { PrivacyConsentUpdate } from "./types";

const PrivacyConsentBanner: React.FC = () => {
  const { consent, loading, saving, updateConsent } = usePrivacyConsent();
  const [expanded, setExpanded] = React.useState(false);
  const [draft, setDraft] = React.useState<PrivacyConsentUpdate>(buildDraftFromConsent(consent));

  React.useEffect(() => {
    setDraft(buildDraftFromConsent(consent));
  }, [consent]);

  // Publish the space the banner takes (height plus its bottom gap) so the page can leave room
  // for it: on phones it is taller than any fixed padding, and it covered the Messages composer.
  const bannerRef = React.useRef<HTMLDivElement>(null);
  const visible = !loading && !consent.hasStoredPreference;
  React.useEffect(() => {
    const root = document.documentElement;
    const node = bannerRef.current;
    if (!visible || !node) {
      root.style.removeProperty("--privacy-banner-space");
      return;
    }
    const update = () => {
      const rect = node.getBoundingClientRect();
      // Nothing on screen (hidden or not laid out yet): leave no room rather than a whole window.
      const space = rect.height > 0 ? window.innerHeight - rect.top + 8 : 0;
      root.style.setProperty("--privacy-banner-space", `${Math.max(0, Math.round(space))}px`);
    };
    update();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(node);
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
      root.style.removeProperty("--privacy-banner-space");
    };
  }, [visible, expanded]);

  if (loading || consent.hasStoredPreference) {
    return null;
  }

  const acceptEssentialOnly = async () => {
    await updateConsent({
      analyticsEnabled: false,
      communicationsEnabled: false,
      doNotSellOrShare: true,
      source: "banner_essential_only",
    });
  };

  const acceptAll = async () => {
    await updateConsent({
      analyticsEnabled: true,
      communicationsEnabled: true,
      doNotSellOrShare: false,
      source: "banner_accept_all",
    });
  };

  const saveDraft = async () => {
    await updateConsent({
      ...draft,
      source: "banner_manage",
    });
  };

  return (
    <div
      ref={bannerRef}
      role="region"
      aria-label="Privacy choices"
      className="mf-consent fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+1rem)] z-50 flex justify-center px-4 sm:inset-x-auto sm:right-6 sm:justify-end sm:px-0"
      data-testid="privacy-consent-banner"
    >
      <div className={`mf-consent-card w-full ${expanded ? "max-w-[34rem]" : "max-w-[25rem]"}`}>
        <div className="flex items-start gap-3.5">
          <span className="mf-consent-icon" aria-hidden="true">
            <FiShield className="h-[1.05rem] w-[1.05rem]" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[0.95rem] font-semibold tracking-[-0.016em] text-[var(--mf-consent-ink)]">Privacy choices</p>
            <p className="mt-1 text-[0.85rem] leading-[1.45] text-[var(--mf-consent-muted)]">
              Manifest uses only essential storage. Optional analytics and outreach stay off until you turn them on.
              <span className="hidden sm:inline"> You can change this anytime in Account settings.</span>
            </p>
          </div>
        </div>

        {expanded ? (
          <div className="mf-consent-options mt-4 pt-4">
            <PrivacyPreferenceFields draft={draft} onChange={setDraft} />
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {expanded ? (
            <button type="button" className="mf-consent-btn mf-consent-btn--primary" onClick={() => void saveDraft()} disabled={saving}>
              {saving ? "Saving…" : "Save privacy choices"}
            </button>
          ) : (
            <>
              <button type="button" className="mf-consent-btn mf-consent-btn--primary" onClick={() => void acceptAll()} disabled={saving}>
                Accept all
              </button>
              <button type="button" className="mf-consent-btn" onClick={() => void acceptEssentialOnly()} disabled={saving}>
                Essential only
              </button>
            </>
          )}
          <button
            type="button"
            className="mf-consent-link ml-auto"
            aria-expanded={expanded}
            onClick={() => setExpanded((current) => !current)}
            disabled={saving}
          >
            {expanded ? "Back" : "Manage"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PrivacyConsentBanner;
