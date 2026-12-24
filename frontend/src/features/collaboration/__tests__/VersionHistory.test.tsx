import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MockedProvider } from '@apollo/client/testing/react';
import { VersionHistory } from '../components/VersionHistory';
import { previewVersion } from '../versionPreview';
import { GET_IDEA_VERSIONS, RESTORE_IDEA_VERSION } from 'features/core/apollo/queries';
import { ConfirmProvider } from 'features/common-ui/ConfirmDialog';
import { MessageProvider } from 'features/notifications/context/MessageContext';

// jest.setup.js stubs useMutation; these tests follow a mutation through to the screen.
jest.mock('@apollo/client/react', () => jest.requireActual('@apollo/client/react'));

const version = (versionNumber: number, description: string, extra = {}) => ({
  versionId: `v-${versionNumber}`,
  ideaId: 'idea-123',
  versionNumber,
  title: 'Pantry',
  description,
  createdBy: 'user-123',
  createdAt: new Date(Date.now() - (10 - versionNumber) * 86400000 * 30).toISOString(),
  changeSummary: 'Auto-saved',
  creatorName: 'John Doe',
  creatorAvatar: null,
  versionKind: 'auto',
  ...extra,
});

// Newest first, as the server sends them.
const versions = [
  version(3, '<p>One.</p><p>Two.</p><p>Three.</p>'),
  version(2, '<p>One.</p><p>Two.</p>', { versionKind: 'manual', changeSummary: 'Before the rewrite' }),
  version(1, '<p>One.</p>'),
];

const answer = (ideaVersions: unknown[]) => ({
  request: { query: GET_IDEA_VERSIONS, variables: { ideaId: 'idea-123' } },
  result: { data: { ideaVersions } },
});
const restoreMock = {
  request: { query: RESTORE_IDEA_VERSION, variables: { ideaId: 'idea-123', versionId: 'v-2' } },
  result: { data: { restoreIdeaVersion: true } },
};

const show = (props: Partial<React.ComponentProps<typeof VersionHistory>> = {}, mocks: any[] = [answer(versions), restoreMock]) => {
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <MockedProvider mocks={mocks}>
      <MessageProvider>
        <ConfirmProvider>{children}</ConfirmProvider>
      </MessageProvider>
    </MockedProvider>
  );
  const panel = (extra = {}) => <VersionHistory ideaId="idea-123" isOpen onClose={() => {}} {...props} {...extra} />;
  const view = render(panel(), { wrapper });
  return { ...view, update: (extra: object) => view.rerender(panel(extra)) };
};
const slider = () => screen.findByRole('slider', { name: 'Version' });
const page = () => screen.getByTestId('version-preview');

describe('VersionHistory', () => {
  it('renders nothing when closed', () => {
    show({ isOpen: false });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens on the newest version, with the slider at the end and focused', async () => {
    show();
    expect(await slider()).toHaveValue('2');
    expect(await slider()).toHaveFocus();
    expect(screen.getByTestId('version-when')).toHaveTextContent('Now');
    expect(page()).toHaveTextContent('Three.');
    expect(screen.getByRole('button', { name: 'Restore' })).toBeDisabled();
  });

  it('shows a version the moment the slider moves, with what is new in it marked', async () => {
    show();
    fireEvent.change(await slider(), { target: { value: '1' } });
    expect(page()).toHaveTextContent('One.Two.');
    expect(page()).not.toHaveTextContent('Three.');
    expect(page().querySelector('.manifest-version-new')).toHaveTextContent('Two.');
    expect(screen.getByText(/Before the rewrite/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Older version' }));
    expect(page()).toHaveTextContent('One.');
    expect(screen.getByRole('button', { name: 'Older version' })).toBeDisabled();
  });

  it('ends on the note as it is on screen when that is newer than the last version', async () => {
    show({ getCurrentNote: () => ({ title: 'Pantry', description: '<p>Typing now</p>' }) });
    expect(page()).toHaveTextContent('Typing now'); // before the versions load
    expect(await slider()).toHaveValue('3');
    expect(page()).toHaveTextContent('Typing now');
  });

  it('restores the version on the slider after a yes, then closes', async () => {
    const onClose = jest.fn();
    const onVersionRestored = jest.fn();
    show({ onClose, onVersionRestored });
    fireEvent.change(await slider(), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await screen.findByText('Restore this version?');
    expect(onVersionRestored).not.toHaveBeenCalled();
    const buttons = screen.getAllByRole('button', { name: 'Restore' });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onVersionRestored).toHaveBeenCalledTimes(1);
  });

  it('has no save button or note field, and says so when there is no history', async () => {
    show({}, [answer([])]);
    expect(await screen.findByText(/No versions yet/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('looks for new versions each time it opens', async () => {
    const { update } = show({}, [answer(versions.slice(1)), answer(versions)]);
    expect(await slider()).toHaveValue('1');
    update({ isOpen: false });
    update({ isOpen: true });
    await waitFor(async () => expect(await slider()).toHaveValue('2'));
  });
});

describe('previewVersion', () => {
  it('drops scripts, handlers and working links', () => {
    const { html } = previewVersion('<p onclick="x()">Hi <a href="https://a.test">link</a><script>x()</script><img src=x onerror="x()"></p>', null);
    expect(html).toBe('<p>Hi <a>link</a></p>');
  });

  it('says what kind of change a version made', () => {
    expect(previewVersion('<p>A</p>', null).change).toBe('first');
    expect(previewVersion('<p>A</p><p>A</p>', '<p>A</p>').change).toBe('new');
    expect(previewVersion('<p>A</p>', '<p>A</p><p>B</p>').change).toBe('removed');
    expect(previewVersion('<p>A</p>', '<p>A</p>').change).toBe('same');
    expect(previewVersion('<ul><li><p>A</p></li><li><p>B</p></li></ul>', '<ul><li><p>A</p></li></ul>').html).toContain(
      '<li><p>A</p></li><li><p class="manifest-version-new">B</p></li>',
    );
  });
});
