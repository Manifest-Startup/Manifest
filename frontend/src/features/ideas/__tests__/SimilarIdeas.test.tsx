import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SimilarIdeas from '../components/SimilarIdeas';

const mockUseReactiveVar = jest.fn();

jest.mock('@apollo/client/react', () => {
  const actual = jest.requireActual('@apollo/client/react');
  return {
    ...actual,
    useReactiveVar: (...args: any[]) => mockUseReactiveVar(...args),
  };
});

jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div data-testid="mock-markdown">{children}</div>,
}));

jest.mock('remark-gfm', () => () => {});

describe('SimilarIdeas', () => {
  beforeEach(() => {
    mockUseReactiveVar.mockReturnValue({
      ideaId: 'idea-1',
      loading: false,
      error: null,
      data: '',
      byIdeaId: {},
    });
  });

  it('shows the AI brief as numbered sources in one list, with no sections', () => {
    render(
      <MemoryRouter>
        <SimilarIdeas
          similarIdeas={`# Similar Landscape
## Comparable Companies
### Figma
- URL: https://www.figma.com/
- Summary: Collaborative product design platform.
- Why Similar: Teams use it as a shared workspace for structured product work.

## Research Watchlist
### Collaboration workflow lock-in
- Suggested Sources: [Gartner](https://www.gartner.com/), https://www.cbinsights.com/
- Why It Matters: Retention improves when the workflow becomes a team system.`}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Market research' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Competitors|Research/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();

    const figma = screen.getByRole('link', { name: /Figma/ });
    expect(figma).toHaveAttribute('href', 'https://www.figma.com/');
    expect(figma).toHaveTextContent('figma.com');
    expect(figma).toHaveTextContent('Collaborative product design platform.');

    const research = screen.getByRole('link', { name: /Collaboration workflow lock-in/ });
    expect(research).toHaveAttribute('href', 'https://www.gartner.com/');
    expect(research).toHaveTextContent('2');
  });

  it('links research rows to exact citations, never to search pages', () => {
    render(
      <MemoryRouter>
      <SimilarIdeas
        similarIdeas={`# Similar Landscape
## Research Watchlist
### [Regulatory Environment for Water Quality](https://www.epa.gov/waterdata)
- Suggested Sources: [Environmental Protection Agency (EPA)](https://www.epa.gov/waterdata), [Google search](https://www.google.com/search?q=water+quality), International Water Association`}
      />
      </MemoryRouter>,
    );

    const topicLink = screen.getByRole('link', { name: /Regulatory Environment for Water Quality/ });
    expect(screen.queryByText('[Regulatory Environment for Water Quality]')).not.toBeInTheDocument();
    expect(topicLink).toHaveAttribute('href', 'https://www.epa.gov/waterdata');
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(document.querySelector('a[href*="google.com"]')).toBeNull();
  });

  it('shows skeleton rows while loading', () => {
    mockUseReactiveVar.mockReturnValue({
      ideaId: 'idea-1',
      loading: true,
      error: null,
      data: '',
      byIdeaId: {},
    });

    render(<SimilarIdeas ideaId="idea-1" similarIdeas="" />);

    expect(screen.getAllByTestId('similar-ideas-skeleton-card')).toHaveLength(4);
  });

  it('keeps the list inside the scrollable rail', () => {
    render(<SimilarIdeas similarIdeas="" />);
    expect(screen.getByTestId('similar-ideas')).toHaveClass('manifest-similar-panel', 'flex', 'min-h-0', 'flex-col');
    expect(screen.getByTestId('similar-ideas-body')).toHaveClass('overflow-y-auto', 'overflow-x-hidden');
  });

  it('renders a supplied header action next to the similar ideas title', () => {
    render(
      <SimilarIdeas
        headerAction={<button type="button">Collapse market research</button>}
        similarIdeas=""
      />,
    );

    expect(screen.getByRole('button', { name: 'Collapse market research' })).toBeInTheDocument();
  });

  it('shows a professional empty state when no similar ideas are found', () => {
    render(<SimilarIdeas similarIdeas="" />);
    expect(screen.getByText('No market research yet')).toBeInTheDocument();
  });
});
