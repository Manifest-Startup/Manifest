// Mirrors of the GraphQL types in backend/app/graphql (camelCase schema).
// Only the fields the app selects are declared. Dates arrive as ISO strings.

export interface User {
  userId: string;
  email: string;
  createdAt: string | null;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  country: string | null;
  bio: string | null;
  state: string | null;
  profilePictureUrl: string | null;
  skills: string[];
}

export interface IdeaSummary {
  ideaId: string;
  userId: string;
  title: string;
  /** HTML from the web editor (TipTap); the phone edits it as Markdown. */
  description: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface Idea extends IdeaSummary {
  isPublished: boolean;
}

export interface SharedIdea {
  ideaId: string;
  title: string;
  description: string | null;
  userRole: string;
  createdAt: string;
}

export interface ReelCreator {
  userId: string;
  handle: string | null;
  name: string;
  role: string | null;
  initials: string | null;
  avatar: string | null;
  followerCount: number;
  isFollowing: boolean;
  /** Open Media's blue tick: identity checked with a photo ID. */
  verified: boolean;
}

export interface PitchReel {
  reelId: string;
  slug: string;
  title: string;
  subtitle: string | null;
  thesis: string | null;
  description: string | null;
  tags: string[];
  videoUrl: string | null;
  posterUrl: string | null;
  videoStatus: string | null;
  accentFrom: string | null;
  accentTo: string | null;
  createdAt: string;
  ideaId: string | null;
  creator: ReelCreator;
  stats: { likeCount: number; commentCount: number; shareCount: number };
  viewerState: { liked: boolean; reshared: boolean };
  /** 'manifest' for a founder's pitch, else the Open Media network ('lens', 'farcaster', ...). */
  source: string;
  /** Where an outside short was posted. */
  sourceUrl: string | null;
  /** Why it is in this feed, e.g. 'Fundraising'. */
  reason: string | null;
  /** Like, comment and reshare work on it from Manifest. */
  canReact: boolean;
}

export interface PitchReelComment {
  commentId: string;
  authorId: string;
  authorName: string;
  authorHandle: string | null;
  authorAvatar: string | null;
  body: string;
  createdAt: string;
  isMine: boolean;
}

export interface InboxConversation {
  conversationId: string;
  kind: string;
  source: string | null;
  title: string;
  initials: string | null;
  avatarColor: string | null;
  avatarUrl: string | null;
  group: boolean;
  company: string | null;
  preview: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
  ideaId: string | null;
  ideaTitle: string | null;
  canReply: boolean;
  /** The blue tick: a person verified with ID, or a mail sender verified by DMARC + BIMI. */
  verified: boolean;
}

export interface InboxSegment {
  text: string;
  url: string | null;
}

export interface InboxItem {
  kind: string;
  key: string;
  at: string | null;
  messageId: string | null;
  isMine: boolean;
  senderName: string | null;
  sentAt: string | null;
  subject: string | null;
  body: InboxSegment[];
  attachmentCount: number;
  quotedHistoryHidden: boolean;
  groupStart: boolean;
  groupEnd: boolean;
}

/** Someone on Open Media you can start a conversation with. */
export interface MessagePerson {
  id: string;
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
  verified: boolean;
}

export interface InboxThread {
  conversation: InboxConversation;
  items: InboxItem[];
}

export interface IdeaOwner {
  userId: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  bio: string | null;
  profilePictureUrl: string | null;
  canMessage: boolean;
  openMediaHandle: string | null;
}

export interface AIKeyStatus {
  configured: boolean;
  source: string | null;
  last4: string | null;
}

export interface SessionInfo {
  sessionId: string;
  current: boolean;
  createdAt: string | null;
  lastSeenAt: string | null;
  requestIp: string | null;
  userAgent: string | null;
  kind: string | null;
}

export interface OpenMediaLink {
  enabled: boolean;
  linked: boolean;
  needsReconnect: boolean;
  handle: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  connectUrl: string | null;
}

export interface SocialStats {
  followerCount: number;
  followingCount: number;
  isFollowing: boolean;
}

/** One turn of the idea guide conversation. */
export interface GuideTurn {
  role: 'user' | 'assistant' | string;
  content: string;
}

/** An idea guide conversation (the server calls it a qualification session). */
export interface GuideSession {
  id: string;
  ideaId: string | null;
  status: string;
  transcript: GuideTurn[];
  turnCount: number;
  qualificationScore: number | null;
  qualificationExplanation: string | null;
  ideaMarketNeed: number | null;
  ideaFeasibility: number | null;
  ideaDefensibility: number | null;
  ideaRevenuePotential: number | null;
  ideaTargetCustomer: string | null;
  ideaRisks: string | null;
  ideaCompetition: string | null;
  userGoals: string | null;
  userBudget: string | null;
  userTimeline: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** Something Manifest or one of the person's agents remembers. */
export interface Memory {
  id: string;
  text: string;
  kind: string;
  ideaId: string | null;
  ideaTitle: string | null;
  source: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export type WarnLevel = 'ok' | 'elevated' | 'critical' | 'over';

export interface CostDashboard {
  remainingUsd: number | null;
  pctOfCap: number;
  warnLevel: WarnLevel | string;
  limits: { monthlyVariableCapUsd: number | null; paused: boolean; currency: string | null };
  spend: { totalBillableUsd: number; eventCount: number; byAgentKind: { label: string; billableUsd: number }[] };
}

export interface VoteResult {
  voted: boolean;
  ideaId: string;
  voteCount: number;
}
