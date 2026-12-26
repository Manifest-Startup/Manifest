import React, { useState } from "react";

import Button from "features/common-ui/Button";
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
    <section className="manifest-ideas-empty" aria-labelledby="ideas-empty-title" data-testid="ideas-empty-workspace">
      <div className="manifest-ideas-empty-inner">
        <div className="manifest-ideas-empty-pages" aria-hidden="true">
          <span />
          <span />
          <span><i /><i /><i /><i /></span>
        </div>
        <h2 id="ideas-empty-title" className="manifest-ideas-empty-title">Select an idea</h2>
        <p className="manifest-ideas-empty-copy">Pick one from the list, or start something new.</p>
        <Button variant="primary" onClick={handleCreate} disabled={creating} className="manifest-ideas-empty-action">
          <PlusIcon size="sm" />
          New idea
        </Button>
      </div>
    </section>
  );
};

export default IdeasEmptyState;
