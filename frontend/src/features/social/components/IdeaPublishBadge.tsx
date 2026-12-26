import React from "react";
import { CheckIcon, PlusIcon } from "features/common-ui/icons";

import { useIdeaPublishToggle } from "features/social/hooks/useIdeaPublishToggle";
import type { PublishBadgeSize } from "features/social/publish/publishBadgeStyles";
import {
  publishBadgeButtonBaseClass,
  publishBadgeButtonSizeClass,
  publishBadgeDraftClass,
  publishBadgeIconSize,
  publishBadgePublishedClass,
} from "features/social/publish/publishBadgeStyles";

export interface IdeaPublishBadgeProps {
  ideaId: string;
  isPublished: boolean;
  size?: PublishBadgeSize;
  onToggle?: (isPublished: boolean) => void;
  className?: string;
}

/**
 * Single control for publish / verified state: platform-scale blue badge with white check when live.
 */
const IdeaPublishBadge: React.FC<IdeaPublishBadgeProps> = ({
  ideaId,
  isPublished: initialPublished,
  size = "md",
  onToggle,
  className = "",
}) => {
  const { published, loading, onPress, justPublishedBurst } = useIdeaPublishToggle(
    ideaId,
    initialPublished,
    { onToggle },
  );

  const title = published
    ? "Published — visible in discovery and pitch shorts. Click to unpublish."
    : "Not published. Click to publish for discovery and pitch shorts.";

  const sizeCls = publishBadgeButtonSizeClass(size);
  const iconSize = publishBadgeIconSize(size);
  const stateCls = published ? publishBadgePublishedClass : publishBadgeDraftClass;
  const burstCls = justPublishedBurst ? "manifest-publish-pop" : "";

  return (
    <button
      type="button"
      data-testid="idea-publish-badge"
      onClick={(e) => void onPress(e)}
      disabled={loading}
      title={title}
      aria-label={title}
      aria-pressed={published}
      className={`
        manifest-hit-area
        ${publishBadgeButtonBaseClass}
        ${sizeCls}
        ${stateCls}
        ${burstCls}
        ${loading ? "cursor-wait opacity-70 motion-safe:animate-pulse" : "cursor-pointer"}
        ${className}
      `.replace(/\s+/g, " ").trim()}
    >
      {published ? <CheckIcon size={iconSize} /> : <PlusIcon size={iconSize} />}
    </button>
  );
};

export default IdeaPublishBadge;
