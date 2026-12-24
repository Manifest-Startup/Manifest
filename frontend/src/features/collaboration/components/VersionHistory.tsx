import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery } from "@apollo/client/react";

import Button from "features/common-ui/Button";
import { useConfirm } from "features/common-ui/ConfirmDialog";
import { useDialog } from "features/common-ui/hooks/useDialog";
import { ChevronLeftIcon, ChevronRightIcon } from "features/common-ui/icons";
import LoadingState from "features/common-ui/LoadingState";
import type { IdeaVersion } from "features/core/apollo/operationTypes";
import { GET_IDEA_VERSIONS, RESTORE_IDEA_VERSION } from "features/core/apollo/queries";
import { userFacingError } from "features/core/userFacingError";
import { useMessage } from "features/notifications/context/MessageContext";

import { NEW_BLOCK_CLASS, previewVersion, type VersionPreview } from "../versionPreview";

export interface CurrentNote {
  title: string;
  description: string;
}

interface VersionHistoryProps {
  ideaId: string;
  isOpen: boolean;
  onClose: () => void;
  onVersionRestored?: () => void;
  /** The note as it is on screen, read when the history opens: the last stop of the slider. */
  getCurrentNote?: () => CurrentNote;
}

/** One stop on the slider. `version` is null for the note as it is now. */
interface Stop extends CurrentNote {
  id: string;
  version: IdeaVersion | null;
}

const NOW = "now";
/** Past this many versions the marks would touch, so the track stays plain. */
const MAX_MARKS = 60;

function formatWhen(value: string): string {
  const date = new Date(value);
  const now = new Date();
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const daysAgo = Math.round((day(now) - day(date)) / 86400000);
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (daysAgo === 0) return `Today, ${time}`;
  if (daysAgo === 1) return `Yesterday, ${time}`;
  const year = date.getFullYear() === now.getFullYear() ? undefined : "numeric";
  return `${date.toLocaleDateString([], { month: "short", day: "numeric", year })}, ${time}`;
}

/** What to say about a version besides its time; nothing for ordinary saves. */
function versionNote(version: IdeaVersion): string | null {
  const kind = (version.versionKind || "manual").toLowerCase();
  const summary = version.changeSummary?.trim() || null;
  if (kind === "auto") return null;
  if (kind === "system") return summary?.startsWith("Restored") ? "Restored an earlier version" : "Saved before a restore";
  return summary && !/^Version \d+$/.test(summary) ? summary : null;
}

const CHANGE_TEXT: Record<VersionPreview["change"], string> = {
  new: "New in this version",
  removed: "Some text was removed in this version",
  same: "Same text as the version before",
  first: "The first saved version",
};

function buildStops(versions: IdeaVersion[], current: CurrentNote | undefined): Stop[] {
  const stops: Stop[] = [...versions]
    .sort((a, b) => a.versionNumber - b.versionNumber)
    .map((version) => ({
      id: version.versionId,
      version,
      title: version.title ?? "",
      description: version.description ?? "",
    }));
  const newest = stops[stops.length - 1];
  if (current && (!newest || newest.title !== current.title || newest.description !== current.description)) {
    stops.push({ id: NOW, version: null, ...current });
  }
  return stops;
}

const VersionHistoryDialog: React.FC<Omit<VersionHistoryProps, "isOpen">> = ({
  ideaId,
  onClose,
  onVersionRestored,
  getCurrentNote,
}) => {
  const { setMessage } = useMessage();
  const confirm = useConfirm();
  const [current] = useState(() => getCurrentNote?.());
  // The stop being looked at; null follows the newest, also when more versions load.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const dialogRef = useDialog<HTMLDivElement>(true, onClose);

  const { data, loading, error } = useQuery(GET_IDEA_VERSIONS, {
    variables: { ideaId },
    fetchPolicy: "cache-and-network", // saving adds versions, so look again on each open
  });
  const [restoreVersion, { loading: restoring }] = useMutation(RESTORE_IDEA_VERSION);

  const stops = useMemo(() => buildStops(data?.ideaVersions ?? [], current), [data, current]);
  const last = stops.length - 1;
  const found = selectedId === null ? -1 : stops.findIndex((stop) => stop.id === selectedId);
  const index = found === -1 ? last : found;
  const stop: Stop | undefined = stops[index];
  const older: Stop | undefined = stops[index - 1];

  // Every version is already here, so sliding only swaps the page; seen ones are kept.
  const seen = useMemo(() => {
    void stops; // a new list has new neighbours to compare with
    return new Map<string, VersionPreview>();
  }, [stops]);
  let preview = stop && seen.get(stop.id);
  if (stop && !preview) {
    preview = previewVersion(stop.description, older ? older.description : null);
    seen.set(stop.id, preview);
  }
  const titleChanged = Boolean(stop && older && stop.title !== older.title);
  const change = preview?.change === "same" && titleChanged ? "new" : preview?.change;

  const canSlide = last > 0;
  useEffect(() => {
    if (canSlide) sliderRef.current?.focus({ preventScroll: true }); // arrow keys work at once
  }, [canSlide]);

  // Keep the reader's place, unless what changed is out of sight.
  useLayoutEffect(() => {
    const page = pageRef.current;
    if (!page || selectedId === null) return;
    const mark = page.querySelector(`.${NEW_BLOCK_CLASS}`);
    if (!mark) return;
    const view = page.getBoundingClientRect();
    const box = mark.getBoundingClientRect();
    if (box.top < view.top || box.top > view.bottom - 40) {
      page.scrollTop += box.top - view.top - view.height / 3;
    }
  }, [selectedId]);

  const goTo = (next: number) => {
    const target = stops[Math.min(Math.max(next, 0), last)];
    if (target) setSelectedId(target.id);
  };

  const when = !stop ? "" : index === last || !stop.version ? "Now" : formatWhen(stop.version.createdAt);
  const about = stop?.version
    ? [versionNote(stop.version), stop.version.creatorName].filter(Boolean).join(" · ")
    : "Your note as it is";

  const handleRestore = async () => {
    const version = stop?.version;
    if (!version) return;
    const agreed = await confirm({
      title: "Restore this version?",
      description: `Your note goes back to ${when}. Manifest saves the current version first, so you can come back to it.`,
      confirmLabel: "Restore",
    });
    if (!agreed) return;
    try {
      await restoreVersion({ variables: { ideaId, versionId: version.versionId } });
      setMessage("Restored the earlier version.", "success");
      onVersionRestored?.();
      onClose();
    } catch (restoreError) {
      setMessage(userFacingError(restoreError, "Couldn't restore that version. Try again."), "error");
    }
  };

  // On the body: the note's header is sticky on small screens and would trap it under the page.
  return createPortal(
    <div className="manifest-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="manifest-modal manifest-versions"
        role="dialog"
        aria-modal="true"
        aria-labelledby="version-history-modal-title"
      >
        <header className="manifest-versions-header">
          <h2 id="version-history-modal-title">Version history</h2>
          <button type="button" onClick={onClose} data-testid="close-modal" aria-label="Close" className="manifest-sidebar-icon">
            <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeWidth={1.6} d="M6.5 17.5l11-11M6.5 6.5l11 11" />
            </svg>
          </button>
        </header>

        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scroll area needs the keyboard */}
        <div ref={pageRef} className="manifest-versions-page manifest-note" tabIndex={0} role="region" aria-label="The note in this version">
          {stop && preview ? (
            <>
              <h3 className="manifest-note-title manifest-note-title--column">
                <span className={titleChanged ? NEW_BLOCK_CLASS : undefined}>{stop.title || "Untitled idea"}</span>
              </h3>
              <div className="manifest-rich-editor">
                {/* Sanitized in previewVersion. */}
                <div className="ProseMirror" data-testid="version-preview" dangerouslySetInnerHTML={{ __html: preview.html }} />
              </div>
            </>
          ) : loading ? (
            <LoadingState variant="block" label="Loading versions…" />
          ) : error ? null : (
            <p className="manifest-versions-empty">No versions yet. Start writing and they appear here on their own.</p>
          )}
        </div>

        <footer className="manifest-versions-footer">
          {error && !data ? (
            <p role="alert" className="manifest-versions-about">
              {userFacingError(error, "Couldn't load the version history. Close it and try again.")}
            </p>
          ) : canSlide ? (
            <>
              <div className="manifest-versions-row">
                <div className="min-w-0">
                  <p className="manifest-versions-when" data-testid="version-when">{when}</p>
                  <p className="manifest-versions-about">{about}</p>
                </div>
                <p className="manifest-versions-change" data-change={change}>{change ? CHANGE_TEXT[change] : null}</p>
                <Button variant="primary" onClick={handleRestore} disabled={restoring || index === last}>
                  {restoring ? "Restoring…" : "Restore"}
                </Button>
              </div>
              <div className="manifest-versions-track">
                <button type="button" className="manifest-sidebar-icon" aria-label="Older version" disabled={index === 0} onClick={() => goTo(index - 1)}>
                  <ChevronLeftIcon className="h-[18px] w-[18px]" strokeWidth={1.6} />
                </button>
                <div className="manifest-versions-slider" style={{ "--at": index / last } as React.CSSProperties}>
                  {stops.length <= MAX_MARKS ? (
                    <div className="manifest-versions-marks" aria-hidden="true">
                      {stops.map((item, i) => (
                        <i key={item.id} data-past={i <= index} data-named={Boolean(item.version && versionNote(item.version))} />
                      ))}
                    </div>
                  ) : null}
                  <input
                    ref={sliderRef}
                    type="range"
                    min={0}
                    max={last}
                    step={1}
                    value={index}
                    onChange={(event) => goTo(Number(event.target.value))}
                    aria-label="Version"
                    aria-valuetext={`${when}, version ${index + 1} of ${stops.length}`}
                  />
                </div>
                <button type="button" className="manifest-sidebar-icon" aria-label="Newer version" disabled={index === last} onClick={() => goTo(index + 1)}>
                  <ChevronRightIcon className="h-[18px] w-[18px]" strokeWidth={1.6} />
                </button>
              </div>
            </>
          ) : (
            <p className="manifest-versions-about">
              {loading ? "Loading earlier versions…" : stop ? "Earlier versions appear here as you write." : null}
            </p>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
};

/** The note's history: slide to see it as it was, and restore any version. */
export const VersionHistory: React.FC<VersionHistoryProps> = ({ isOpen, ...props }) =>
  isOpen ? <VersionHistoryDialog key={props.ideaId} {...props} /> : null;

export default VersionHistory;
