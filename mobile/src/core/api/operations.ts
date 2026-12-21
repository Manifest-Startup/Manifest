import { field } from './client';
import type {
  MessagePerson,
  AIKeyStatus,
  CostDashboard,
  GuideSession,
  Idea,
  IdeaOwner,
  IdeaSummary,
  InboxConversation,
  InboxThread,
  Memory,
  OpenMediaLink,
  PitchReel,
  PitchReelComment,
  SessionInfo,
  SharedIdea,
  SocialStats,
  User,
  VoteResult,
} from './types';

/**
 * Every GraphQL operation the app sends. Selections are kept to the fields
 * each screen renders, so payloads stay small. The contract is checked against
 * the backend schema by `scripts/check_mobile_graphql.py`.
 */

// Fragments
const userFields = 'userId email createdAt username firstName lastName country bio state profilePictureUrl skills';
const ideaSummaryFields = 'ideaId userId title description createdAt updatedAt';
const ideaFields = 'ideaId userId title description createdAt updatedAt isPublished';
const reelFields = `reelId slug title subtitle thesis description tags videoUrl posterUrl videoStatus accentFrom accentTo createdAt ideaId source sourceUrl reason canReact
  creator { userId handle name role initials avatar followerCount isFollowing verified }
  stats { likeCount commentCount shareCount }
  viewerState { liked reshared }`;
const conversationFields =
  'conversationId kind source title initials avatarColor avatarUrl group company preview lastMessageAt unreadCount ideaId ideaTitle canReply verified';
const commentFields = 'commentId authorId authorName authorHandle authorAvatar body createdAt isMine';

// Account

export const me = () => field<User>(`query Me { me { ${userFields} } }`);

export interface AccountInput {
  firstName?: string;
  lastName?: string;
  username?: string;
  bio?: string;
  country?: string;
  state?: string;
  skills?: string[];
}

export const updateAccount = (input: AccountInput) =>
  field<User>(`mutation UpdateAccount($input: AccountUpdateInput!) { updateAccount(input: $input) { ${userFields} } }`, {
    input,
  });

export const startGuestSession = () =>
  field<{ userId: string; token: string }>('mutation Guest { startGuestSession { userId token } }');

export const logout = () => field<boolean>('mutation Logout { logoutUser }');

export const aiKeyStatus = () => field<AIKeyStatus>('query AiKey { aiKeyStatus { configured source last4 } }');

export const saveAIKey = (key: string) =>
  field<AIKeyStatus>('mutation SaveKey($k: String!) { saveOpenaiApiKey(apiKey: $k) { configured source last4 } }', {
    k: key,
  });

export const removeAIKey = () =>
  field<AIKeyStatus>('mutation RemoveKey { removeOpenaiApiKey { configured source last4 } }');

export const sessions = () =>
  field<SessionInfo[]>('query Sessions { mySessions { sessionId current createdAt lastSeenAt requestIp userAgent kind } }');

export const revokeSession = (id: string) =>
  field<boolean>('mutation Revoke($id: String!) { revokeAccountSession(sessionId: $id) }', { id });

export const revokeOtherSessions = () => field<number>('mutation RevokeOthers { revokeOtherAccountSessions }');

export const openMediaLink = () =>
  field<OpenMediaLink>(
    'query OML { openMediaLink { enabled linked needsReconnect handle displayName avatarUrl connectUrl } }',
  );

export const requestAccountDeletion = (email: string) =>
  field<boolean>('mutation Delete($e: String!) { requestAccountDeletion(confirmEmail: $e) }', { e: email });

export const submitFeedback = (input: { firstName: string; lastName: string; email: string; message: string }) =>
  field<boolean>('mutation Contact($i: ContactFormInput!) { submitContactForm(input: $i) }', { i: input });

export const socialStats = (userId: string) =>
  field<SocialStats>(
    'query Stats($u: String!) { userSocialStats(userId: $u) { followerCount followingCount isFollowing } }',
    { u: userId },
  );

// Ideas

export const ideas = () => field<IdeaSummary[]>(`query Ideas { ideas(first: 200) { ${ideaSummaryFields} } }`);

export const idea = (id: string) =>
  field<Idea>(`query Idea($id: String!) { idea(ideaId: $id) { ${ideaFields} } }`, { id });

export const createIdea = (title: string, description: string | null) =>
  field<Idea>(`mutation Create($t: String!, $d: String) { createIdea(title: $t, description: $d) { ${ideaFields} } }`, {
    t: title,
    d: description,
  });

export const updateIdea = (id: string, patch: { title?: string; description?: string; skills?: string[] }) =>
  field<Idea>(
    `mutation Update($id: String!, $t: String, $d: String, $s: [String!]) {
      updateIdea(ideaId: $id, title: $t, description: $d, requiredSkills: $s) { ${ideaFields} }
    }`,
    { id, t: patch.title ?? null, d: patch.description ?? null, s: patch.skills ?? null },
  );

export const deleteIdea = (id: string) =>
  field<boolean>('mutation Del($id: String!) { deleteIdea(ideaId: $id) }', { id });

export const sharedIdeas = () =>
  field<SharedIdea[]>('query Shared { mySharedIdeas { ideaId title description userRole createdAt } }');

// Pitch shorts

export const reels = (limit = 30) =>
  field<PitchReel[]>(`query Reels($l: Int!) { pitchReelsFeed(limit: $l) { ${reelFields} } }`, { l: limit });

export const setLike = (reelId: string, liked: boolean) =>
  field<{ liked: boolean; likeCount: number }>(
    'mutation Like($r: String!, $l: Boolean!) { togglePitchReelLike(reelId: $r, liked: $l) { liked likeCount } }',
    { r: reelId, l: liked },
  );

export const setReshare = (reelId: string, reshared: boolean) =>
  field<{ reshared: boolean; shareCount: number }>(
    'mutation Share($r: String!, $s: Boolean!) { resharePitchReel(reelId: $r, reshared: $s) { reshared shareCount } }',
    { r: reelId, s: reshared },
  );

export const comments = (reelId: string) =>
  field<PitchReelComment[]>(`query Comments($r: String!) { pitchReelComments(reelId: $r) { ${commentFields} } }`, {
    r: reelId,
  });

export const addComment = async (reelId: string, body: string) =>
  (
    await field<{ comment: PitchReelComment }>(
      `mutation AddComment($r: String!, $b: String!) { createPitchReelComment(reelId: $r, body: $b) { comment { ${commentFields} } } }`,
      { r: reelId, b: body },
    )
  ).comment;

export const toggleFollow = (userId: string) =>
  field<{ following: boolean; followedId: string }>(
    'mutation Follow($u: String!) { toggleFollow(followedId: $u) { following followedId } }',
    { u: userId },
  );

// Inbox

export const inbox = () =>
  field<InboxConversation[]>(`query Inbox { myInbox(limit: 100) { ${conversationFields} } }`);

export const thread = (id: string) =>
  field<InboxThread>(
    `query Thread($id: String!) {
      inboxConversation(conversationId: $id) {
        conversation { ${conversationFields} }
        items { kind key at messageId isMine senderName sentAt subject body { text url } attachmentCount quotedHistoryHidden groupStart groupEnd }
      }
    }`,
    { id },
  );

export const reply = (conversationId: string, text: string, clientId: string) =>
  field<boolean>(
    'mutation Reply($c: String!, $t: String!, $k: String) { replyInInbox(conversationId: $c, content: $t, clientId: $k) }',
    { c: conversationId, t: text, k: clientId },
  );

export const markRead = (conversationId: string) =>
  field<boolean>('mutation Read($c: String!) { markInboxRead(conversationId: $c) }', { c: conversationId });

export const unreadCount = async () =>
  (await field<{ count: number }>('query Unread { unreadMessageCount { count } }')).count;

export const ideaOwner = (ideaId: string) =>
  field<IdeaOwner | null>(
    `query Owner($id: String!) {
      ideaOwner(ideaId: $id) { userId username firstName lastName bio profilePictureUrl canMessage openMediaHandle }
    }`,
    { id: ideaId },
  );

export const startConversation = (userId: string, ideaId: string | null) =>
  field<{ conversationId: string }>(
    'mutation Start($u: String!, $i: String) { startConversation(otherUserId: $u, ideaId: $i) { conversationId } }',
    { u: userId, i: ideaId },
  );

export const findPeopleToMessage = (query: string) =>
  field<MessagePerson[]>('query People($q: String!) { findPeopleToMessage(query: $q) { id handle displayName avatarUrl verified } }', { q: query });

export const messagePerson = (handle: string) =>
  field<{ conversationId: string }>('mutation MessagePerson($h: String!) { messagePerson(handle: $h) { conversationId } }', { h: handle });

// Report and block (App Store Guideline 1.2). Blocked authors are hidden by the server.
export type ReportKind = 'reel' | 'comment' | 'conversation' | 'idea' | 'user';

export const reportContent = (input: { kind: ReportKind; targetId: string; authorId?: string | null; reason: string }) =>
  field<boolean>(
    'mutation Report($k: String!, $t: String!, $a: String, $r: String!) { reportContent(kind: $k, targetId: $t, authorId: $a, reason: $r) }',
    { k: input.kind, t: input.targetId, a: input.authorId ?? null, r: input.reason },
  );

export const blockAuthor = (authorId: string, label: string) =>
  field<boolean>('mutation Block($a: String!, $l: String!) { blockAuthor(authorId: $a, label: $l) }', { a: authorId, l: label });

export const blockedAuthorIds = () => field<string[]>('query Blocked { blockedAuthorIds }');

// Idea guide. The guide's replies come from Manifest's AI, so turns get a longer timeout.
const guideFields = `id ideaId status transcript { role content } turnCount qualificationScore qualificationExplanation
  ideaMarketNeed ideaFeasibility ideaDefensibility ideaRevenuePotential ideaTargetCustomer ideaRisks ideaCompetition
  userGoals userBudget userTimeline createdAt updatedAt`;
const guideTimeout = { timeoutMs: 120_000 };

export const guideSessions = () =>
  field<GuideSession[]>(`query QS { myIdeaQualificationSessions { ${guideFields} } }`);

export const startGuide = (ideaId: string) =>
  field<GuideSession>(
    `mutation SQ($id: String) { startIdeaQualification(ideaId: $id) { ${guideFields} } }`,
    { id: ideaId },
    guideTimeout,
  );

export const continueGuide = (sessionId: string, message: string) =>
  field<GuideSession>(
    `mutation CQ($s: String!, $m: String!) { continueIdeaQualification(sessionId: $s, userMessage: $m) { ${guideFields} } }`,
    { s: sessionId, m: message },
    guideTimeout,
  );

export const upvote = (ideaId: string) =>
  field<VoteResult>('mutation Vote($id: String!) { toggleUpvote(ideaId: $id) { voted ideaId voteCount } }', { id: ideaId });

// Memory, shared by every agent the person uses.
const memoryFields = 'id text kind ideaId ideaTitle source createdAt updatedAt';

export const memories = () => field<Memory[]>(`query Memories { memories { ${memoryFields} } }`);

export const updateMemory = (id: string, text: string) =>
  field<Memory>(`mutation UM($id: String!, $t: String!) { updateMemory(memoryId: $id, text: $t) { ${memoryFields} } }`, {
    id,
    t: text,
  });

export const forgetMemory = (id: string) =>
  field<Memory>(`mutation FM($id: String!) { forgetMemory(memoryId: $id) { ${memoryFields} } }`, { id });

// Spend and limits for Manifest's AI.
export const costDashboard = () =>
  field<CostDashboard>(`query Spend { myCostDashboard { remainingUsd pctOfCap warnLevel
    limits { monthlyVariableCapUsd paused currency }
    spend { totalBillableUsd eventCount byAgentKind { label billableUsd } } } }`);

export const setCostCap = (patch: { monthlyUsd?: number; paused?: boolean }) =>
  field<{ paused: boolean }>(
    'mutation SetCap($cap: Float, $p: Boolean) { setVariableCostCap(monthlyCapUsd: $cap, paused: $p) { paused } }',
    { cap: patch.monthlyUsd ?? null, p: patch.paused ?? null },
  );
