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
  description: string | null;
  hasDescription: boolean;
  createdAt: string;
  isPublished: boolean;
  generatedAssetCount: number;
}

export interface Idea {
  ideaId: string;
  userId: string;
  title: string;
  description: string | null;
  createdAt: string;
  pitchDeck: string | null;
  productRequirementsDocument: string | null;
  provisionalPatent: string | null;
  businessModelCanvas: string | null;
  similarIdeas: string | null;
  isPublished: boolean;
  requiredSkills: string[];
}

export type DocumentKind = 'pitch_deck' | 'product_requirements_document' | 'provisional_patent' | 'similar_ideas';

export type CanvasSectionName =
  | 'key_partners'
  | 'key_activities'
  | 'key_resources'
  | 'value_propositions'
  | 'customer_relationships'
  | 'channels'
  | 'customer_segments'
  | 'cost_structure'
  | 'revenue_streams';

export interface BmcSection {
  sectionName: string;
  content: string | null;
  contentFormat: string | null;
  needsUserReview: boolean;
  lastGeneratedAt: string | null;
  lastUserEditAt: string | null;
}

export interface QualificationTurn {
  role: string;
  content: string;
}

export interface QualificationSession {
  id: string;
  ideaId: string | null;
  initialIdeaText: string;
  status: string;
  transcript: QualificationTurn[];
  nextQuestion: string | null;
  turnCount: number;
  qualificationScore: number | null;
  qualificationExplanation: string | null;
  ideaMarketNeed: number | null;
  ideaFeasibility: number | null;
  ideaDefensibility: number | null;
  ideaRevenuePotential: number | null;
  ideaTargetCustomer: string | null;
  ideaRisks: string | null;
  createdAt: string | null;
}

export interface Collaborator {
  collaboratorId: string | null;
  userId: string;
  role: string;
  status: string;
  userEmail: string | null;
  userName: string | null;
  userAvatar: string | null;
}

export interface SharedIdea {
  ideaId: string;
  title: string;
  description: string | null;
  userRole: string;
  createdAt: string;
}

export interface CollaborationInvitation {
  collaboratorId: string;
  ideaId: string;
  role: string;
  ideaTitle: string | null;
  ideaDescription: string | null;
  inviterName: string | null;
}

export interface IdeaVersion {
  versionId: string;
  versionNumber: number;
  title: string | null;
  description: string | null;
  createdAt: string;
  changeSummary: string | null;
  creatorName: string | null;
  versionKind: string | null;
}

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

export interface Investment {
  investmentId: string;
  investorId: string;
  cashAmount: number;
  sweatEquityHours: number;
  sweatEquityValue: number;
  equityPercentage: number;
  investmentType: string;
  role: string | null;
  status: string;
  notes: string | null;
  createdAt: string;
  investorName: string | null;
  investorAvatar: string | null;
}

export interface CapTableEntry {
  entryId: string;
  stakeholderType: string;
  equityPercentage: number;
  shareClass: string;
  vestingStatus: string;
  vestedPercentage: number;
  stakeholderName: string | null;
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

export interface SearchHit {
  ideaId: string;
  title: string;
  snippet: string | null;
  createdAt: string | null;
  userId: string;
  isPublished: boolean;
  creatorName: string | null;
}

export interface SearchResults {
  query: string;
  assistantSummary: string | null;
  myIdeas: SearchHit[];
  publishedIdeas: SearchHit[];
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
