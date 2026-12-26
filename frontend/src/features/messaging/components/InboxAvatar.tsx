import React, { useState } from "react";

import { resolveBackendAssetUrl } from "features/core/network/urls";

interface InboxAvatarProps {
  name: string;
  initials: string;
  url?: string | null;
  small?: boolean;
  /** Beside a message in a thread. */
  message?: boolean;
  /** In the list of people to write to. */
  person?: boolean;
}

/** Open Media's avatar: a 48px circle with the picture, or initials on the chrome fill. */
const InboxAvatar: React.FC<InboxAvatarProps> = ({ name, initials, url, small, message, person }) => {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`om-avatar${small ? " om-avatar-small" : ""}${message ? " om-avatar-message" : ""}${person ? " om-avatar-person" : ""}`} aria-hidden="true">
      {url && !failed ? (
        <img src={resolveBackendAssetUrl(url)} alt="" onError={() => setFailed(true)} />
      ) : (
        initials || name.slice(0, 1).toUpperCase() || "?"
      )}
    </span>
  );
};

export default InboxAvatar;
