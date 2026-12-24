import { isTypingTarget, requestNoteFocus } from "../utils/noteFocus";
import { WorkspaceShortcuts } from "./ShortcutsDialog";
import { useCreateIdea } from "../hooks/useCreateIdea";
import React, { lazy, Suspense, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { useReactiveVar } from "@apollo/client/react";

import { sidebarVar, similarIdeasVar, getSimilarIdeasEntry } from "features/core/apollo/localState";
import { createLogger } from "features/core/logError";
import { IdeaOwnerPanel } from "features/messaging/components";
import { subscribeToVoiceWorkspaceLayoutCommand } from "features/voice/voiceCommandEvents";
import { SidebarLeftIcon, SidebarRightIcon } from "features/common-ui/icons";

import IdeasEmptyState from "./IdeasEmptyState";
import IdeasList from "./IdeasList";
import PanelResizeHandle from "./PanelResizeHandle";

const Idea = lazy(() => import("./Idea").then((module) => ({ default: module.Idea })));

const logger = createLogger("IdeasPage");
const WORKSPACE_LAYOUT_STORAGE_KEY = "manifest:workspace-layout";

interface WorkspaceLayoutState {
  libraryCollapsed: boolean;
  contextCollapsed: boolean;
  focusMode: boolean;
  /** The research panel's width once dragged; null keeps the default third. */
  contextWidth: number | null;
}

const defaultWorkspaceLayout = (): WorkspaceLayoutState => ({
  libraryCollapsed: typeof window !== "undefined" && window.innerWidth < 1024,
  // Similar ideas sit beside the note wherever there is room for them.
  contextCollapsed: typeof window === "undefined" || window.innerWidth < 1280,
  focusMode: false,
  contextWidth: null,
});


const IdeasPage: React.FC = () => {
  logger.log("rendered");

  const { idea_id } = useParams<{ idea_id: string }>();
  const similarIdeasState = useReactiveVar(similarIdeasVar);
  const similarIdeasEntry = idea_id ? getSimilarIdeasEntry(similarIdeasState, idea_id) : null;
  const similarIdeas =
    similarIdeasEntry?.data ||
    (similarIdeasState.ideaId === idea_id ? similarIdeasState.data : "");
  const [layout, setLayout] = useState<WorkspaceLayoutState>(() => {
    if (typeof window === "undefined") {
      return defaultWorkspaceLayout();
    }

    try {
      const raw = window.localStorage.getItem(WORKSPACE_LAYOUT_STORAGE_KEY);
      if (!raw) {
        return defaultWorkspaceLayout();
      }

      const stored = { ...defaultWorkspaceLayout(), ...JSON.parse(raw) };
      // On a phone the note comes first: panels start closed even if a wider screen left them open.
      return window.innerWidth < 768 ? { ...stored, libraryCollapsed: true, contextCollapsed: true } : stored;
    } catch {
      return defaultWorkspaceLayout();
    }
  });

  useEffect(() => {
    sidebarVar({ ...sidebarVar(), currentIdeaId: idea_id || null });
  }, [idea_id]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    window.localStorage.setItem(WORKSPACE_LAYOUT_STORAGE_KEY, JSON.stringify(layout));
  }, [layout]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) {
        return;
      }

      if (event.key === "Escape" && layout.focusMode) {
        setLayoutValue({ focusMode: false });
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setLayoutValue({ focusMode: !layout.focusMode });
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [layout.focusMode]);

  useEffect(() => {
    return subscribeToVoiceWorkspaceLayoutCommand(({ action }) => {
      setLayout((previous) => {
        if (action === "enable_focus_mode") {
          return { ...previous, focusMode: true };
        }

        if (action === "disable_focus_mode") {
          return { ...previous, focusMode: false };
        }

        if (action === "collapse_library") {
          return { ...previous, libraryCollapsed: true, focusMode: false };
        }

        if (action === "expand_library") {
          return { ...previous, libraryCollapsed: false, focusMode: false };
        }

        if (action === "collapse_context") {
          return { ...previous, contextCollapsed: true, focusMode: false };
        }

        return { ...previous, contextCollapsed: false, focusMode: false };
      });
    });
  }, []);

  const setLayoutValue = (updates: Partial<WorkspaceLayoutState>) => {
    setLayout((previous) => ({ ...previous, ...updates }));
  };

  const { createAndOpen } = useCreateIdea();
  const newIdeaFromKeyboard = React.useCallback(async () => {
    const id = await createAndOpen("keyboard_shortcut");
    if (id) window.setTimeout(requestNoteFocus, 200);
  }, [createAndOpen]);
  const toggleLibrary = React.useCallback(
    () =>
      setLayout((previous) => ({
        ...previous,
        libraryCollapsed: !previous.libraryCollapsed,
        focusMode: false,
      })),
    [],
  );
  const shortcuts = <WorkspaceShortcuts onNewIdea={newIdeaFromKeyboard} onToggleLibrary={toggleLibrary} />;

  // /ideas and /ideas/:id render the same tree around the list (only the slots change), so
  // opening the first idea keeps the list mounted, with its scroll position, instead of rebuilding it.
  if (!idea_id) {
    return (
      <div className="manifest-page manifest-page-workspace">
        <h1 className="sr-only">Your ideas</h1>
        {shortcuts}
        <div className="manifest-workspace-shell">
          <div className="manifest-workspace-grid manifest-ideas-index" data-library-open="true" data-context-open="false">
            <div className="manifest-workspace-library">
              <IdeasList />
            </div>
            <IdeasEmptyState />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="manifest-page manifest-page-workspace">
      {null}
      {shortcuts}
      <div className="manifest-workspace-shell">
        <div className="manifest-workspace-grid" data-focus-mode={layout.focusMode}
          style={layout.contextWidth ? { "--context-width": `${layout.contextWidth}px` } as React.CSSProperties : undefined}
          data-library-open={!layout.focusMode && !layout.libraryCollapsed}
          data-context-open={!layout.focusMode && !layout.contextCollapsed}>
          <div id="workspace-library" className="manifest-workspace-library" hidden={layout.focusMode || layout.libraryCollapsed}>
              <IdeasList
                onToggleCollapse={() => setLayoutValue({ libraryCollapsed: !layout.libraryCollapsed, focusMode: false })}
              />
          </div>
          <div className="manifest-workspace-document">
            <Suspense fallback={<div role="status" className="p-4">Opening idea…</div>}>
            <Idea
              panelActions={<>
                {(layout.focusMode || layout.libraryCollapsed) && <button type="button" className="manifest-sidebar-icon"
                  aria-label="Show ideas" title="Show ideas" aria-expanded={false} aria-controls="workspace-library"
                  onClick={() => setLayoutValue({ libraryCollapsed: false, focusMode: false })}><SidebarLeftIcon className="h-[18px] w-[18px]" strokeWidth={1.6} /></button>}
                {(layout.focusMode || layout.contextCollapsed) && <button type="button" className="manifest-sidebar-icon"
                  aria-label="Show market research" title="Show market research" aria-expanded={false} aria-controls="workspace-context"
                  onClick={() => setLayoutValue({ contextCollapsed: false, focusMode: false })}><SidebarRightIcon className="h-[18px] w-[18px]" strokeWidth={1.6} /></button>}
              </>}
            />
            </Suspense>
          </div>
          <div id="workspace-context" className="manifest-workspace-context" hidden={layout.focusMode || layout.contextCollapsed}>
            {!layout.focusMode && !layout.contextCollapsed && (<>
              <PanelResizeHandle width={layout.contextWidth} onResize={(contextWidth) => setLayoutValue({ contextWidth })} />
              <IdeaOwnerPanel
                ideaId={idea_id}
                onToggleCollapse={() => setLayoutValue({ contextCollapsed: !layout.contextCollapsed, focusMode: false })}
                similarIdeas={similarIdeas}
              />
            </>)}
          </div>
        </div>
      </div>
    </div>
  );
};

export default IdeasPage;
