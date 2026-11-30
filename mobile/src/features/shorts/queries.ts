import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import * as API from '@/core/api/operations';
import type { PitchReel, PitchReelComment } from '@/core/api/types';
import { keys } from '@/core/query/keys';

export const useReels = () => useQuery({ queryKey: keys.reels, queryFn: () => API.reels(30) });

export const useComments = (reelId: string) =>
  useQuery({ queryKey: keys.comments(reelId), queryFn: () => API.comments(reelId) });

function patchReel(list: PitchReel[] | undefined, reelId: string, patch: (reel: PitchReel) => PitchReel) {
  return list?.map((reel) => (reel.reelId === reelId ? patch(reel) : reel));
}

/** Likes flip instantly and roll back if the server says no. */
export function useLike() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ reelId, liked }: { reelId: string; liked: boolean }) => API.setLike(reelId, liked),
    onMutate: ({ reelId, liked }) => {
      const previous = client.getQueryData<PitchReel[]>(keys.reels);
      client.setQueryData<PitchReel[]>(keys.reels, (list) =>
        patchReel(list, reelId, (r) => ({
          ...r,
          viewerState: { ...r.viewerState, liked },
          stats: { ...r.stats, likeCount: Math.max(0, r.stats.likeCount + (liked ? 1 : -1)) },
        })),
      );
      return { previous };
    },
    onError: (_e, _v, context) => client.setQueryData(keys.reels, context?.previous),
    onSuccess: ({ liked, likeCount }, { reelId }) =>
      client.setQueryData<PitchReel[]>(keys.reels, (list) =>
        patchReel(list, reelId, (r) => ({ ...r, viewerState: { ...r.viewerState, liked }, stats: { ...r.stats, likeCount } })),
      ),
  });
}

export function useReshare() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ reelId, reshared }: { reelId: string; reshared: boolean }) => API.setReshare(reelId, reshared),
    onSuccess: ({ reshared, shareCount }, { reelId }) =>
      client.setQueryData<PitchReel[]>(keys.reels, (list) =>
        patchReel(list, reelId, (r) => ({ ...r, viewerState: { ...r.viewerState, reshared }, stats: { ...r.stats, shareCount } })),
      ),
  });
}

export function useFollow() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => API.toggleFollow(userId),
    onSuccess: ({ following, followedId }) =>
      client.setQueryData<PitchReel[]>(keys.reels, (list) =>
        list?.map((r) =>
          r.creator.userId === followedId
            ? {
                ...r,
                creator: {
                  ...r.creator,
                  isFollowing: following,
                  followerCount: Math.max(0, r.creator.followerCount + (following === r.creator.isFollowing ? 0 : following ? 1 : -1)),
                },
              }
            : r,
        ),
      ),
  });
}

export function useAddComment(reelId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => API.addComment(reelId, body),
    onSuccess: (comment) => {
      client.setQueryData<PitchReelComment[]>(keys.comments(reelId), (list) => [...(list ?? []), comment]);
      client.setQueryData<PitchReel[]>(keys.reels, (list) =>
        patchReel(list, reelId, (r) => ({ ...r, stats: { ...r.stats, commentCount: r.stats.commentCount + 1 } })),
      );
    },
  });
}
