/** One place for query keys, so invalidation can't drift from reads. */
export const keys = {
  me: ['me'] as const,
  ideas: ['ideas'] as const,
  idea: (id: string) => ['idea', id] as const,
  owner: (id: string) => ['owner', id] as const,
  shared: ['sharedIdeas'] as const,
  reels: ['reels'] as const,
  comments: (reelId: string) => ['comments', reelId] as const,
  inbox: ['inbox'] as const,
  thread: (id: string) => ['thread', id] as const,
  unread: ['unread'] as const,
  people: (query: string) => ['people', query] as const,
  aiKey: ['aiKey'] as const,
  sessions: ['sessions'] as const,
  openMedia: ['openMedia'] as const,
  social: (userId: string) => ['social', userId] as const,
  blocked: ['blocked'] as const,
};
