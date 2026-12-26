import { Navigate, useLocation } from "react-router-dom";
import React from "react";
import { useMessage } from "features/notifications/context/MessageContext";
import { useReactiveVar } from '@apollo/client/react';
import { isLogoutRedirectInProgress } from "features/auth/logout";
import { userVar } from "features/core/apollo/localState";
import { isVaultMode, openFolderByItself, usesVaultFolder } from "features/vault/mode";
import LoadingState from "features/common-ui/LoadingState";

const PrivateRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const { setMessage } = useMessage();
  const { authChecked, isLoggedIn } = useReactiveVar(userVar);

  // Signed out, but the ideas are also in a folder here: open that rather than ask to sign in.
  const folderInstead =
    authChecked !== false && !isLoggedIn && !isLogoutRedirectInProgress() && usesVaultFolder() && !isVaultMode();
  React.useEffect(() => {
    if (folderInstead) openFolderByItself();
  }, [folderInstead]);

  const handleAuthEffect = () => {
    if (authChecked !== false && !isLoggedIn && !isLogoutRedirectInProgress() && !folderInstead) {
      setMessage("Sign in to open that page.", "error");
    }
  };

  React.useEffect(handleAuthEffect, [authChecked, folderInstead, isLoggedIn, location.pathname, setMessage]);

  if (folderInstead || (authChecked === false && !isLoggedIn)) {
    return <LoadingState variant="page" label="Checking your sign-in…" />;
  }

  if (isLoggedIn) {
    return <>{children}</>;
  }

  // If not logged in, redirect to login page with return URL
  return <Navigate to="/login" state={{ from: location }} replace />;
};

// Exporting the PrivateRoute component
export default PrivateRoute;
