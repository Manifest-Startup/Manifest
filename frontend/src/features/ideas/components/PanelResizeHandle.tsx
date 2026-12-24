import React from "react";

export const PANEL_MIN = 340;
/** The note always keeps at least half the window. */
const panelMax = () => Math.max(PANEL_MIN, Math.min(760, Math.round(window.innerWidth / 2)));
const clampWidth = (width: number) => Math.min(panelMax(), Math.max(PANEL_MIN, Math.round(width)));

/** The edge between the note and the panel: drag it, or use the arrow keys. Double-click resets it. */
const PanelResizeHandle: React.FC<{ width: number | null; onResize: (width: number | null) => void }> = ({ width, onResize }) => {
  const measured = (target: Element) => target.parentElement?.getBoundingClientRect();
  return (
    <div
      aria-label="Resize market research"
      aria-orientation="vertical"
      aria-valuemax={panelMax()}
      aria-valuemin={PANEL_MIN}
      aria-valuenow={width ?? clampWidth(window.innerWidth * 0.34)}
      className="manifest-panel-resize"
      onDoubleClick={() => onResize(null)}
      onKeyDown={(event) => {
        const step = event.key === "ArrowLeft" ? 24 : event.key === "ArrowRight" ? -24 : 0;
        if (!step) return;
        event.preventDefault();
        onResize(clampWidth((width ?? measured(event.currentTarget)?.width ?? PANEL_MIN) + step));
      }}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const box = measured(event.currentTarget);
        if (box) onResize(clampWidth(box.right - event.clientX));
      }}
      role="separator"
      tabIndex={0}
      title="Drag to resize. Double-click to reset."
    />
  );
};

export default PanelResizeHandle;
