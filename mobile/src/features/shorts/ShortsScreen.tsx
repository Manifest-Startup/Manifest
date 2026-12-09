import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused, useRouter } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import * as WebBrowser from 'expo-web-browser';
import { memo, useCallback, useEffect, useState } from 'react';
import { AppState, FlatList, Pressable, RefreshControl, Share, View, useWindowDimensions, type ListViewToken } from 'react-native';
import { GestureDetector, useExclusiveGestures, useTapGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { alertOnError, messageFor } from '@/core/api/errors';
import type { PitchReel } from '@/core/api/types';
import { useSession } from '@/core/auth/session';
import { Avatar, EmptyState, ErrorBanner, Icon, IdeaArt } from '@/design/components';
import { compactNumber } from '@/design/format';
import { haptics } from '@/design/haptics';
import { VerifiedTick } from '@/design/VerifiedTick';
import { gradientFor, hexOr, radius, space, useColors } from '@/design/tokens';
import { T } from '@/design/typography';

import { useReportAndBlock } from '../moderation/queries';
import { useFollow, useLike, useReels, useReshare } from './queries';

function RailButton({ symbol, label, count, onPress, active, activeColor = '#FF375F' }: { symbol: Parameters<typeof Icon>[0]['name']; label: string; count?: number; onPress: () => void; active?: boolean; activeColor?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={count != null ? `${label}, ${count}` : label} accessibilityState={{ selected: !!active }} hitSlop={6} style={{ alignItems: 'center', gap: 3 }}>
      <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.28)', alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={symbol} size={23} color={active ? activeColor : '#FFFFFF'} />
      </View>
      {count != null ? (
        <T variant="caption" tone="inverse" weight="600" style={{ textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 4 }}>
          {compactNumber(count)}
        </T>
      ) : null}
    </Pressable>
  );
}

function setMuted(player: ReturnType<typeof useVideoPlayer>, muted: boolean) {
  player.muted = muted;
}

function ReelVideo({ uri, active, muted }: { uri: string; active: boolean; muted: boolean }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = muted;
  });
  useEffect(() => setMuted(player, muted), [player, muted]);
  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [player, active]);
  return <VideoView player={player} style={{ position: 'absolute', inset: 0 }} contentFit="cover" nativeControls={false} allowsPictureInPicture={false} />;
}

const Reel = memo(function Reel({ reel, height, active, nearby, muted, onToggleMute }: { reel: PitchReel; height: number; active: boolean; nearby: boolean; muted: boolean; onToggleMute: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const like = useLike();
  const reshare = useReshare();
  const follow = useFollow();
  const { open: reportOrBlock } = useReportAndBlock();
  const heart = useSharedValue(0);
  const heartStyle = useAnimatedStyle(() => ({ opacity: heart.value, transform: [{ scale: 0.6 + heart.value * 0.6 }] }));
  const [from, to] = gradientFor(reel.reelId);
  const playable = !!reel.videoUrl && reel.videoStatus !== 'failed' && reel.videoStatus !== 'processing';
  const isMine = reel.creator.userId === user?.userId;
  const fromManifest = reel.source === 'manifest';
  // Outside shorts are shared where they were posted; founders' pitches open on Manifest.
  const shareUrl = reel.sourceUrl ?? `https://manifeststartup.com/pitch-reels?clip=${encodeURIComponent(reel.reelId)}`;

  const toggleLike = useCallback(
    (value: boolean) => {
      haptics.light();
      like.mutate({ reelId: reel.reelId, liked: value }, { onError: alertOnError('Could not like this short') });
    },
    [like, reel.reelId],
  );

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    runOnJS: true,
    onDeactivate: (e) => {
      if (e.canceled || !reel.canReact) return;
      heart.set(withSequence(withSpring(1, { damping: 10 }), withTiming(0, { duration: 600 })));
      if (!reel.viewerState.liked) toggleLike(true);
      else haptics.light();
    },
  });
  const singleTap = useTapGesture({ runOnJS: true, onDeactivate: (e) => !e.canceled && onToggleMute() });
  const taps = useExclusiveGestures(doubleTap, singleTap);

  return (
    <GestureDetector gesture={taps}>
      <View style={{ height, backgroundColor: '#000' }} accessibilityLabel={`${reel.title} by ${reel.creator.name}`}>
        <LinearGradient colors={[hexOr(reel.accentFrom, from), hexOr(reel.accentTo, to)]} style={{ position: 'absolute', inset: 0 }} />
        {reel.posterUrl ? <Image source={{ uri: reel.posterUrl }} style={{ position: 'absolute', inset: 0 }} contentFit="cover" transition={200} /> : null}
        {!reel.posterUrl && !playable ? (
          <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
            <IdeaArt seed={reel.reelId} size={180} rounded={48} from={reel.accentFrom} to={reel.accentTo} />
          </View>
        ) : null}
        {playable && nearby ? <ReelVideo uri={reel.videoUrl as string} active={active} muted={muted} /> : null}

        <Animated.View pointerEvents="none" style={[{ position: 'absolute', alignSelf: 'center', top: height / 2 - 60 }, heartStyle]}>
          <Icon name="heart.fill" size={120} color="#FFFFFF" />
        </Animated.View>

        <LinearGradient colors={['transparent', 'rgba(0,0,0,0.75)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: height * 0.5 }} pointerEvents="none" />
        <LinearGradient colors={['rgba(0,0,0,0.35)', 'transparent']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 140 }} pointerEvents="none" />

        {muted && playable && active ? (
          <View style={{ position: 'absolute', top: insets.top + 56, right: space.l, backgroundColor: 'rgba(0,0,0,0.35)', borderRadius: 16, padding: 8 }} pointerEvents="none">
            <Icon name="speaker.slash.fill" size={14} color="#FFFFFF" />
          </View>
        ) : null}

        <View style={{ position: 'absolute', right: space.m, bottom: insets.bottom + 110, gap: space.l, alignItems: 'center' }}>
          {reel.canReact ? (
            <>
              <RailButton symbol={reel.viewerState.liked ? 'heart.fill' : 'heart'} label="Like" count={reel.stats.likeCount} active={reel.viewerState.liked} onPress={() => toggleLike(!reel.viewerState.liked)} />
              <RailButton symbol="bubble.right.fill" label="Comments" count={reel.stats.commentCount} onPress={() => router.push({ pathname: '/comments/[reelId]', params: { reelId: reel.reelId } })} />
              <RailButton
                symbol="arrow.2.squarepath"
                label="Reshare"
                count={reel.stats.shareCount}
                active={reel.viewerState.reshared}
                activeColor="#30D158"
                onPress={() => {
                  haptics.light();
                  reshare.mutate({ reelId: reel.reelId, reshared: !reel.viewerState.reshared }, { onError: alertOnError('Could not reshare') });
                }}
              />
            </>
          ) : null}
          <RailButton symbol="square.and.arrow.up" label="Share" onPress={() => void Share.share({ message: `${reel.title} ${shareUrl}` })} />
          {isMine ? null : (
            <RailButton
              symbol="ellipsis"
              label="Report or block"
              onPress={() => reportOrBlock({ kind: 'reel', targetId: reel.reelId, authorId: reel.creator.userId, authorName: reel.creator.name })}
            />
          )}
        </View>

        <View style={{ position: 'absolute', left: space.gutter, right: 90, bottom: insets.bottom + 100, gap: space.s }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
            <Avatar uri={reel.creator.avatar} name={reel.creator.name} size={36} />
            <View style={{ flexShrink: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <T variant="subhead" tone="inverse" weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {reel.creator.name}
                </T>
                {reel.creator.verified ? <VerifiedTick size={14} /> : null}
              </View>
              {reel.creator.role || reel.reason ? (
                <T variant="caption" tone="inverse" style={{ opacity: 0.75 }} numberOfLines={1}>
                  {[reel.creator.role, reel.reason].filter(Boolean).join(' · ')}
                </T>
              ) : null}
            </View>
            {!isMine && fromManifest ? (
              <Pressable
                onPress={() => {
                  haptics.light();
                  follow.mutate(reel.creator.userId, { onError: alertOnError('Could not follow') });
                }}
                accessibilityRole="button"
                style={{ marginLeft: 4, paddingHorizontal: 12, paddingVertical: 5, borderRadius: radius.pill, borderWidth: 1, borderColor: 'rgba(255,255,255,0.7)', backgroundColor: reel.creator.isFollowing ? 'transparent' : 'rgba(255,255,255,0.15)' }}>
                <T variant="caption" tone="inverse" weight="700">
                  {reel.creator.isFollowing ? 'Following' : 'Follow'}
                </T>
              </Pressable>
            ) : null}
          </View>
          <T variant="title3" tone="inverse" numberOfLines={2}>
            {reel.title}
          </T>
          {reel.thesis || reel.subtitle ? (
            <T variant="subhead" tone="inverse" style={{ opacity: 0.85 }} numberOfLines={3}>
              {reel.thesis ?? reel.subtitle}
            </T>
          ) : null}
          {reel.ideaId ? (
            <Pressable
              onPress={() => router.push({ pathname: '/idea/[id]', params: { id: reel.ideaId as string } })}
              accessibilityRole="button"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.18)', paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, marginTop: 2 }}>
              <Icon name="lightbulb.fill" size={12} color="#FFFFFF" />
              <T variant="footnote" tone="inverse" weight="600">
                See the idea
              </T>
            </Pressable>
          ) : !fromManifest && reel.sourceUrl ? (
            <Pressable
              onPress={() => void WebBrowser.openBrowserAsync(reel.sourceUrl as string)}
              accessibilityRole="link"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.18)', paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, marginTop: 2 }}>
              <Icon name="arrow.up.right" size={12} color="#FFFFFF" />
              <T variant="footnote" tone="inverse" weight="600">
                View on {reel.creator.role}
              </T>
            </Pressable>
          ) : null}
        </View>
      </View>
    </GestureDetector>
  );
});

export function ShortsScreen() {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reels = useReels();
  const colors = useColors();
  const focused = useIsFocused();
  const [index, setIndex] = useState(0);
  const [muted, setMuted] = useState(false);
  const [appActive, setAppActive] = useState(true);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setAppActive(state === 'active'));
    return () => sub.remove();
  }, []);

  // FlatList needs a stable callback; setIndex is stable.
  const onViewable = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    const first = viewableItems[0];
    if (first?.index != null) setIndex(first.index);
  }, []);

  const data = reels.data ?? [];

  if (!reels.isPending && data.length === 0) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', padding: space.gutter, paddingTop: insets.top, backgroundColor: colors.background }}>
        {reels.error ? <ErrorBanner message={messageFor(reels.error)} onRetry={() => void reels.refetch()} /> : null}
        <EmptyState symbol="play.rectangle.fill" title="No shorts yet" message="Startup and investing shorts will appear here." />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <FlatList
        data={data}
        keyExtractor={(r) => r.reelId}
        pagingEnabled
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never"
        getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
        windowSize={3}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        removeClippedSubviews
        refreshControl={<RefreshControl refreshing={reels.isRefetching} onRefresh={() => void reels.refetch()} tintColor="#FFFFFF" />}
        renderItem={({ item, index: i }) => (
          <Reel
            reel={item}
            height={height}
            active={focused && appActive && i === index}
            // At most three players alive: the current reel and its neighbours.
            nearby={Math.abs(i - index) <= 1}
            muted={muted}
            onToggleMute={() => setMuted((m) => !m)}
          />
        )}
      />
      <View pointerEvents="none" style={{ position: 'absolute', top: insets.top + 10, left: 0, right: 0, alignItems: 'center' }}>
        <T variant="headline" tone="inverse" style={{ textShadowColor: 'rgba(0,0,0,0.4)', textShadowRadius: 6 }}>
          Shorts
        </T>
      </View>
    </View>
  );
}
