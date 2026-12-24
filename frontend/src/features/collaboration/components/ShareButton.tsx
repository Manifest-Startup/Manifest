import React, { useEffect, useState } from 'react';
import { ShareIcon } from 'features/common-ui/icons';
import { subscribeToVoiceCollaborationCommand } from 'features/voice/voiceCommandEvents';
import ShareModal from './ShareModal';

interface ShareButtonProps {
  ideaId: string;
  className?: string;
}

export const ShareButton: React.FC<ShareButtonProps> = ({ ideaId, className = '' }) => {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    return subscribeToVoiceCollaborationCommand((detail) => {
      if (detail.ideaId === ideaId && detail.target === 'share') {
        setIsOpen(true);
      }
    });
  }, [ideaId]);

  return (
    <>
      <button
        aria-label="Share idea"
        onClick={() => setIsOpen(true)}
        data-testid="share-button"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className={`manifest-sidebar-icon ${className}`}
        title="Share"
        type="button"
      >
        <ShareIcon className="h-[18px] w-[18px]" strokeWidth={1.6} />
      </button>

      <ShareModal ideaId={ideaId} isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
};

export default ShareButton;
