import { config } from '../config';
import { field } from './client';
import { APIError } from './errors';
import type {
  AIKeyStatus,
  BmcSection,
  CapTableEntry,
  Collaborator,
  CollaborationInvitation,
  DocumentKind,
  Idea,
  IdeaOwner,
  IdeaSummary,
  IdeaVersion,
  InboxConversation,
  InboxThread,
  Investment,
  OpenMediaLink,
  PitchReel,
  PitchReelComment,
  PortfolioItem,
  QualificationSession,
  SearchResults,
  SessionInfo,
  SharedIdea,
  SocialStats,
  User,
} from './types';

/**
 * Every GraphQL operation the app sends. Selections are kept to the fields
 * each screen renders, so payloads stay small. The contract is checked against
 * the backend schema by `scripts/check_mobile_graphql.py`.
 */

const gen = { timeoutMs: config.generationTimeoutMs };

// Fragments
const userFields = 'userId email createdAt username firstName lastName country bio state profilePictureUrl skills';
const ideaSummaryFields = 'ideaId userId title description hasDescription createdAt isPublished generatedAssetCount';
const ideaFields =
  'ideaId userId title description createdAt pitchDeck productRequirementsDocument provisionalPatent businessModelCanvas similarIdeas isPublished requiredSkills';
const reelFields = `reelId slug title subtitle thesis description tags videoUrl posterUrl videoStatus accentFrom accentTo createdAt ideaId
  creator { userId handle name role initials avatar followerCount isFollowing }
  stats { likeCount commentCount shareCount }
  viewerState { liked reshared }`;
const conversationFields =
  'conversationId kind source title initials avatarColor avatarUrl group company preview lastMessageAt unreadCount ideaId ideaTitle canReply';
const qualificationFields = `id ideaId initialIdeaText status transcript { role content } nextQuestion turnCount qualificationScore
  qualificationExplanation ideaMarketNeed ideaFeasibility ideaDefensibility ideaRevenuePotential ideaTargetCustomer ideaRisks createdAt`;
const bmcFields = 'sectionName content contentFormat needsUserReview lastGeneratedAt lastUserEditAt';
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

export const togglePublish = (id: string) =>
  field<{ ideaId: string; isPublished: boolean }>(
    'mutation Pub($id: String!) { togglePublishIdea(ideaId: $id) { ideaId isPublished } }',
    { id },
  );

const generators: Record<Exclude<DocumentKind, 'similar_ideas'>, { mutation: string; key: keyof Idea }> = {
  pitch_deck: {
    mutation:
      'mutation G($id: String!, $d: String!) { generatePitchDeck(ideaId: $id, description: $d) { pitchDeck } }',
    key: 'pitchDeck',
  },
  product_requirements_document: {
    mutation:
      'mutation G($id: String!, $d: String!) { generateProductRequirementsDocument(ideaId: $id, description: $d) { productRequirementsDocument } }',
    key: 'productRequirementsDocument',
  },
  provisional_patent: {
    mutation:
      'mutation G($id: String!, $d: String!) { generateProvisionalPatent(ideaId: $id, description: $d) { provisionalPatent } }',
    key: 'provisionalPatent',
  },
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls a durable generation job with gentle backoff. */
async function waitForJob(jobId: string): Promise<void> {
  let delay = 1500;
  const deadline = Date.now() + config.generationTimeoutMs;
  while (Date.now() < deadline) {
    await sleep(delay);
    const job = await field<{ status: string; errorMessage: string | null } | null>(
      'query J($id: String!) { generationJob(jobId: $id) { status errorMessage } }',
      { id: jobId },
    );
    if (job?.status === 'succeeded') return;
    if (job?.status === 'failed') throw APIError.fromMessage(job.errorMessage ?? 'Generation failed.');
    delay = Math.min(delay * 1.5, 6000);
  }
  throw new APIError('server', 'Still working on it. Check back in a minute.');
}

/** Generates one AI document and returns its Markdown. */
export async function generateDocument(kind: DocumentKind, ideaId: string, description: string): Promise<string> {
  if (kind === 'similar_ideas') {
    const job = await field<{ jobId: string; status: string }>(
      `mutation Q($id: String!, $types: [String!]!) {
        enqueueBackgroundTasks(ideaId: $id, documentTypes: $types) { jobId status }
      }`,
      { id: ideaId, types: ['similar_ideas'] },
    );
    await waitForJob(job.jobId);
    return (await idea(ideaId)).similarIdeas ?? '';
  }
  const { mutation, key } = generators[kind];
  const result = await field<Partial<Idea>>(mutation, { id: ideaId, d: description }, gen);
  return (result[key] as string | null) ?? '';
}

export const saveDocument = (ideaId: string, kind: DocumentKind, content: string) =>
  field<{ characters: number }>(
    `mutation Save($id: String!, $t: String!, $c: String!) {
      saveIdeaDocument(ideaId: $id, documentType: $t, content: $c) { characters }
    }`,
    { id: ideaId, t: kind, c: content },
  );

// Canvas

export const canvas = (ideaId: string) =>
  field<BmcSection[]>(`query BMC($id: String!) { bmcSections(ideaId: $id) { ${bmcFields} } }`, { id: ideaId });

export const saveCanvasSection = (ideaId: string, section: string, content: string) =>
  field<BmcSection>(
    `mutation SaveBMC($id: String!, $s: String!, $c: String!) {
      saveBmcSection(ideaId: $id, sectionName: $s, content: $c) { ${bmcFields} }
    }`,
    { id: ideaId, s: section, c: content },
  );

export const regenerateCanvasSection = (ideaId: string, section: string) =>
  field<BmcSection>(
    `mutation RegenBMC($id: String!, $s: String!) { regenerateBmcSection(ideaId: $id, sectionName: $s) { ${bmcFields} } }`,
    { id: ideaId, s: section },
    gen,
  );

export const regenerateCanvas = (ideaId: string) =>
  field<BmcSection[]>(
    `mutation RegenAll($id: String!) { regenerateAllBmcSections(ideaId: $id) { ${bmcFields} } }`,
    { id: ideaId },
    gen,
  );

// Qualification ("pressure test")

export const qualificationSessions = () =>
  field<QualificationSession[]>(`query QS { myIdeaQualificationSessions { ${qualificationFields} } }`);

export const startQualification = (text: string) =>
  field<QualificationSession>(
    `mutation SQ($t: String!) { startIdeaQualification(initialIdeaText: $t) { ${qualificationFields} } }`,
    { t: text },
    { timeoutMs: 90_000 },
  );

export const continueQualification = (sessionId: string, message: string) =>
  field<QualificationSession>(
    `mutation CQ($s: String!, $m: String!) { continueIdeaQualification(sessionId: $s, userMessage: $m) { ${qualificationFields} } }`,
    { s: sessionId, m: message },
    { timeoutMs: 90_000 },
  );

// Team, versions, investing

export const collaborators = (ideaId: string) =>
  field<Collaborator[]>(
    'query C($id: String!) { ideaCollaborators(ideaId: $id) { collaboratorId userId role status userEmail userName userAvatar } }',
    { id: ideaId },
  );

export const invite = (ideaId: string, email: string, role: string) =>
  field<{ success: boolean; message: string | null }>(
    'mutation SendInvite($i: InviteCollaboratorInput!) { inviteCollaborator(input: $i) { success message } }',
    { i: { ideaId, email, role } },
  );

export const removeCollaborator = (ideaId: string, userId: string) =>
  field<boolean>('mutation RC($id: String!, $u: String!) { removeCollaborator(ideaId: $id, targetUserId: $u) }', {
    id: ideaId,
    u: userId,
  });

export const sharedIdeas = () =>
  field<SharedIdea[]>('query Shared { mySharedIdeas { ideaId title description userRole createdAt } }');

export const invitations = () =>
  field<CollaborationInvitation[]>(
    'query Invites { myCollaborationInvitations { collaboratorId ideaId role ideaTitle ideaDescription inviterName } }',
  );

export const respondToInvitation = (ideaId: string, accept: boolean) =>
  field<boolean>('mutation Resp($id: String!, $a: Boolean!) { respondToInvitation(ideaId: $id, accept: $a) }', {
    id: ideaId,
    a: accept,
  });

export const versions = (ideaId: string) =>
  field<IdeaVersion[]>(
    `query V($id: String!) {
      ideaVersions(ideaId: $id) { versionId versionNumber title description createdAt changeSummary creatorName versionKind }
    }`,
    { id: ideaId },
  );

export const createVersion = (ideaId: string, summary: string | null) =>
  field<{ versionId: string }>(
    'mutation CV($id: String!, $s: String) { createIdeaVersion(ideaId: $id, changeSummary: $s) { versionId } }',
    { id: ideaId, s: summary },
  );

export const restoreVersion = (ideaId: string, versionId: string) =>
  field<boolean>('mutation RV($id: String!, $v: String!) { restoreIdeaVersion(ideaId: $id, versionId: $v) }', {
    id: ideaId,
    v: versionId,
  });

export const portfolio = () =>
  field<PortfolioItem[]>(
    `query Portfolio {
      myPortfolio { investmentId ideaId ideaTitle ideaDescription cashAmount sweatEquityValue equityPercentage status createdAt }
    }`,
  );

export const investments = (ideaId: string) =>
  field<Investment[]>(
    `query Inv($id: String!) {
      ideaInvestments(ideaId: $id) {
        investmentId investorId cashAmount sweatEquityHours sweatEquityValue equityPercentage investmentType role status notes createdAt investorName investorAvatar
      }
    }`,
    { id: ideaId },
  );

export const capTable = (ideaId: string) =>
  field<CapTableEntry[]>(
    `query Cap($id: String!) {
      ideaCapTable(ideaId: $id) { entryId stakeholderType equityPercentage shareClass vestingStatus vestedPercentage stakeholderName }
    }`,
    { id: ideaId },
  );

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

// Search

export const search = (query: string) =>
  field<SearchResults>(
    `query Search($q: String!) {
      universalSearch(query: $q, limit: 8) {
        query assistantSummary
        myIdeas { ideaId title snippet createdAt userId isPublished creatorName }
        publishedIdeas { ideaId title snippet createdAt userId isPublished creatorName }
      }
    }`,
    { q: query },
  );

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
