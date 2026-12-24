import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';
import { VersionHistory } from '../components/VersionHistory';
import { GET_IDEA_VERSIONS, RESTORE_IDEA_VERSION } from 'features/core/apollo/queries';
import { MessageProvider } from 'features/notifications/context/MessageContext';

const mockVersions = [
  {
    versionId: 'v-3',
    ideaId: 'idea-123',
    versionNumber: 3,
    title: 'Latest Title',
    description: 'Latest description',
    createdBy: 'user-123',
    createdAt: new Date().toISOString(),
    changeSummary: 'Updated description',
    creatorName: 'John Doe',
    creatorAvatar: null,
    versionKind: 'manual',
  },
  {
    versionId: 'v-2',
    ideaId: 'idea-123',
    versionNumber: 2,
    title: 'Previous Title',
    description: 'Previous description',
    createdBy: 'user-123',
    createdAt: new Date(Date.now() - 3600000).toISOString(),
    changeSummary: 'Initial draft',
    creatorName: 'John Doe',
    creatorAvatar: null,
    versionKind: 'auto',
  },
  {
    versionId: 'v-1',
    ideaId: 'idea-123',
    versionNumber: 1,
    title: 'First Title',
    description: 'First description',
    createdBy: 'user-123',
    createdAt: new Date(Date.now() - 86400000).toISOString(),
    changeSummary: 'Version 1',
    creatorName: 'John Doe',
    creatorAvatar: null,
    versionKind: 'manual',
  },
];

const mocks = [
  {
    request: {
      query: GET_IDEA_VERSIONS,
      variables: { ideaId: 'idea-123' },
    },
    result: {
      data: {
        ideaVersions: mockVersions,
      },
    },
  },
];

const emptyMocks = [
  {
    request: {
      query: GET_IDEA_VERSIONS,
      variables: { ideaId: 'idea-empty' },
    },
    result: {
      data: {
        ideaVersions: [],
      },
    },
  },
];

const renderVersionHistory = (ideaId = 'idea-123', isOpen = true, customMocks = mocks) => {
  return render(
    <MockedProvider mocks={customMocks} addTypename={false}>
      <MessageProvider>
        <VersionHistory 
          ideaId={ideaId} 
          isOpen={isOpen} 
          onClose={() => {}} 
          onVersionRestored={() => {}}
        />
      </MessageProvider>
    </MockedProvider>
  );
};

describe('VersionHistory', () => {
  it('renders nothing when closed', () => {
    const { container } = renderVersionHistory('idea-123', false);
    expect(container.firstChild).toBeNull();
  });

  it('renders modal when open', () => {
    renderVersionHistory();
    expect(screen.getByText('Version History')).toBeInTheDocument();
  });

  it('displays loading state initially', () => {
    renderVersionHistory();
    expect(screen.getByText('Loading versions…')).toBeInTheDocument();
  });

  it('displays versions after loading', async () => {
    renderVersionHistory();
    await waitFor(() => {
      expect(screen.getByText('Updated description')).toBeInTheDocument();
    });
    expect(screen.getByText('Initial draft')).toBeInTheDocument();
  });

  it('shows version numbers', async () => {
    renderVersionHistory();
    await waitFor(() => {
      expect(screen.getByText('v3')).toBeInTheDocument();
    });
    expect(screen.getByText('v2')).toBeInTheDocument();
    expect(screen.getByText('v1')).toBeInTheDocument();
  });

  it('shows empty state when no versions', async () => {
    renderVersionHistory('idea-empty', true, emptyMocks);
    await waitFor(() => {
      expect(screen.getByText('No version history yet')).toBeInTheDocument();
    });
  });

  it('has no save button or note field: saving the note is enough', async () => {
    renderVersionHistory();
    await screen.findByText('v3');
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('looks for new versions each time it opens', async () => {
    const answer = (ideaVersions: typeof mockVersions) => ({ request: mocks[0].request, result: { data: { ideaVersions } } });
    const panel = (isOpen: boolean) => (
      <MessageProvider>
        <VersionHistory ideaId="idea-123" isOpen={isOpen} onClose={() => {}} />
      </MessageProvider>
    );
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <MockedProvider mocks={[answer(mockVersions.slice(1)), answer(mockVersions)]}>{children}</MockedProvider>
    );
    const { rerender } = render(panel(true), { wrapper });
    await screen.findByText('v2');
    rerender(panel(false));
    rerender(panel(true));
    expect(await screen.findByText('v3')).toBeInTheDocument();
  });

  it('shows restore button on hover', async () => {
    renderVersionHistory();
    await waitFor(() => {
      expect(screen.getAllByText('Restore').length).toBeGreaterThan(0);
    });
  });
});
