import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import Dialog from "features/common-ui/Dialog";

export type ConfirmOptions = {
  /** A question, sentence case, no full stop: "Revoke this key?" */
  title: string;
  /** What happens, in one or two sentences. */
  description?: string;
  /** The verb on the button: "Revoke", "Remove", "Restore". Never "OK". */
  confirmLabel: string;
  /** Destructive actions get the danger button. */
  destructive?: boolean;
};

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

const ConfirmContext = createContext<(options: ConfirmOptions) => Promise<boolean>>(() =>
  Promise.resolve(false),
);

/** Replaces window.confirm with Manifest's own dialog. Resolves true only when the person confirms. */
export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [pending, setPending] = useState<Pending | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setPending((previous) => {
          previous?.resolve(false);
          return { ...options, resolve };
        });
      }),
    [],
  );

  const settle = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Dialog
        open={pending !== null}
        onClose={() => settle(false)}
        title={pending?.title ?? ""}
        description={pending?.description}
        initialFocus={cancelRef}
        className="manifest-confirm"
        testId="confirm-dialog"
      >
        <div className="flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            className="manifest-control manifest-control-secondary"
            onClick={() => settle(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`manifest-control ${pending?.destructive ? "manifest-control-danger" : "manifest-control-primary"}`}
            onClick={() => settle(true)}
            data-testid="confirm-dialog-confirm"
          >
            {pending?.confirmLabel}
          </button>
        </div>
      </Dialog>
    </ConfirmContext.Provider>
  );
};

export const useConfirm = () => useContext(ConfirmContext);

export default ConfirmProvider;
