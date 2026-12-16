/**
 * Manifest brand and messaging: the one source of truth for customer-facing
 * names, taglines and calls to action in the web app. Manifest is the product
 * brand; Anyfound, Inc. is its parent company.
 *
 * Strategy, personas and the status of every claim live in
 * docs/brand/BRAND_AND_MESSAGING.md. Change copy here, not in components, and keep
 * public claims to what the product does today (that document lists them).
 *
 * Internal identifiers (package names, GraphQL types, the `manifest` plugin id,
 * cookies, storage keys, domains) intentionally stay "manifest".
 */

export const BRAND = {
  /** The product brand. */
  name: "Manifest",
  /** The parent company's brand. Always lowercase, also at the start of a sentence. */
  company: "anyfound",
  /** The registered legal name (incorporated Jan 1 2027), for copyright lines, credits and the company page. */
  companyLegal: "Anyfound, Inc.",
  /** Level 1: the emotional invitation. */
  tagline: "Start with a thought. See where it takes you.",
  /** Level 2: the functional benefit. */
  benefit: "Find out whether an idea is worth pursuing before you commit real time or money.",
  /** Level 5: the long-term vision. */
  mission: "To make bringing an idea to life almost as easy as having one.",
  philosophy: "You shouldn’t have to become an entrepreneur to be an innovator.",
  /** Short description for metadata and footers. */
  description: "Explore an idea, see what already exists, draft how it could work, and decide what to do next.",
  legalNote: "Drafts are a starting point, not legal, financial or investment advice.",
} as const;

/** Calls to action, shared so the same action is always worded the same way. */
export const CTA = {
  explore: "Explore an idea",
  exploreGuest: "Explore an idea, no sign-up",
  openWorkspace: "Open your ideas",
  howItWorks: "How it works",
  signIn: "Sign in",
  getApp: "Get the app",
  installApp: "Install Manifest",
} as const;

/**
 * The three people Manifest serves. `status` keeps the copy honest: only
 * "available" roles may promise something; the others say what exists today.
 */
export const PERSONAS = [
  {
    id: "innovators",
    prompt: "Have an idea?",
    title: "Explore its potential.",
    copy: "See what already exists, what's missing and what to do next, before you bet your time or money on it.",
    status: "available",
  },
  {
    id: "builders",
    prompt: "Have the skills?",
    title: "Find something worth building.",
    copy: "When someone invites you to an idea, its research, drafts and history are there before you commit. Browsing ideas to join is on the way.",
    status: "early",
  },
  {
    id: "investors",
    prompt: "Back early ideas?",
    title: "Follow the progress, not just the pitch.",
    copy: "See how an idea's thinking and work evolve over time. Discovery for investors is still being built, and nothing here is an offer to invest.",
    status: "early",
  },
] as const;
