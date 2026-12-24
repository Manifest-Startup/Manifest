import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';
import { ShareModal } from '../components/ShareModal';
import {
  GET_IDEA_COLLABORATORS,
  GET_IDEA_DECK_SHARE,
  INVITE_COLLABORATOR,
  SHARE_IDEA_DECK,
  STOP_SHARING_IDEA_DECK,
} from 'features/core/apollo/queries';
import { ConfirmProvider } from 'features/common-ui/ConfirmDialog';
import { MessageProvider } from 'features/notifications/context/MessageContext';

// jest.setup.js stubs useMutation; these tests follow a mutation through to the screen.
jest.mock('@apollo/client/react', () => jest.requireActual('@apollo/client/react'));

const mockCollaborators = [
  {
    collaboratorId: null,
    ideaId: 'idea-123',
    userId: 'owner-123',
    role: 'owner',
    status: 'accepted',
    userEmail: 'owner@test.com',
    userName: 'Test Owner',
    userAvatar: null,
    invitedAt: null,
    acceptedAt: null,
  },
  {
    collaboratorId: 'collab-1',
    ideaId: 'idea-123',
    userId: 'user-456',
    role: 'editor',
    status: 'accepted',
    userEmail: 'editor@test.com',
    userName: 'Test Editor',
    userAvatar: null,
    invitedAt: '2024-01-01T00:00:00Z',
    acceptedAt: '2024-01-01T01:00:00Z',
  },
];

const mocks = [
  {
    request: {
      query: GET_IDEA_COLLABORATORS,
      variables: { ideaId: 'idea-123' },
    },
    result: {
      data: {
        ideaCollaborators: mockCollaborators,
      },
    },
  },
  {
    request: {
      query: INVITE_COLLABORATOR,
      variables: {
        input: {
          ideaId: 'idea-123',
          email: 'new@test.com',
          role: 'viewer',
        },
      },
    },
    result: {
      data: {
        inviteCollaborator: {
          success: true,
          message: 'Invitation sent to new@test.com',
        },
      },
    },
  },
];

const URL = 'https://manifeststartup.com/deck/abc';
const deckShare = (extra = {}) => ({
  ideaId: 'idea-123',
  title: 'Pantry',
  deck: '# Slide 1: Title\n\nFills itself in.\n\n# Slide 2: The problem\n\n- Food is **wasted**',
  fromNote: false,
  canShare: true,
  url: null as string | null,
  upToDate: false,
  ...extra,
});
const deckMock = (extra = {}) => ({
  request: { query: GET_IDEA_DECK_SHARE, variables: { ideaId: 'idea-123' } },
  result: { data: { ideaDeckShare: deckShare(extra) } },
});
const shareMock = {
  request: { query: SHARE_IDEA_DECK, variables: { ideaId: 'idea-123' } },
  result: { data: { shareIdeaDeck: deckShare({ url: URL, upToDate: true }) } },
};
const stopMock = {
  request: { query: STOP_SHARING_IDEA_DECK, variables: { ideaId: 'idea-123' } },
  result: { data: { stopSharingIdeaDeck: deckShare() } },
};

const show = (deck = {}, extraMocks: any[] = [], isOpen = true) =>
  render(
    <MockedProvider mocks={[...mocks, deckMock(deck), ...extraMocks]}>
      <MessageProvider>
        <ConfirmProvider>
          <ShareModal ideaId="idea-123" isOpen={isOpen} onClose={() => {}} />
        </ConfirmProvider>
      </MessageProvider>
    </MockedProvider>,
  );

describe('ShareModal', () => {
  const writeText = jest.fn();
  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  });

  it('renders nothing when closed', () => {
    show({}, [], false);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens on the deck, with the idea named on the cover', async () => {
    show();
    expect(await screen.findByRole('heading', { name: 'Pantry' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next slide' }));
    expect(screen.getByRole('heading', { name: 'The problem' })).toBeInTheDocument();
    expect(screen.getByText('wasted').tagName).toBe('STRONG');
    expect(screen.getByRole('button', { name: 'Next slide' })).toBeDisabled();
  });

  it('makes no link until asked, then copies it', async () => {
    show({}, [shareMock]);
    const copy = await screen.findByRole('button', { name: 'Copy link' });
    expect(screen.queryByLabelText('Deck link')).toBeNull();
    fireEvent.click(copy);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(URL));
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(screen.getByLabelText('Deck link')).toHaveValue(URL);
  });

  it('still shows the link when the browser refuses the clipboard', async () => {
    writeText.mockRejectedValue(new Error('denied'));
    show({}, [shareMock]);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy link' }));
    expect(await screen.findByLabelText('Deck link')).toHaveValue(URL);
  });

  it('says when the link shows earlier slides, and updates it on request', async () => {
    show({ url: URL, upToDate: false }, [shareMock]);
    expect(await screen.findByText('The link shows your earlier slides.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Update slides' }));
    await waitFor(() => expect(screen.queryByText('The link shows your earlier slides.')).toBeNull());
  });

  it('turns the link off after a yes', async () => {
    show({ url: URL, upToDate: true }, [stopMock]);
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off' }));
    fireEvent.click(await screen.findByTestId('confirm-dialog-confirm'));
    await waitFor(() => expect(screen.queryByLabelText('Deck link')).toBeNull());
  });

  it('presents the deck and comes back with Escape', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Present' }));
    expect(screen.getByRole('dialog', { name: 'Pantry, presenting' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Pantry, presenting' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Share your pitch deck' })).toBeInTheDocument();
  });

  it('lists people and lets the owner invite', async () => {
    show();
    expect(await screen.findByText('Test Editor')).toBeInTheDocument();
    expect(screen.getByText('Owner')).toBeInTheDocument();
    const invite = await screen.findByRole('button', { name: 'Invite' });
    expect(invite).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText('Invite by email'), { target: { value: 'new@test.com' } });
    expect(invite).toBeEnabled();
    expect(screen.getByLabelText('Role for Test Editor')).toHaveValue('editor');
  });

  it('gives a collaborator the deck but not the link, the invite or the roles', async () => {
    show({ canShare: false });
    expect(await screen.findByRole('button', { name: 'Present' })).toBeInTheDocument();
    expect(await screen.findByText('Can edit')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy link' })).toBeNull();
    expect(screen.queryByPlaceholderText('Invite by email')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});
