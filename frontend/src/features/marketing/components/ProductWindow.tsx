import React from "react";
import { FiCheck, FiFileText, FiGrid, FiLayers, FiSearch, FiShield } from "react-icons/fi";

import ManifestLogo from "features/common-ui/ManifestLogo";

import { vars } from "./marketingUi";

const workspaceDocs = [
  { icon: FiSearch, label: "Similar ideas" },
  { icon: FiGrid, label: "Business model" },
  { icon: FiLayers, label: "Pitch deck" },
  { icon: FiCheck, label: "Product requirements" },
  { icon: FiShield, label: "Patent notes" },
];

const canvasCells = [
  { title: "Who it's for", line: "Busy families and home cooks", span: "" },
  { title: "Why it matters", line: "A warm meal, a block away", span: "sm:col-span-2" },
  { title: "How people find it", line: "Neighborhood groups", span: "" },
  { title: "How it pays", line: "Small fee per shared meal", span: "" },
  { title: "What it costs", line: "Trust, safety and payments", span: "" },
];

/**
 * An example idea in the workspace, drawn in markup: crisp at any size,
 * themable, and it plays a short drafting sequence once (still under reduced motion).
 */
const ProductWindow: React.FC = () => (
  <div className="mf-window overflow-hidden text-left">
    <div className="flex items-center gap-3 border-b border-[var(--mf-border)] bg-[var(--mf-window-bar)] px-4 py-3">
      <span className="flex gap-2" aria-hidden="true">
        <span className="mf-traffic bg-[#ff5f57]" />
        <span className="mf-traffic bg-[#febc2e]" />
        <span className="mf-traffic bg-[#28c840]" />
      </span>
      <p className="mf-muted flex min-w-0 flex-1 items-center justify-center gap-1.5 text-xs font-medium">
        <ManifestLogo size={14} />
        <span className="hidden sm:inline">Ideas</span>
        <span aria-hidden="true" className="hidden opacity-50 sm:inline">/</span>
        <span className="truncate text-[var(--mf-text)]">Neighborhood meal exchange</span>
      </p>
      <span className="mf-muted hidden rounded-full px-2.5 py-1 text-[0.68rem] font-semibold shadow-[inset_0_0_0_1px_var(--mf-border-strong)] sm:inline">
        Private
      </span>
    </div>

    <div className="grid grid-cols-1 sm:grid-cols-[232px_1fr]">
      <aside className="hidden border-r border-[var(--mf-border)] p-3 sm:block" aria-label="Documents">
        <p className="mf-muted px-2.5 pb-2 pt-1 text-[0.68rem] font-semibold">Example idea</p>
        <ul className="space-y-0.5 text-[0.8rem]">
          <li className="flex items-center gap-2.5 rounded-lg bg-[color-mix(in_srgb,var(--mf-blue)_12%,transparent)] px-2.5 py-2 font-semibold text-[var(--mf-blue)]">
            <FiFileText aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            The thought
          </li>
          {workspaceDocs.map(({ icon: Icon, label }, i) => (
            <li key={label} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[var(--mf-text)]">
              <Icon aria-hidden="true" className="mf-muted h-3.5 w-3.5 shrink-0" />
              {label}
              <span className="mf-status ml-auto shrink-0" style={vars({ "--i": i })} aria-hidden="true" />
            </li>
          ))}
        </ul>
        <div className="mt-6 px-2.5 pb-2">
          <div className="mf-progress" aria-hidden="true"><span /></div>
          <p className="mf-swap mt-2 text-[0.7rem] font-medium">
            <span className="mf-swap-out mf-muted" aria-hidden="true">Drafting…</span>
            <span className="mf-swap-in text-[var(--mf-green)]">5 drafts ready to review</span>
          </p>
        </div>
      </aside>

      <div className="p-5 sm:p-8">
        <p className="mf-muted text-[0.7rem] font-semibold">The thought, in your words</p>
        <p className="mt-2 text-[1.3rem] font-semibold leading-snug tracking-[-0.025em] sm:text-[1.6rem]">
          “Neighbors keep throwing out good food while others skip dinner.”
          <span className="mf-caret" aria-hidden="true" />
        </p>

        <p className="mf-muted mt-7 text-[0.7rem] font-semibold">First draft of the business model</p>
        <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {canvasCells.map((cell, i) => (
            <div key={cell.title} className={`mf-cell p-3.5 ${cell.span}`} style={vars({ "--i": i })}>
              <p className="mf-muted text-[0.68rem] font-semibold">{cell.title}</p>
              <p className="mt-1.5 text-[0.8rem] font-medium leading-5">{cell.line}</p>
              <span className="mf-skeleton mt-3 w-4/5" />
              <span className="mf-skeleton mt-1.5 w-1/2" />
            </div>
          ))}
          <div className="mf-cell col-span-2 flex flex-col justify-center p-3.5 sm:col-span-1" style={vars({ "--i": 5 })}>
            <p className="mf-muted text-[0.68rem] font-semibold">Already out there</p>
            <p className="mt-1.5 text-[0.8rem] font-medium leading-5">3 similar ideas, with sources</p>
          </div>
        </div>

        <div className="mf-next mt-5 flex items-center gap-3 rounded-xl bg-[color-mix(in_srgb,var(--mf-blue)_9%,transparent)] p-3.5 shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--mf-blue)_22%,transparent)]">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--mf-blue)] text-xs font-bold text-white">1</span>
          <p className="text-sm font-semibold text-[var(--mf-text)]">
            Next step: <span className="font-medium">talk to 10 neighbors before building anything.</span>
          </p>
        </div>
      </div>
    </div>
  </div>
);

export default ProductWindow;
