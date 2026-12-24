import React, { useEffect, useState } from 'react';
import { HistoryIcon } from 'features/common-ui/icons';
import { subscribeToVoiceCollaborationCommand } from 'features/voice/voiceCommandEvents';
import VersionHistory from './VersionHistory';

interface VersionButtonProps {
  ideaId: string;
  className?: string;
  onVersionRestored?: () => void;
}

export const VersionButton: React.FC<VersionButtonProps> = ({ 
  ideaId, 
  className = '',
  onVersionRestored 
}) => {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    return subscribeToVoiceCollaborationCommand((detail) => {
      if (detail.ideaId === ideaId && detail.target === 'history') {
        setIsOpen(true);
      }
    });
  }, [ideaId]);

  return (
    <>
      <button
        aria-label="Open history"
        onClick={() => setIsOpen(true)}
        data-testid="version-button"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className={`manifest-sidebar-icon ${className}`}
        title="Version history"
        type="button"
      >
        <HistoryIcon className="h-[18px] w-[18px]" strokeWidth={1.6} />
      </button>

      <VersionHistory 
        ideaId={ideaId} 
        isOpen={isOpen} 
        onClose={() => setIsOpen(false)}
        onVersionRestored={onVersionRestored}
      />
    </>
  );
};

export default VersionButton;
