import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQuery } from "@apollo/client/react";

import Button from "features/common-ui/Button";
import { useConfirm } from "features/common-ui/ConfirmDialog";
import { useDialog } from "features/common-ui/hooks/useDialog";
import { ChevronLeftIcon, ChevronRightIcon } from "features/common-ui/icons";
import LoadingState from "features/common-ui/LoadingState";
import type { IdeaDeckShare } from "features/core/apollo/operationTypes";
import { GET_IDEA_DECK_SHARE, SHARE_IDEA_DECK, STOP_SHARING_IDEA_DECK } from "features/core/apollo/queries";
import { userFacingError } from "features/core/userFacingError";
import { DeckPrint } from "features/decks/DeckPrint";
import { DeckSlide } from "features/decks/DeckSlide";
import { DeckStage } from "features/decks/DeckStage";
import { slidesOf } from "features/decks/deckSlides";
import { useMessage } from "features/notifications/context/MessageContext";

const Present: React.FC<React.ComponentProps<typeof DeckStage> & { onClose: () => void }> = (props) => {
  const ref = useDialog<HTMLDivElement>(true, props.onClose);
  return createPortal(
    <div ref={ref} role="dialog" aria-modal="true" aria-label={`${props.title}, presenting`} tabIndex={-1}>
      <DeckStage {...props} />
    </div>,
    document.body,
  );
};

/** The idea as a pitch deck: look through it, present it, download it, or share its link. */
export const ShareDeck: React.FC<{ ideaId: string; onLoaded?: (share: IdeaDeckShare) => void }> = ({ ideaId, onLoaded }) => {
  const { setMessage } = useMessage();
  const confirm = useConfirm();
  const { data, error, refetch, updateQuery } = useQuery(GET_IDEA_DECK_SHARE, {
    variables: { ideaId },
    fetchPolicy: "cache-and-network", // the slides follow the idea, so read them on each open
  });
  const [shareDeck, { loading: sharing }] = useMutation(SHARE_IDEA_DECK, { variables: { ideaId } });
  const [stopSharing, { loading: stopping }] = useMutation(STOP_SHARING_IDEA_DECK, { variables: { ideaId } });
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState<"present" | "print" | "pptx" | null>(null);
  const [copied, setCopied] = useState(false);
  const urlRef = useRef<HTMLInputElement>(null);

  const share = data?.ideaDeckShare;
  const slides = useMemo(() => (share ? slidesOf(share.title, share.deck) : []), [share]);
  const at = Math.min(index, Math.max(slides.length - 1, 0));

  useEffect(() => {
    if (share) onLoaded?.(share);
  }, [share, onLoaded]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const closeMode = useCallback(() => setMode(null), []);

  const keep = (next?: IdeaDeckShare | null) => {
    if (next) updateQuery(() => ({ ideaDeckShare: next }));
    return next;
  };

  const copyLink = async () => {
    let url = share?.url;
    if (!url) {
      try {
        url = keep((await shareDeck()).data?.shareIdeaDeck)?.url;
      } catch (shareError) {
        setMessage(userFacingError(shareError, "Couldn't make the link. Try again."), "error");
        return;
      }
    }
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // The browser kept the clipboard to itself: the link is on, so select it to copy by hand.
      window.setTimeout(() => urlRef.current?.select(), 0);
      setMessage("The link is ready. Copy it from the box.", "info");
    }
  };

  const updateLink = async () => {
    try {
      keep((await shareDeck()).data?.shareIdeaDeck);
      setMessage("The link shows your latest slides.", "success");
    } catch (shareError) {
      setMessage(userFacingError(shareError, "Couldn't update the link. Try again."), "error");
    }
  };

  const turnOff = async () => {
    const agreed = await confirm({
      title: "Turn off this link?",
      description: "Anyone who has it can no longer open the deck. If you share again, you get a new link.",
      confirmLabel: "Turn off",
      destructive: true,
    });
    if (!agreed) return;
    try {
      keep((await stopSharing()).data?.stopSharingIdeaDeck);
      setMessage("The link is off.", "success");
    } catch (stopError) {
      setMessage(userFacingError(stopError, "Couldn't turn the link off. Try again."), "error");
    }
  };

  const downloadPowerPoint = async () => {
    if (!share) return;
    setMode("pptx");
    try {
      const { exportPitchDeckPptx } = await import("features/ideas/utils/exportPitchDeckPptx");
      await exportPitchDeckPptx(share.deck, share.title);
    } catch {
      setMessage("Couldn't download the deck. Try again.", "error");
    } finally {
      setMode(null);
    }
  };

  if (!share || slides.length === 0) {
    return error ? (
      <div className="manifest-share-loading">
        <div className="space-y-3 text-center" role="alert">
          <p className="manifest-share-note">{userFacingError(error, "Couldn't open the deck.")}</p>
          <Button variant="secondary" onClick={() => refetch()}>Try again</Button>
        </div>
      </div>
    ) : (
      <div className="manifest-share-loading"><LoadingState variant="block" label="Opening your deck…" /></div>
    );
  }

  return (
    <section aria-label="Pitch deck">
      <div className="manifest-share-slide">
        <DeckSlide key={at} slide={slides[at]} deckTitle={share.title} number={at + 1} count={slides.length} />
      </div>
      <div className="manifest-share-row manifest-share-tools">
        <div>
          <button type="button" className="manifest-sidebar-icon" aria-label="Previous slide" disabled={at === 0} onClick={() => setIndex(at - 1)}>
            <ChevronLeftIcon className="h-[18px] w-[18px]" strokeWidth={1.6} />
          </button>
          <span className="manifest-share-count" aria-live="polite">{at + 1} of {slides.length}</span>
          <button type="button" className="manifest-sidebar-icon" aria-label="Next slide" disabled={at === slides.length - 1} onClick={() => setIndex(at + 1)}>
            <ChevronRightIcon className="h-[18px] w-[18px]" strokeWidth={1.6} />
          </button>
        </div>
        <div>
          <button type="button" className="manifest-share-action" onClick={() => setMode("present")}>Present</button>
          <button type="button" className="manifest-share-action" onClick={() => setMode("print")}>PDF</button>
          <button type="button" className="manifest-share-action" disabled={mode === "pptx"} onClick={downloadPowerPoint}>
            {mode === "pptx" ? "Preparing…" : "PowerPoint"}
          </button>
        </div>
      </div>

      {share.canShare ? (
        <div className="manifest-share-link">
          <div className="manifest-share-row">
            {share.url ? (
              <input ref={urlRef} className="manifest-share-url" aria-label="Deck link" readOnly value={share.url} onFocus={(event) => event.target.select()} />
            ) : (
              <p className="manifest-share-note">Anyone with the link can see these slides, without an account. Your note stays private.</p>
            )}
            <Button variant="primary" onClick={copyLink} disabled={sharing}>
              {sharing && !share.url ? "Making link…" : copied ? "Copied" : "Copy link"}
            </Button>
          </div>
          {share.url ? (
            <div className="manifest-share-status">
              <p className="manifest-share-note">
                {share.upToDate ? "Anyone with the link can see these slides." : "The link shows your earlier slides."}
              </p>
              <div className="flex shrink-0">
                {share.upToDate ? null : (
                  <button type="button" className="manifest-share-action" disabled={sharing} onClick={updateLink}>
                    {sharing ? "Updating…" : "Update slides"}
                  </button>
                )}
                <button type="button" className="manifest-share-action" disabled={stopping} onClick={turnOff}>Turn off</button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {mode === "present" ? <Present title={share.title} slides={slides} startAt={at} onClose={closeMode} /> : null}
      {mode === "print" ? <DeckPrint title={share.title} slides={slides} onDone={closeMode} /> : null}
    </section>
  );
};

export default ShareDeck;
