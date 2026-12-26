import React from "react";
import { ArrowRightIcon } from "features/common-ui/icons";
import { useReactiveVar } from "@apollo/client/react";
import { useNavigate } from "react-router-dom";

import { useStartGuestSession } from "features/auth/hooks/useStartGuestSession";
import { trackEvent } from "features/analytics/projectAnalytics";
import { userVar } from "features/core/apollo/localState";

import { CTA } from "../brand";

/** The one primary action of the public site: open a guest workspace, or your ideas when signed in. */
const ExploreButton: React.FC<{ placement: string; className?: string; label?: string }> = ({ placement, className = "", label }) => {
  const navigate = useNavigate();
  const { isLoggedIn } = useReactiveVar(userVar);
  const { start, loading } = useStartGuestSession("landing");

  const onClick = async () => {
    trackEvent("landing_cta_clicked", { cta: isLoggedIn ? "open_workspace" : "try_free", authenticated: isLoggedIn, placement });
    if (isLoggedIn) {
      navigate("/ideas");
      return;
    }
    await start();
  };

  return (
    <button type="button" className={`mf-cta ${className}`} onClick={() => void onClick()} disabled={loading}>
      {loading ? "Opening a fresh page…" : isLoggedIn ? CTA.openWorkspace : (label ?? CTA.explore)}
      {!loading ? <ArrowRightIcon size="sm" /> : null}
    </button>
  );
};

export default ExploreButton;
