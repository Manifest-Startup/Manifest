import { useState } from "react";
import { useApolloClient } from "@apollo/client/react";

import { GET_IDEA_DECK_FILE } from "features/core/apollo/queries";
import { isVaultMode } from "features/vault/mode";

/**
 * Downloads an idea's deck as a PowerPoint file. The server makes it, the same file the CLI, API
 * and agents get. A vault idea lives only on this computer, so its file is made here.
 */
export function usePowerPoint(ideaId: string, title: string, deck: string) {
  const client = useApolloClient();
  const [preparing, setPreparing] = useState(false);
  const download = async () => {
    setPreparing(true);
    try {
      if (isVaultMode()) {
        const { exportPitchDeckPptx } = await import("features/ideas/utils/exportPitchDeckPptx");
        await exportPitchDeckPptx(deck, title);
        return;
      }
      const { data } = await client.query({
        query: GET_IDEA_DECK_FILE,
        variables: { ideaId, format: "pptx" },
        fetchPolicy: "no-cache", // the link is short-lived
      });
      if (!data) throw new Error("No file");
      const link = document.createElement("a");
      link.href = data.ideaDeckFile.url;
      link.download = data.ideaDeckFile.filename;
      link.click();
    } finally {
      setPreparing(false);
    }
  };
  return { download, preparing };
}
