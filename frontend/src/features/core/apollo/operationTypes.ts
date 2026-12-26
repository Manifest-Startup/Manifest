/**
 * Result and variable shapes for the GraphQL operations in `./queries.ts`.
 *
 * Each shape mirrors the fields the matching gql document selects, so the
 * documents can be exported as `TypedDocumentNode`s and Apollo hooks infer
 * `data` / `variables` without per-call-site generics. Keep a shape in sync
 * when you change the selection set of its document.
 */
/** What startGuestSession returns: the guest's session token and identity. */
export interface GuestSessionPayload {
  token: string;
  userId: string;
  mergeSecret: string;
  email: string;
}
import type { PitchReelFeedRow } from "features/pitch-reels/mapPitchReelToShortClip";

// ------------------------------ Ideas ------------------------------------

/** `IdeaFields` fragment. */
export interface IdeaRecord {
  ideaId: string;
  title: string;
  description: string | null;
  pitchDeck: string | null;
  productRequirementsDocument: string | null;
  provisionalPatent: string | null;
  businessModelCanvas: string | null;
  similarIdeas: string | null;
  isPublished: boolean;
  requiredSkills: string[] | null;
}

/** `IdeaCoreFields` fragment. */
export interface IdeaCore {
  ideaId: string;
  userId: string;
  title: string;
  description: string | null;
  isPublished: boolean;
}

/** `IdeaSummaryFields` fragment (workspace list). */
export interface IdeaSummary {
  ideaId: string;
  userId: string;
  title: string;
  hasDescription: boolean;
  createdAt: string;
  isPublished: boolean;
  generatedAssetCount: number | null;
}

export interface IdeaIdVariables {
  ideaId: string;
}

export interface GetIdeasData {
  ideas: IdeaSummary[];
}

export interface GetIdeaData {
  idea: IdeaRecord | null;
}

export interface GetIdeaCoreData {
  idea: IdeaCore | null;
}

export interface CreateIdeaData {
  createIdea: {
    ideaId: string;
    title: string;
    description: string | null;
  } | null;
}

export interface CreateIdeaVariables {
  title: string;
  description?: string | null;
}

export interface UpdateIdeaData {
  updateIdea: IdeaRecord | null;
}

export interface UpdateIdeaVariables {
  ideaId: string;
  title?: string | null;
  description?: string | null;
  requiredSkills?: string[] | null;
}

export interface DeleteIdeaData {
  deleteIdea: boolean;
}

export interface TogglePublishIdeaData {
  togglePublishIdea: {
    ideaId: string;
    isPublished: boolean;
  } | null;
}

export interface FindSimilarIdeasData {
  findSimilarIdeas: {
    similarIdeas: string;
  };
}

export interface FindSimilarIdeasVariables {
  ideaDescription: string;
}

export type LandscapeKind = "product" | "research" | "discussion" | "concept" | "idea";

export interface LandscapeItem {
  kind: LandscapeKind | string;
  title: string;
  source: string;
  url: string | null;
  snippet: string | null;
  year: number | null;
  metric: string | null;
  ideaId: string | null;
  image?: string | null;
  screenshot?: string | null;
  price?: string | null;
}

export interface LandscapeSource {
  name: string;
  ok: boolean;
  count: number;
}

export interface LandscapeSentence {
  text: string;
  citations: number[];
  quote: string | null;
}

export interface LandscapeParagraph {
  lead: string;
  sentences: LandscapeSentence[];
}

/** observed: a source says so. reading: our interpretation. open: nothing found settles it. */
export interface InsightSentence extends LandscapeSentence {
  basis: "observed" | "reading" | "open" | string;
}

export interface InsightCard {
  source: number;
  problem: string | null;
  audience: string | null;
  relation: string | null;
  difference: string | null;
}

export interface InsightVisual {
  kind: "comparison" | "trend" | "quotes" | "positioning" | string;
  takeaway: string;
  note: string | null;
  columns: string[];
  rows: Array<{ source: number; cells: string[] }>;
  points: Array<{ label: string; x: number; y: number; source: number | null }>;
}

export interface LandscapeInsight {
  take: InsightSentence[];
  cards: InsightCard[];
  visuals: InsightVisual[];
  gap: { sentences: InsightSentence[]; visual: InsightVisual | null } | null;
}

export interface IdeaLandscape {
  summary: LandscapeParagraph[];
  summaryBy: "ai" | "sources" | string;
  query: string;
  terms: string[];
  items: LandscapeItem[];
  sources: LandscapeSource[];
  aiAvailable: boolean;
  /** Why a saved key didn't write the read. */
  aiProblem?: string | null;
  insight?: LandscapeInsight | null;
}

export interface IdeaLandscapeData {
  ideaLandscape: IdeaLandscape;
}

export interface IdeaLandscapeVariables {
  text: string;
  title?: string | null;
  query?: string | null;
  ideaId?: string | null;
}

export interface ExportIdeasData {
  exportIdeas: {
    content: string;
    format: string;
    filename: string;
  } | null;
}

export interface ExportIdeasVariables {
  format: string;
}

export interface ImportIdeasData {
  importIdeas: {
    importedCount: number;
    skippedCount: number;
    errors: string[];
  } | null;
}

export interface ImportIdeasVariables {
  fileContent: string;
  fileFormat: string;
  filename: string;
}

// ------------------------------ Auth -------------------------------------

export interface MessageResult {
  success: boolean;
  message: string;
}

export interface StartGuestSessionData {
  startGuestSession: GuestSessionPayload | null;
}

// ----------------------------- Account -----------------------------------

/** Selection shared by `account` and `updateAccount`. */
export interface AccountProfile {
  userId: string;
  email: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  country: string | null;
  bio: string | null;
  address: string | null;
  state: string | null;
  gravatarHash: string | null;
  profilePictureUrl: string | null;
  skills: string[] | null;
}

export interface UpdateAccountData {
  updateAccount: AccountProfile | null;
}

export interface UpdateAccountVariables {
  input: {
    firstName?: string | null;
    lastName?: string | null;
    email?: string | null;
    username?: string | null;
    country?: string | null;
    bio?: string | null;
    address?: string | null;
    state?: string | null;
    gravatarHash?: string | null;
    profilePictureUrl?: string | null;
    skills?: string[] | null;
  };
}

export interface IntegrationRecord {
  integrationId: string;
  userId: string;
  serviceName: string;
  serviceId: string;
  connectedAt: string;
  metadata: string | null;
  /** The partner's own sign-in completed (Manifest holds credentials). */
  linked?: boolean;
}

export interface StartIntegrationConnectionData {
  startIntegrationConnection: {
    serviceId: string;
    status: 'connected' | 'already_connected' | 'needs_browser';
    message: string;
    connectUrl: string | null;
  };
}

export interface StartIntegrationConnectionVars {
  serviceId: string;
  name?: string | null;
}

export interface GetIntegrationsData {
  integrations: IntegrationRecord[];
}

export interface RevokeOtherAccountSessionsData {
  revokeOtherAccountSessions: number;
}

export interface SessionInfo {
  sessionId: string;
  current: boolean;
  createdAt?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
  lastSeenAt?: string | null;
  requestIp?: string | null;
  userAgent?: string | null;
  /** `browser`, or `cli` for a Manifest CLI session (its label is in `userAgent`). */
  kind?: string | null;
}

export interface GetMySessionsData {
  mySessions: SessionInfo[];
}

export interface PrivacyStatus {
  exportAvailable: boolean;
  deletionRequestedAt: string | null;
  guestRetentionDays: number;
}

export interface GetPrivacyStatusData {
  privacyStatus: PrivacyStatus | null;
}

// --------------------------- Investments ---------------------------------

export interface PortfolioItem {
  investmentId: string;
  ideaId: string;
  ideaTitle: string;
  ideaDescription: string | null;
  cashAmount: number;
  sweatEquityValue: number;
  equityPercentage: number;
  status: string;
  createdAt: string;
}

export interface GetMyPortfolioData {
  myPortfolio: PortfolioItem[];
}

export interface CalculateSweatEquityData {
  calculateSweatEquity: {
    sweatValue: number;
    equityPercentage: number;
    hours: number;
    hourlyRate: number;
  } | null;
}

export interface CalculateSweatEquityVariables {
  hours: number;
  hourlyRate?: number | null;
  totalValuation?: number | null;
}

// ----------------------------- Social ------------------------------------

export interface ToggleFollowData {
  toggleFollow: {
    following: boolean;
    followedId: string;
  } | null;
}

export interface ToggleFollowVariables {
  followedId: string;
}

export interface ToggleUpvoteData {
  toggleUpvote: {
    voted: boolean;
    ideaId: string;
    voteCount: number;
  } | null;
}

export interface GetPitchReelsFeedData {
  pitchReelsFeed: PitchReelFeedRow[];
}

export interface GetPitchReelsFeedVariables {
  limit?: number | null;
}

// ---------------------------- Messaging ----------------------------------
// Messages live in Open Media; conversation, message and other-user ids are Open Media ids.

export interface Conversation {
  conversationId: string;
  otherUserId: string;
  otherUserName: string;
  otherUserHandle?: string | null;
  otherUserAvatar?: string | null;
  ideaId?: string | null;
  ideaTitle?: string | null;
  lastMessageAt: string;
  lastMessagePreview?: string | null;
  unreadCount: number;
}

export interface InboxConversation {
  conversationId: string;
  kind: "chat" | "email" | "bridged" | string;
  source: string;
  title: string;
  initials: string;
  avatarColor?: string | null;
  avatarUrl?: string | null;
  group: boolean;
  company?: string | null;
  preview?: string | null;
  lastMessageAt: string;
  unreadCount: number;
  ideaId?: string | null;
  ideaTitle?: string | null;
  canReply: boolean;
}

export interface InboxTextSegment {
  text: string;
  url?: string | null;
}

export interface InboxItem {
  kind: "time" | "message" | string;
  key: string;
  at?: string | null;
  messageId?: string | null;
  isMine: boolean;
  senderName?: string | null;
  sentAt?: string | null;
  source?: string | null;
  subject?: string | null;
  body: InboxTextSegment[];
  attachmentCount: number;
  quotedHistoryHidden: boolean;
  groupStart: boolean;
  groupEnd: boolean;
}

export interface GetMyInboxData {
  myInbox: InboxConversation[];
}

export interface GetMyInboxVariables {
  limit?: number | null;
}

export interface GetInboxConversationData {
  inboxConversation: { conversation: InboxConversation; items: InboxItem[] };
}

export interface GetInboxConversationVariables {
  conversationId: string;
}

export interface ReplyInInboxData {
  replyInInbox: boolean;
}

export interface ReplyInInboxVariables {
  conversationId: string;
  content: string;
  replyToMessageId?: string | null;
  clientId?: string | null;
}

/** Goals that run (ADR 0020): steps, approvals waiting for the person, and a progress report. */
export interface GoalApproval {
  id: string;
  goalId: string;
  summary: string;
  consequences: string;
  riskTier: number;
  scopeSha256: string;
  status: string;
  scope: { to?: string | null; action?: string | null } | null;
}

export interface StandingAuthorization {
  id: string;
  action: string;
  recipients: string[];
  maxPerWeek: number;
  usedThisWeek: number;
  expiresAt: string | null;
}

export interface GetStandingAuthorizationsData {
  standingAuthorizations: StandingAuthorization[];
}

export interface GrantStandingAuthorizationData {
  grantStandingAuthorization: StandingAuthorization;
}

export interface GrantStandingAuthorizationVariables {
  recipients: string[];
  maxPerWeek?: number;
  days?: number;
}

export interface RevokeStandingAuthorizationData {
  revokeStandingAuthorization: StandingAuthorization;
}

export interface GoalReport {
  completed: string[];
  inProgress: string[];
  waiting: string[];
  needsYou: string[];
  next: string[];
}

/** The message a goal prepared, and where it stands (Goal.draft). */
export interface GoalDraft {
  channel: "email" | "open_media";
  to: string | null;
  toName: string | null;
  organization: string | null;
  subject: string | null;
  body: string | null;
  why: string | null;
  evidence: { text: string; url: string }[];
  followUp: string | null;
  composeUrl: string | null;
  edited: boolean;
  sendStatus: string | null;
  sendError: string | null;
  sentAt: string | null;
  /** The Open Media chat a sent message went into (Open Media messages only). */
  conversationId?: string | null;
  from: string | null;
  /** False when no mailbox can send yet (known before Send); null when not checked. */
  mailboxReady?: boolean | null;
  replyStatus: string | null;
  reply: string | null;
  /** A delivery-failure notice came back for it, and the server's reason. */
  bounced?: boolean;
  bounceReason?: string | null;
  /** 1 or 2 for a follow-up; 0 for a first message. */
  followUpNumber?: number;
  followedUp?: boolean;
  /** Whether a follow-up can be prepared now, and if not why (or from when). */
  followUpState?: { allowed: boolean; reason: string | null; after: string | null };
}

export interface FollowUpGoalData {
  followUpGoal: GoalSummary;
}

export interface GoalSummary {
  id: string;
  title: string;
  status: string;
  approvals: GoalApproval[];
  report: GoalReport | null;
  draft: GoalDraft | null;
}

export interface EditGoalDraftVariables {
  goalId: string;
  body?: string | null;
  subject?: string | null;
}

export interface EditGoalDraftData {
  editGoalDraft: GoalSummary;
}

export interface RetryGoalStepData {
  retryGoalStep: GoalSummary;
}

export interface GoalTimelineEvent {
  type: string;
  summary: string;
  createdAt: string | null;
}

export interface GoalFact {
  id: string;
  subject: string;
  predicate: string;
  value: string;
  kind: string;
  confidence: number;
  status: string;
}

export interface GetGoalTimelineData {
  goal: { id: string; timeline: GoalTimelineEvent[]; facts: GoalFact[] };
}

export interface GetGoalsData {
  goals: GoalSummary[];
}

export interface DecideApprovalVariables {
  approvalId: string;
  approve: boolean;
  scopeSha256: string;
}

export interface DecideApprovalData {
  decideApproval: GoalSummary;
}

export interface MarkInboxReadData {
  markInboxRead: boolean;
}

export interface MarkConversationReadVariables {
  conversationId: string;
}

export interface GetUnreadMessageCountData {
  unreadMessageCount: {
    count: number;
  } | null;
}

export interface IdeaOwner {
  userId: string;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  bio: string | null;
  profilePictureUrl: string | null;
  ideaId: string;
  ideaTitle: string | null;
  isPublished: boolean;
  canMessage: boolean;
  /** Founder's Open Media handle; null until they link Open Media. */
  openMediaHandle: string | null;
}

export interface GetIdeaOwnerData {
  ideaOwner: IdeaOwner | null;
}

/** One of the person's own Open Media contacts; neither handle nor email means only a phone number. */
export interface MessageContact {
  id: string;
  name: string;
  handle: string | null;
  email: string | null;
}

export interface OpenMediaContactsData {
  openMediaContacts: MessageContact[];
}

export interface MessagePerson {
  id: string;
  handle: string;
  displayName: string | null;
  avatarUrl: string | null;
}

export interface FindPeopleToMessageData {
  findPeopleToMessage: MessagePerson[];
}

export interface FindPeopleToMessageVariables {
  query: string;
}

export interface MessagePersonData {
  messagePerson: { conversationId: string };
}

export interface MessagePersonVariables {
  handle: string;
}

export interface EmailPersonData {
  emailPerson: boolean;
}

export interface EmailPersonVariables {
  email: string;
  subject: string;
  content: string;
  clientId: string;
  name?: string | null;
}

export interface StartConversationData {
  startConversation: Conversation | null;
}

export interface StartConversationVariables {
  otherUserId: string;
  ideaId?: string | null;
}

// ---------------------------- Open Media ---------------------------------

export interface OpenMediaLinkStatus {
  enabled: boolean;
  linked: boolean;
  needsReconnect: boolean;
  handle: string | null;
  displayName: string | null;
  connectUrl: string;
}

export interface GetOpenMediaLinkData {
  openMediaLink: OpenMediaLinkStatus | null;
}

export interface GetOpenMediaRealtimeTokenData {
  openMediaRealtimeToken: {
    supabaseUrl: string;
    anonKey: string;
    accessToken: string;
    expiresAt: string | null;
    omUserId: string | null;
  } | null;
}

// ---------------------------- Pitch reels --------------------------------

export interface PitchReelCommentRow {
  commentId: string;
  reelId: string;
  authorId: string;
  authorName: string;
  authorHandle?: string | null;
  authorAvatar?: string | null;
  body: string;
  createdAt: string;
  isMine: boolean;
}

export interface GetPitchReelCommentsData {
  pitchReelComments: PitchReelCommentRow[];
}

export interface GetPitchReelCommentsVariables {
  reelId: string;
  limit?: number | null;
}

export interface TogglePitchReelLikeData {
  togglePitchReelLike: { reelId: string; liked: boolean; likeCount: number | null } | null;
}

export interface TogglePitchReelLikeVariables {
  reelId: string;
  liked: boolean;
}

export interface ResharePitchReelData {
  resharePitchReel: { reelId: string; reshared: boolean; shareCount: number | null } | null;
}

export interface ResharePitchReelVariables {
  reelId: string;
  reshared: boolean;
}

export interface CreatePitchReelCommentData {
  createPitchReelComment: { comment: PitchReelCommentRow } | null;
}

export interface CreatePitchReelCommentVariables {
  reelId: string;
  body: string;
}

// -------------------------- Collaboration --------------------------------

export interface Collaborator {
  collaboratorId: string | null;
  ideaId: string;
  userId: string;
  role: string;
  status: string;
  userEmail: string | null;
  userName: string | null;
  userAvatar: string | null;
}

export interface GetIdeaCollaboratorsData {
  ideaCollaborators: Collaborator[];
}

export interface CollaborationInvitation {
  collaboratorId: string;
  ideaId: string;
  role: string;
  status: string;
  ideaTitle: string | null;
  ideaDescription: string | null;
  inviterName: string | null;
  invitedAt: string | null;
}

export interface GetMyCollaborationInvitationsData {
  myCollaborationInvitations: CollaborationInvitation[];
}

export interface IdeaVersion {
  versionId: string;
  ideaId: string;
  versionNumber: number;
  title: string | null;
  description: string | null;
  createdBy: string;
  createdAt: string;
  changeSummary: string | null;
  creatorName: string | null;
  creatorAvatar: string | null;
  versionKind?: string | null;
}

/** The idea as a pitch deck, and its share link when the owner turned one on (ADR 0032). */
export interface IdeaDeckShare {
  ideaId: string;
  title: string;
  deck: string;
  fromNote: boolean;
  canShare: boolean;
  url: string | null;
  upToDate: boolean;
}

export interface GetIdeaDeckShareData {
  ideaDeckShare: IdeaDeckShare;
}

export interface GetIdeaDeckFileData {
  ideaDeckFile: { filename: string; url: string };
}

export interface GetSharedDeckData {
  sharedDeck: { title: string; deck: string } | null;
}

export interface GetIdeaVersionsData {
  ideaVersions: IdeaVersion[];
}

export interface InviteCollaboratorVariables {
  input: {
    ideaId: string;
    email: string;
    role: string;
  };
}

export interface InviteCollaboratorData {
  inviteCollaborator: MessageResult | null;
}

// --------------------------- Bring your own key --------------------------
/** `source`: "user" (customer's own key), "agent" (their Claude Code or Codex, no key), "platform" or "none". */
export interface AiKeyStatus {
  configured: boolean;
  source: "user" | "agent" | "platform" | "none";
  last4: string | null;
  /** The agent's name when `source` is "agent". */
  agent: string | null;
}

export interface DocumentGeneration {
  id: string;
  status: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  documentTypes: string[];
  savedDocuments: string[];
  failedDocuments: string[];
  errorMessage: string | null;
  createdAt: string | null;
}

export interface GetDocumentGenerationData {
  documentGeneration: DocumentGeneration | null;
}

export interface GetAiKeyStatusData {
  aiKeyStatus: AiKeyStatus;
}

export interface SaveOpenaiApiKeyData {
  saveOpenaiApiKey: AiKeyStatus;
}

export interface SaveOpenaiApiKeyVariables {
  apiKey: string;
}

export interface RemoveOpenaiApiKeyData {
  removeOpenaiApiKey: AiKeyStatus;
}

export interface ApolloKeyStatus {
  connected: boolean;
  last4?: string | null;
}

export interface GetApolloKeyStatusData {
  apolloKeyStatus: ApolloKeyStatus;
}

export interface SaveApolloApiKeyData {
  saveApolloApiKey: ApolloKeyStatus;
}

export interface SaveApolloApiKeyVariables {
  apiKey: string;
}

export interface RemoveApolloApiKeyData {
  removeApolloApiKey: ApolloKeyStatus;
}

// --------------------------- Memory (ADR 0021) ---------------------------
/** One lasting fact, kept as a Markdown file in the person's vault (Memory/…). */
export interface MemoryItem {
  id: string;
  text: string;
  kind: string;
  ideaId: string | null;
  ideaTitle: string | null;
  source: string | null;
  conversation: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  path: string;
}

export interface RecallData {
  recall: MemoryItem[];
}

export interface RecallVariables {
  query?: string;
  ideaId?: string | null;
  limit?: number;
}

export interface GetMemoriesData {
  memories: MemoryItem[];
}

export interface UpdateMemoryData {
  updateMemory: MemoryItem;
}

export interface UpdateMemoryVariables {
  memoryId: string;
  text: string;
}

export interface ForgetMemoryData {
  forgetMemory: MemoryItem;
}

export interface ForgetMemoryVariables {
  memoryId: string;
}

export interface ConversationTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface SaveVoiceConversationData {
  saveVoiceConversation: { path: string | null; turns: number; memories: MemoryItem[] };
}

export interface SaveVoiceConversationVariables {
  turns: ConversationTurn[];
  ideaId?: string | null;
  startedAt?: string | null;
  agent?: string | null;
  extract?: boolean;
}

// ------------------------------ Live updates -------------------------------

/** What changed (docs/REALTIME.md). `ready` means "subscribed: refetch once to catch up". */
export type LiveUpdateKind = "ready" | "messages" | "goals" | "documents" | "generation" | "pitchReels";

/** `LiveUpdates` subscription: a change hint (ids only), never content. */
export interface LiveUpdate {
  kind: LiveUpdateKind;
  ideaId: string | null;
  goalId: string | null;
  jobId: string | null;
  conversationId: string | null;
  reelId: string | null;
}

export interface LiveUpdatesData {
  liveUpdates: LiveUpdate;
}

// ------------------------- Saved notes (issue #159) -------------------------
/** One file of the person's vault kept in their account (Notes/…, Memory/…). */
export interface VaultFile {
  path: string;
  content: string | null;
  deleted: boolean;
  updatedAt: string | null;
}

export interface GetVaultFilesData {
  vaultFiles: { files: VaultFile[] };
}
