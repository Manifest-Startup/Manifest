import { Alert } from 'react-native';

/** Every failure the app shows a person, already phrased for them. */
export type APIErrorKind = 'unauthorized' | 'offline' | 'cancelled' | 'needsAIKey' | 'timeout' | 'rateLimited' | 'server';

export class APIError extends Error {
  readonly kind: APIErrorKind;

  constructor(kind: APIErrorKind, message?: string) {
    super(message ?? APIError.defaultMessage(kind));
    this.kind = kind;
    this.name = 'APIError';
  }

  static defaultMessage(kind: APIErrorKind): string {
    switch (kind) {
      case 'unauthorized':
        return 'Your session ended. Sign in again.';
      case 'offline':
        return "You're offline. Check your connection and try again.";
      case 'cancelled':
        return '';
      case 'needsAIKey':
        return 'Add your OpenAI key in Account → AI to generate documents.';
      case 'timeout':
        return 'That took too long. Try again in a moment.';
      case 'rateLimited':
        return "You're going a little fast. Wait a few seconds and try again.";
      case 'server':
        return 'Manifest is having trouble right now.';
    }
  }

  /** Turns a GraphQL error message into something a person can act on. */
  static fromMessage(message: string): APIError {
    const lower = message.toLowerCase();
    if (
      lower.includes('authentication required') ||
      lower.includes('not authenticated') ||
      lower.includes('session expired')
    ) {
      return new APIError('unauthorized');
    }
    if (lower.includes('openai') && (lower.includes('key') || lower.includes('api_key'))) {
      return new APIError('needsAIKey');
    }
    return new APIError('server', message);
  }
}

export function isAPIError(error: unknown, kind?: APIErrorKind): error is APIError {
  return error instanceof APIError && (kind === undefined || error.kind === kind);
}

/** A message for any thrown value; empty for cancellations. */
export function messageFor(error: unknown): string {
  if (error instanceof APIError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong.';
}

/** For `mutate(…, { onError })`: tell the person an action failed instead of failing silently. */
export const alertOnError = (title: string) => (error: unknown) => Alert.alert(title, messageFor(error));
