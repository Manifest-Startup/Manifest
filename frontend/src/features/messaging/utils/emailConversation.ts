/**
 * Which Open Media inbox conversation an email to this address lands in.
 *
 * Open Media files email into one conversation per person (`address:<email>`) or, for company
 * mail such as hello@ or team@, one per company (`company:<domain>`), and names it
 * `mail-conversation-<FNV-1a of the key, base 36>` (open-media `emailConversationId`). Which of
 * the two a given address gets depends on lists that live in Open Media, so this returns both
 * candidates and the caller picks the one that is actually in the inbox.
 */
const stableId = (value: string): string => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36);
};

const idFor = (key: string) => `mail-conversation-${stableId(key)}`;

export function emailConversationCandidates(address: string | null | undefined): string[] {
  const email = (address ?? "").trim().toLowerCase();
  const [, domain = ""] = email.split("@");
  if (!domain) return [];
  const organization = domain.split(".").slice(-2).join(".");
  return [idFor(`address:${email}`), idFor(`company:${organization}`)];
}

/** The candidate that is in the inbox, if any. */
export function findEmailConversation(
  address: string | null | undefined,
  conversationIds: Iterable<string>,
): string | null {
  const known = new Set(conversationIds);
  return emailConversationCandidates(address).find((id) => known.has(id)) ?? null;
}
