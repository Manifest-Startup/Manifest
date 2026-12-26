import React, { useEffect, useMemo, useRef, useState } from "react";
import { type IconProps, ChevronRightIcon, CodeIcon, DatabaseIcon, MessageIcon, PaletteIcon, PuzzleIcon, SearchIcon, ShieldIcon, SparklesIcon, UserIcon } from "features/common-ui/icons";

import "./settings.css";
import { scrollBehavior } from "utils/motion";

/**
 * Settings shell: a sidebar of a few categories, one focused page per
 * category, and a search box that finds any individual setting.
 *
 * Design choices (from settings-UX research): group by what people think the
 * setting is about, most-used first; show status in the navigation instead of
 * long descriptions; search once settings no longer fit on one screen; keep
 * destructive actions last.
 */

export type SettingsIconName = "user" | "palette" | "sparkles" | "puzzle" | "code" | "database" | "shield" | "chat";

export interface SettingsItem {
  /** DOM id of the card or field this item scrolls to. */
  anchor: string;
  label: string;
  /** Extra words people might type for this setting. */
  keywords?: string;
}

export interface SettingsStatus {
  text: string;
  tone: "ok" | "warn" | "neutral";
}

export interface SettingsSection {
  id: string;
  label: string;
  summary: string;
  icon: SettingsIconName;
  status?: SettingsStatus | null;
  items: SettingsItem[];
  content: React.ReactNode;
}

interface SettingsViewProps {
  sections: SettingsSection[];
  activeId: string;
  onSelect: (sectionId: string) => void;
  /** Card to scroll to and highlight once the section is shown. */
  focusAnchor?: string | null;
  onFocusHandled?: () => void;
}

const SECTION_ICONS: Record<SettingsIconName, React.FC<IconProps>> = {
  user: UserIcon,
  palette: PaletteIcon,
  sparkles: SparklesIcon,
  puzzle: PuzzleIcon,
  code: CodeIcon,
  database: DatabaseIcon,
  shield: ShieldIcon,
  chat: MessageIcon,
};

/** One card inside a settings page. `id` is the anchor search results jump to. */
export const SettingsCard: React.FC<{
  id?: string;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  tone?: "default" | "danger";
  children: React.ReactNode;
}> = ({ id, title, description, action, tone = "default", children }) => (
  <section id={id} className={`manifest-panel settings-card ${tone === "danger" ? "settings-card-danger" : ""}`} aria-labelledby={id ? `${id}-title` : undefined}>
    <header className="settings-card-header">
      <div className="min-w-0">
        <h3 id={id ? `${id}-title` : undefined} className="settings-card-title">{title}</h3>
        {description ? <p className="settings-card-description">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
    <div className="settings-card-body">{children}</div>
  </section>
);

const normalize = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

interface SearchHit {
  section: SettingsSection;
  item: SettingsItem;
}

export const searchSettings = (sections: SettingsSection[], query: string): SearchHit[] => {
  const tokens = normalize(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const hits: Array<SearchHit & { score: number }> = [];
  for (const section of sections) {
    for (const item of section.items) {
      const label = normalize(item.label);
      const haystack = `${label} ${normalize(item.keywords ?? "")} ${normalize(section.label)}`;
      if (!tokens.every((token) => haystack.includes(token))) continue;
      // Whole-word match in the name first, then partial name match, then keyword-only.
      const labelWords = label.split(/[^a-z0-9]+/);
      const score = tokens.every((token) => labelWords.some((word) => word.startsWith(token)))
        ? 0
        : tokens.some((token) => label.includes(token))
          ? 1
          : 2;
      hits.push({ section, item, score });
    }
  }
  // Array.prototype.sort is stable, so equal scores keep the sidebar order.
  return hits.sort((a, b) => a.score - b.score).map(({ section, item }) => ({ section, item }));
};

const StatusPill: React.FC<{ status: SettingsStatus }> = ({ status }) => (
  <span className={`settings-status settings-status-${status.tone}`}>
    <span className="settings-status-dot" aria-hidden="true" />
    {status.text}
  </span>
);

const SettingsView: React.FC<SettingsViewProps> = ({ sections, activeId, onSelect, focusAnchor, onFocusHandled }) => {
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [pendingAnchor, setPendingAnchor] = useState<string | null>(null);

  const active = sections.find((section) => section.id === activeId) ?? sections[0];
  const hits = useMemo(() => searchSettings(sections, query), [sections, query]);
  const searching = query.trim().length > 0;

  // "/" focuses settings search here (it runs first, so the app-wide search leaves it alone);
  // ⌘K stays "search everything", as on every other page.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    if (focusAnchor) setPendingAnchor(focusAnchor);
  }, [focusAnchor]);

  // On phones the categories are a scrolling row; keep the selected one in view.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    const item = nav?.querySelector<HTMLElement>(".settings-nav-item.is-active");
    if (!nav || !item || nav.scrollWidth <= nav.clientWidth) return;
    nav.scrollTo?.({ left: item.offsetLeft - (nav.clientWidth - item.offsetWidth) / 2, behavior: scrollBehavior() });
  }, [active.id]);

  // Scroll to and briefly highlight the requested card once it is rendered.
  useEffect(() => {
    if (!pendingAnchor || searching) return;
    const timer = window.setTimeout(() => {
      const node = document.getElementById(pendingAnchor);
      if (node) {
        node.scrollIntoView?.({ behavior: scrollBehavior(), block: "start" });
        node.classList.remove("settings-flash");
        void node.offsetWidth;
        node.classList.add("settings-flash");
      }
      setPendingAnchor(null);
      onFocusHandled?.();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [pendingAnchor, activeId, searching, onFocusHandled]);

  const openHit = (hit: SearchHit) => {
    setQuery("");
    onSelect(hit.section.id);
    setPendingAnchor(hit.item.anchor);
  };

  const selectSection = (id: string) => {
    setQuery("");
    onSelect(id);
    window.requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
  };

  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setQuery("");
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlighted((index) => Math.min(index + 1, Math.max(hits.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlighted((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter" && hits[highlighted]) {
      event.preventDefault();
      openHit(hits[highlighted]);
    }
  };

  return (
    <div className="settings-layout" data-testid="settings-view">
      <aside className="settings-sidebar">
        <label className="settings-search">
          <SearchIcon className="settings-search-icon" size="sm" />
          <span className="sr-only">Search settings</span>
          <input
            ref={searchRef}
            type="search"
            value={query}
            placeholder="Search settings"
            aria-controls="settings-search-results"
            onChange={(event) => {
              setQuery(event.target.value);
              setHighlighted(0);
            }}
            onKeyDown={onSearchKeyDown}
          />
          {!searching ? <kbd className="settings-kbd" aria-hidden="true">/</kbd> : null}
        </label>

        <nav ref={navRef} aria-label="Settings sections" className="settings-nav">
          {sections.map((section) => {
            const selected = !searching && section.id === active.id;
            return (
              <button
                key={section.id}
                type="button"
                className={`settings-nav-item ${selected ? "is-active" : ""}`}
                aria-current={selected ? "page" : undefined}
                onClick={() => selectSection(section.id)}
              >
                <span className="settings-nav-icon">
                  {React.createElement(SECTION_ICONS[section.icon])}
                </span>
                <span className="settings-nav-text">
                  <span className="settings-nav-label">{section.label}</span>
                  {section.status ? <StatusPill status={section.status} /> : null}
                </span>
              </button>
            );
          })}
        </nav>
      </aside>

      <div className="settings-content">
        {searching ? (
          <div id="settings-search-results" role="region" aria-live="polite" aria-label="Search results">
            <p className="settings-eyebrow">Search</p>
            <h2 className="settings-title">
              {hits.length === 0 ? `No settings match “${query.trim()}”` : `${hits.length} ${hits.length === 1 ? "setting" : "settings"} for “${query.trim()}”`}
            </h2>
            {hits.length === 0 ? (
              <p className="settings-summary">Try a broader word, like “key”, “photo”, “delete” or “theme”.</p>
            ) : (
              <ul className="settings-results" role="listbox" aria-label="Matching settings">
                {hits.map((hit, index) => (
                  <li key={`${hit.section.id}-${hit.item.anchor}-${hit.item.label}`} role="option" aria-selected={index === highlighted}>
                    <button
                      type="button"
                      className={`settings-result ${index === highlighted ? "is-highlighted" : ""}`}
                      onMouseEnter={() => setHighlighted(index)}
                      onClick={() => openHit(hit)}
                    >
                      <span className="settings-nav-icon">
                        {React.createElement(SECTION_ICONS[hit.section.icon])}
                      </span>
                      <span className="min-w-0 flex-1 text-left">
                        <span className="block font-medium text-theme-primary">{hit.item.label}</span>
                        <span className="block text-xs text-theme-secondary">{hit.section.label}</span>
                      </span>
                      <ChevronRightIcon className="text-theme-secondary" size="sm" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div key={active.id} className="settings-pane">
            <header className="settings-pane-header">
              <h2 ref={headingRef} tabIndex={-1} className="settings-title">
                {active.label}
              </h2>
              <p className="settings-summary">{active.summary}</p>
            </header>
            <div className="settings-stack">{active.content}</div>
          </div>
        )}
      </div>
    </div>
  );
};

export default SettingsView;
