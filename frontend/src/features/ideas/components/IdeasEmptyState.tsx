import React, { useState } from "react";

import Button from "features/common-ui/Button";
import EmptyCanvas from "features/common-ui/EmptyCanvas";
import { PlusIcon } from "features/common-ui/icons";
import { useCreateIdea } from "features/ideas/hooks/useCreateIdea";

/** Calm canvas shown beside the ideas sidebar when no idea is open. */
const IdeasEmptyState: React.FC = () => {
  const { createAndOpen } = useCreateIdea();
  const [creating, setCreating] = useState(false);

  const handleCreate = async () => {
    setCreating(true);
    await createAndOpen("empty_workspace");
    setCreating(false);
  };

  return (
    <div className="manifest-ideas-empty" data-testid="ideas-empty-workspace">
      <EmptyCanvas art="pages" title="Select an idea" copy="Pick one from the list, or start something new.">
        <Button variant="primary" onClick={handleCreate} disabled={creating}>
          <PlusIcon size="sm" />
          New idea
        </Button>
      </EmptyCanvas>
    </div>
  );
};

export default IdeasEmptyState;
