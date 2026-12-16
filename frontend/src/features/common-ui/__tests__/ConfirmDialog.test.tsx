import React, { useState } from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Dialog from "features/common-ui/Dialog";
import { ConfirmProvider, useConfirm } from "features/common-ui/ConfirmDialog";

const Harness: React.FC<{ onResult: (ok: boolean) => void }> = ({ onResult }) => {
  const confirm = useConfirm();
  const [open, setOpen] = useState(true);
  return (
    <Dialog open={open} onClose={() => setOpen(false)} title="Share">
      <button
        type="button"
        onClick={async () =>
          onResult(await confirm({ title: "Remove Ada?", confirmLabel: "Remove", destructive: true }))
        }
      >
        Remove Ada
      </button>
    </Dialog>
  );
};

describe("ConfirmDialog", () => {
  it("resolves true when confirmed, with the verb on the button", async () => {
    const onResult = jest.fn();
    render(
      <ConfirmProvider>
        <Harness onResult={onResult} />
      </ConfirmProvider>,
    );
    fireEvent.click(screen.getByText("Remove Ada"));
    expect(screen.getByRole("dialog", { name: "Remove Ada?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(true));
  });

  it("Escape cancels only the confirm, not the dialog underneath", async () => {
    const onResult = jest.fn();
    render(
      <ConfirmProvider>
        <Harness onResult={onResult} />
      </ConfirmProvider>,
    );
    fireEvent.click(screen.getByText("Remove Ada"));
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
    expect(screen.queryByRole("dialog", { name: "Remove Ada?" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Share" })).toBeInTheDocument();
  });
});
