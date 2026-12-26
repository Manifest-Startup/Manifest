import React from 'react';
import { render, screen } from '@testing-library/react';

import { BusinessModelCanvasDisplay } from '../BusinessModelCanvasDisplay';
import { CostStructureDisplay } from '../CostStructureDisplay';
import { MarkdownDisplay } from '../MarkdownDisplay';
import { ProvisionalPatentDisplay } from '../ProvisionalPatentDisplay';

jest.mock('features/notifications/context/MessageContext', () => ({
  useMessage: () => ({
    setMessage: jest.fn(),
  }),
}));

const generationState = {
  startedAt: Date.now(),
  pendingDocuments: ['pitch-deck', 'product-requirements-document'],
  mode: 'initial' as const,
};

jest.mock('features/common-ui/api/useSafeQuery', () => ({
  useSafeQuery: () => ({ data: { provisionalPatent: {} }, loading: false }),
}));

describe('document generation loading states', () => {
  const every = (props: { generationState?: typeof generationState; emptyState?: React.ReactNode }) => [
    <BusinessModelCanvasDisplay content="" {...props} />,
    <CostStructureDisplay cost="" {...props} />,
    <MarkdownDisplay content="" title="Pitch deck" variant="pitch-deck" {...props} />,
    <MarkdownDisplay content="" title="Product requirements document" variant="prd" {...props} />,
    <ProvisionalPatentDisplay ideaId="i1" {...props} />,
  ];

  it('looks the same for every document while it is drafted, apart from its name', () => {
    const looks = every({ generationState }).map((ui) => {
      const { unmount } = render(ui);
      const state = screen.getByTestId('document-state');
      const title = screen.getByRole('heading').textContent as string;
      const look = state.outerHTML.replace(title, 'NAME');
      unmount();
      return look;
    });
    expect(looks[0]).toContain('Drafting from your note.');
    expect(new Set(looks).size).toBe(1);
  });

  it('shows the same empty state for every document', () => {
    every({ emptyState: <b>EMPTY</b> }).forEach((ui) => {
      const { unmount } = render(ui);
      expect(screen.getByText('EMPTY')).toBeInTheDocument();
      unmount();
    });
  });

  it('says so when drafting takes longer than usual', () => {
    render(<CostStructureDisplay cost="" generationState={{ ...generationState, startedAt: Date.now() - 200_000 }} />);
    expect(screen.getByText(/taking longer than usual/)).toBeInTheDocument();
  });

  it('keeps an update to one line above the current draft', () => {
    render(
      <MarkdownDisplay
        content={'# Product Requirements Document\n## Goals\n- Improve clarity'}
        generationState={{ ...generationState, mode: 'refresh' }}
        title="Product Requirements Document"
        variant="prd"
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Updating the product Requirements Document…');
    expect(screen.queryByTestId('document-state')).not.toBeInTheDocument();
  });
});
