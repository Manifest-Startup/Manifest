import React, { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { useDialog } from "features/common-ui/hooks/useDialog";
import { useMutation, useQuery } from "@apollo/client/react";

import Button from "features/common-ui/Button";
import {
  GET_IDEA_COLLABORATORS,
  INVITE_COLLABORATOR,
  REMOVE_COLLABORATOR,
  UPDATE_COLLABORATOR_ROLE,
} from "features/core/apollo/queries";
import { resolveBackendAssetUrl } from "features/core/network/urls";
import { useMessage } from "features/notifications/context/MessageContext";
import type { Collaborator } from "features/core/apollo/operationTypes";
import { userFacingError } from "features/core/userFacingError";
import LoadingState from "features/common-ui/LoadingState";
import { useConfirm } from "features/common-ui/ConfirmDialog";

import { ShareDeck } from "./ShareDeck";

interface ShareModalProps {
  ideaId: string;
  isOpen: boolean;
  onClose: () => void;
}

const ROLE_OPTIONS = [
  { value: "viewer", label: "Can view" },
  { value: "commenter", label: "Can comment" },
  { value: "editor", label: "Can edit" },
];

const nameOf = (person: Collaborator) => person.userName || person.userEmail || "Unknown";

export const ShareModal: React.FC<ShareModalProps> = ({ ideaId, isOpen, onClose }) => {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("viewer");
  const [canShare, setCanShare] = useState(false);
  const onDeckLoaded = useCallback((share: { canShare: boolean }) => setCanShare(share.canShare), []);
  const { setMessage } = useMessage();
  const confirm = useConfirm();

  const { data, loading, refetch } = useQuery(GET_IDEA_COLLABORATORS, {
    variables: { ideaId },
    skip: !isOpen,
  });

  const [inviteCollaborator, { loading: inviting }] = useMutation(INVITE_COLLABORATOR);
  const [updateRole] = useMutation(UPDATE_COLLABORATOR_ROLE);
  const [removeCollaborator] = useMutation(REMOVE_COLLABORATOR);

  const collaborators: Collaborator[] = data?.ideaCollaborators || [];

  const handleInvite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email.trim()) {
      return;
    }

    try {
      const result = await inviteCollaborator({
        variables: {
          input: { ideaId, email: email.trim(), role },
        },
      });

      if (result.data?.inviteCollaborator?.success) {
        setMessage(result.data.inviteCollaborator.message, "success");
        setEmail("");
        refetch();
      } else {
        setMessage(userFacingError(result.data?.inviteCollaborator?.message, "Couldn't send the invitation. Try again."), "error");
      }
    } catch (error: any) {
      setMessage(userFacingError(error, "Couldn't send the invitation. Try again."), "error");
    }
  };

  const handleRoleChange = async (userId: string, newRole: string) => {
    try {
      await updateRole({
        variables: { ideaId, targetUserId: userId, newRole },
      });
      setMessage("Role updated.", "success");
      refetch();
    } catch (error: any) {
      setMessage(userFacingError(error, "Couldn't change the role. Try again."), "error");
    }
  };

  const handleRemove = async (userId: string, userName: string) => {
    if (
      !(await confirm({
        title: `Remove ${userName || "this collaborator"}?`,
        description: "They lose access to this idea straight away. You can invite them again later.",
        confirmLabel: "Remove",
        destructive: true,
      }))
    ) {
      return;
    }

    try {
      await removeCollaborator({
        variables: { ideaId, targetUserId: userId },
      });
      setMessage("Collaborator removed.", "success");
      refetch();
    } catch (error: any) {
      setMessage(userFacingError(error, "Couldn't remove the collaborator. Try again."), "error");
    }
  };

  const dialogRef = useDialog<HTMLDivElement>(isOpen, onClose);

  if (!isOpen) {
    return null;
  }

  // On the body: the note's header is sticky on small screens and would trap it under the page.
  return createPortal(
    <div className="manifest-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="manifest-modal manifest-share"
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-idea-modal-title"
      >
        <header className="manifest-versions-header">
          <h2 id="share-idea-modal-title">Share your pitch deck</h2>
          <button type="button" onClick={onClose} data-testid="close-modal" aria-label="Close" className="manifest-sidebar-icon">
            <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeWidth={1.6} d="M6.5 17.5l11-11M6.5 6.5l11 11" />
            </svg>
          </button>
        </header>

        <div className="manifest-share-body">
          <ShareDeck ideaId={ideaId} onLoaded={onDeckLoaded} />

          <section className="manifest-share-people">
            <h3>People working on the idea</h3>
            {canShare ? (
              <form onSubmit={handleInvite}>
                <input
                  type="email"
                  aria-label="Email of the person to invite"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="Invite by email"
                  className="manifest-share-field"
                />
                <select
                  aria-label="Role for the person you invite"
                  value={role}
                  onChange={(event) => setRole(event.target.value)}
                  className="manifest-share-field"
                >
                  {ROLE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <Button type="submit" variant="secondary" disabled={inviting || !email.trim()}>
                  {inviting ? "Sending…" : "Invite"}
                </Button>
              </form>
            ) : null}

            {loading ? (
              <LoadingState variant="block" label="Loading people…" />
            ) : (
              collaborators.map((person) => (
                <div className="manifest-share-person" key={person.userId}>
                  {person.userAvatar ? (
                    <img src={resolveBackendAssetUrl(person.userAvatar)} alt="" className="manifest-share-avatar" />
                  ) : (
                    <span className="manifest-share-avatar" aria-hidden="true">{nameOf(person)[0].toUpperCase()}</span>
                  )}
                  <div>
                    <p>{nameOf(person)}</p>
                    {person.status === "pending" ? <p>Invited, not joined yet</p> : null}
                  </div>
                  {person.role === "owner" || !canShare ? (
                    <span>{person.role === "owner" ? "Owner" : ROLE_OPTIONS.find((option) => option.value === person.role)?.label}</span>
                  ) : (
                    <select
                      aria-label={`Role for ${nameOf(person)}`}
                      value={person.role}
                      onChange={(event) =>
                        event.target.value === "remove"
                          ? handleRemove(person.userId, nameOf(person))
                          : handleRoleChange(person.userId, event.target.value)
                      }
                      className="manifest-share-field"
                    >
                      {ROLE_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                      <option value="remove">Remove</option>
                    </select>
                  )}
                </div>
              ))
            )}
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default ShareModal;
