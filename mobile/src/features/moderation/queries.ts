import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { ActionSheetIOS, Alert, Platform } from 'react-native';

import { messageFor } from '@/core/api/errors';
import * as API from '@/core/api/operations';
import { keys } from '@/core/query/keys';
import { haptics } from '@/design/haptics';

/** Ids the person has blocked: authors, Open Media accounts or conversations. */
export const useBlockedIds = () =>
  useQuery({ queryKey: keys.blocked, queryFn: API.blockedAuthorIds, staleTime: 60_000, select: (ids) => new Set(ids) });

export interface ReportTarget {
  kind: API.ReportKind;
  targetId: string;
  /** Who to block: a user id, Open Media author id or conversation id. Omit to offer only Report. */
  authorId?: string | null;
  /** Shown in "Block …". */
  authorName?: string | null;
  /** Called after a block succeeds, e.g. to leave a screen that is now hidden. */
  onBlocked?: () => void;
}

const REASONS = ['Spam', 'Harassment or hate', 'Sexual or violent content', 'Something else'];

function choose(title: string | undefined, options: string[], destructive: number[], onPick: (index: number) => void) {
  const all = [...options, 'Cancel'];
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(
      { title, options: all, cancelButtonIndex: options.length, destructiveButtonIndex: destructive },
      (i) => i < options.length && onPick(i),
    );
    return;
  }
  Alert.alert(title, undefined, [
    ...options.map((text, i) => ({ text, style: destructive.includes(i) ? ('destructive' as const) : ('default' as const), onPress: () => onPick(i) })),
    { text: 'Cancel', style: 'cancel' as const },
  ]);
}

/**
 * Report and block (App Store Guideline 1.2). `open(target)` shows Report and Block;
 * `report` and `block` go straight to one of them; blocking hides the author's shorts, comments and messages.
 */
export function useReportAndBlock() {
  const client = useQueryClient();
  const report = useMutation({ mutationFn: API.reportContent });
  const block = useMutation({
    mutationFn: ({ id, label }: { id: string; label: string }) => API.blockAuthor(id, label),
    onSuccess: () => {
      for (const key of [keys.blocked, keys.reels, keys.inbox, ['comments'], ['search']]) void client.invalidateQueries({ queryKey: key });
    },
  });
  const { mutate: sendReport } = report;
  const { mutate: sendBlock } = block;

  const confirmBlock = useCallback(
    (target: ReportTarget) => {
      if (!target.authorId) return;
      const name = target.authorName || (target.kind === 'conversation' ? 'this conversation' : 'this person');
      Alert.alert(`Block ${name}?`, "You won't see their shorts, comments or messages any more.", [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Block',
          style: 'destructive',
          onPress: () =>
            sendBlock(
              { id: target.authorId as string, label: name },
              {
                onSuccess: () => {
                  haptics.success();
                  target.onBlocked?.();
                  Alert.alert('Blocked', `You won't see ${name} again.`);
                },
                onError: (e) => Alert.alert('Could not block', messageFor(e)),
              },
            ),
        },
      ]);
    },
    [sendBlock],
  );

  const askReason = useCallback(
    (target: ReportTarget) =>
      choose('Why are you reporting this?', REASONS, [], (i) =>
        sendReport(
          { kind: target.kind, targetId: target.targetId, authorId: target.authorId, reason: REASONS[i] },
          {
            onSuccess: () => {
              haptics.success();
              Alert.alert('Thanks for telling us', 'We review every report within 24 hours and remove content that breaks our terms.', [
                ...(target.authorId ? [{ text: 'Block', style: 'destructive' as const, onPress: () => confirmBlock(target) }] : []),
                { text: 'Done', style: 'cancel' as const },
              ]);
            },
            onError: (e) => Alert.alert('Could not send the report', messageFor(e)),
          },
        ),
      ),
    [sendReport, confirmBlock],
  );

  const open = useCallback(
    (target: ReportTarget) => {
      const options = ['Report'];
      if (target.authorId) options.push(target.kind === 'conversation' ? 'Block conversation' : `Block ${target.authorName || 'author'}`);
      choose(undefined, options, options.map((_, i) => i), (i) => (i === 0 ? askReason(target) : confirmBlock(target)));
    },
    [askReason, confirmBlock],
  );
  return { open, report: askReason, block: confirmBlock };
}
