import React, { useState } from 'react';
import { useMutation, useReactiveVar } from '@apollo/client/react';
import { TOGGLE_FOLLOW } from 'features/core/apollo/queries';
import { userVar } from 'features/core/apollo/localState';
import { useMessage } from 'features/notifications/context/MessageContext';

interface FollowButtonProps {
  userId: string;
  isFollowing: boolean;
  onFollowChange?: (following: boolean) => void;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'default' | 'outline';
}

const FollowButton: React.FC<FollowButtonProps> = ({
  userId,
  isFollowing: initialFollowing,
  onFollowChange,
  size = 'md',
  variant = 'default'
}) => {
  const [isFollowing, setIsFollowing] = useState(initialFollowing);
  const [isHovering, setIsHovering] = useState(false);
  const { userData } = useReactiveVar(userVar);
  const { setMessage } = useMessage();
  const isSelf = Boolean(userData?.userId && userData.userId === userId);
  const [toggleFollow, { loading }] = useMutation(TOGGLE_FOLLOW);

  const handleClick = async () => {
    if (isSelf) return;

    try {
      const result = await toggleFollow({
        variables: { followedId: userId }
      });
      
      const newFollowing = result?.data?.toggleFollow?.following ?? !isFollowing;
      setIsFollowing(newFollowing);
      onFollowChange?.(newFollowing);
    } catch (error) {
      console.error('Failed to toggle follow:', error);
      setMessage("Couldn't update who you follow. Try again.", 'error');
    }
  };

  // Following is the quiet state; the hover state says what a click will do.
  const variantClass = isFollowing
    ? isHovering
      ? 'manifest-control-secondary text-danger'
      : 'manifest-control-secondary'
    : variant === 'outline'
      ? 'manifest-control-secondary'
      : 'manifest-control-primary';
  const sizeClass = size === 'sm' ? 'px-3 text-xs' : size === 'lg' ? 'px-6 text-base' : 'px-4 text-sm';

  const getButtonText = () => {
    if (loading) return 'Loading…';
    if (isSelf) return 'You';
    if (isFollowing) {
      return isHovering ? 'Unfollow' : 'Following';
    }
    return 'Follow';
  };

  return (
    <button type="button"
      onClick={handleClick}
      disabled={loading || isSelf}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
      aria-pressed={isSelf ? undefined : isFollowing}
      className={`manifest-control ${variantClass} ${sizeClass} disabled:cursor-not-allowed disabled:opacity-50`}
      title={isSelf ? 'You cannot follow yourself' : undefined}
    >
      {getButtonText()}
    </button>
  );
};

export default FollowButton;
