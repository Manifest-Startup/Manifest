/**
 * The sentence a person sees when something goes wrong. A server message written for people
 * ("You can only edit your own ideas") passes through; anything technical (status codes,
 * stack traces, "Failed to fetch") becomes the caller's fallback, which says what happened
 * and what to do next.
 */
const TECHNICAL =
  /(response not successful|status code|network ?error|failed to fetch|load failed|networkerror|unexpected token|syntaxerror|typeerror|referenceerror|cannot read|is not a function|undefined|\bnull\b|internal server error|traceback|exception|econn|timeout of|graphql|apollo|\bjson\b|<html|\b[45]\d\d\b)/i;

function rawMessage(error: unknown): string | undefined {
  if (!error) return undefined;
  if (typeof error === "string") return error;
  const e = error as {
    errors?: ReadonlyArray<{ message?: string }>;
    graphQLErrors?: ReadonlyArray<{ message?: string }>;
    data?: { detail?: unknown };
    message?: unknown;
  };
  const fromList = e.errors?.[0]?.message ?? e.graphQLErrors?.[0]?.message;
  if (fromList) return fromList;
  if (typeof e.data?.detail === "string") return e.data.detail;
  return typeof e.message === "string" ? e.message : undefined;
}

/** End with a full stop and start with a capital, like every other message. */
export function asSentence(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  if (!trimmed) return trimmed;
  const capital = trimmed[0].toUpperCase() + trimmed.slice(1);
  return /[.!?…]$/.test(capital) ? capital : `${capital}.`;
}

export function userFacingError(error: unknown, fallback: string): string {
  let message = rawMessage(error)?.trim();
  if (!message) return fallback;
  // "Failed to delete idea: related records prevent it" -> keep the reason; a bare "Failed to …" is ours, not theirs.
  const failed = /^(failed|unable|could not|couldn't) to [^:]+(?::\s*(.+))?$/i.exec(message);
  if (failed) {
    if (!failed[2]) return fallback;
    message = failed[2];
  }
  if (message.length > 200 || TECHNICAL.test(message)) return fallback;
  return asSentence(message);
}
