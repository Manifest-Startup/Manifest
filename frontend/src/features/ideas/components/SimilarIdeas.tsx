import React, { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useReactiveVar } from '@apollo/client/react';
import { similarIdeasVar, getSimilarIdeasEntry, landscapeVar } from 'features/core/apollo/localState';
import { getLandscapeEntry, mixResults } from 'features/ideas/utils/landscape';
import { Link } from 'react-router-dom';
import type { LandscapeItem } from 'features/core/apollo/operationTypes';
import { InsightRead } from 'features/ideas/components/LandscapeInsight';
import { NO_FOCUS, SourceList, SourceSummary, quotesBySource, type Focus } from 'features/ideas/components/SimilarSources';

interface SimilarIdeasProps {
  similarIdeas?: string;
  ideaId?: string | null;
  headerAction?: React.ReactNode;
}

interface LandscapeCard {
  title: string;
  url?: string;
  summary?: string;
  whySimilar?: string;
  signal?: string;
  notes: string[];
}

interface ResearchSourceLink {
  label: string;
  url: string;
  type: 'direct' | 'search';
}

interface ResearchCard {
  title: string;
  url?: string;
  sourceSummary?: string;
  sourceLinks: ResearchSourceLink[];
  importance?: string;
  validation?: string;
  notes: string[];
}

const unwrapBracketLabel = (value: string) => {
  const trimmed = value.trim();
  const match = trimmed.match(/^\[([^\]]+)\]$/);
  return match ? match[1].trim() : trimmed;
};

const stripMarkdown = (value: string) =>
  unwrapBracketLabel(
    value
      .replace(/\[(.*?)\]\((.*?)\)/g, '$1')
      .replace(/[*_`>#]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
  );

const cleanUrl = (value: string) => value.replace(/[),.;]+$/, '').trim();

const isBlockedSearchUrl = (value: string) => {
  try {
    const parsed = new URL(value);
    const hostname = parsed.hostname.replace(/^www\./, '');
    if (hostname === 'google.com') {
      return parsed.pathname.startsWith('/search') || parsed.pathname.startsWith('/url');
    }
    if (hostname === 'bing.com' || hostname === 'duckduckgo.com') {
      return parsed.pathname.startsWith('/search');
    }
    if (hostname === 'search.yahoo.com') {
      return true;
    }
    if (hostname === 'perplexity.ai') {
      return parsed.pathname.startsWith('/search') || parsed.pathname.startsWith('/discover');
    }
    return false;
  } catch {
    return false;
  }
};

const trimLeadingPunctuation = (value: string) => {
  let cleaned = value;
  while (cleaned.startsWith(' ') || cleaned.startsWith('-') || cleaned.startsWith(':') || cleaned.startsWith(',')) {
    cleaned = cleaned.slice(1);
  }
  return cleaned.trimStart();
};

const extractLink = (value: string) => {
  const markdownLink = value.match(/\[(.*?)\]\((https?:\/\/[^\s)]+)\)/i);
  if (markdownLink) {
    const cleanedUrl = cleanUrl(markdownLink[2]);
    return {
      label: stripMarkdown(markdownLink[1]) || markdownLink[2],
      url: isBlockedSearchUrl(cleanedUrl) ? '' : cleanedUrl,
    };
  }

  const rawUrl = value.match(/https?:\/\/[^\s)]+/i);
  if (rawUrl) {
    const cleanedUrl = cleanUrl(rawUrl[0]);
    return {
      label: trimLeadingPunctuation(stripMarkdown(value.replace(rawUrl[0], ''))) || rawUrl[0],
      url: isBlockedSearchUrl(cleanedUrl) ? '' : cleanedUrl,
    };
  }

  return {
    label: stripMarkdown(value),
    url: '',
  };
};

const dedupeLinks = (links: ResearchSourceLink[]) => {
  const seen = new Set<string>();

  return links.filter((link) => {
    if (!link.url || seen.has(link.url)) {
      return false;
    }

    seen.add(link.url);
    return true;
  });
};

const extractLinksFromText = (value: string) => {
  const links: ResearchSourceLink[] = [];
  const markdownRegex = /\[(.*?)\]\((https?:\/\/[^\s)]+)\)/gi;
  const rawUrlRegex = /https?:\/\/[^\s,)]+/gi;

  for (const match of value.matchAll(markdownRegex)) {
    const url = cleanUrl(match[2]);
    if (isBlockedSearchUrl(url)) {
      continue;
    }
    links.push({
      label: stripMarkdown(match[1]) || cleanUrl(match[2]),
      url,
      type: 'direct',
    });
  }

  for (const match of value.matchAll(rawUrlRegex)) {
    const url = cleanUrl(match[0]);
    if (!isBlockedSearchUrl(url) && !links.some((link) => link.url === url)) {
      links.push({
        label: url.replace(/^https?:\/\//, '').replace(/^www\./, ''),
        url,
        type: 'direct',
      });
    }
  }

  return dedupeLinks(links);
};
const getSourceLinks = (value: string) => extractLinksFromText(value);

const normalizeLabel = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const splitSections = (markdown: string) => {
  const sections: Array<{ title: string; body: string }> = [];
  let currentTitle = '';
  let currentLines: string[] = [];

  markdown.split('\n').forEach((line) => {
    const match = line.match(/^##\s+(.+)$/);
    if (!match) {
      currentLines.push(line);
      return;
    }

    if (currentTitle) {
      sections.push({ title: currentTitle, body: currentLines.join('\n').trim() });
    }

    currentTitle = match[1].trim();
    currentLines = [];
  });

  if (currentTitle) {
    sections.push({ title: currentTitle, body: currentLines.join('\n').trim() });
  }

  return sections;
};

const splitEntries = (body: string) => {
  const entries: Array<{ title: string; lines: string[] }> = [];
  let currentTitle = '';
  let currentLines: string[] = [];

  body.split('\n').forEach((line) => {
    const headingMatch = line.match(/^###\s+(.+)$/);
    if (!headingMatch) {
      currentLines.push(line);
      return;
    }

    if (currentTitle) {
      entries.push({ title: currentTitle, lines: currentLines });
    }

    currentTitle = headingMatch[1].trim();
    currentLines = [];
  });

  if (currentTitle) {
    entries.push({ title: currentTitle, lines: currentLines });
  }

  return entries;
};

const parseLandscapeCard = (title: string, lines: string[]): LandscapeCard => {
  const titleLink = extractLink(title);
  const card: LandscapeCard = {
    title: titleLink.label || stripMarkdown(title),
    url: titleLink.url || undefined,
    notes: [],
  };

  lines
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      const bullet = line.replace(/^[-*]\s+/, '');
      const labelMatch = bullet.match(/^([^:]+):\s*(.+)$/);

      if (!labelMatch) {
        card.notes.push(stripMarkdown(bullet));
        return;
      }

      const label = normalizeLabel(labelMatch[1]);
      const value = labelMatch[2].trim();

      if (label === 'url' || label === 'website' || label === 'source url' || label === 'link') {
        const extractedUrl = extractLink(value).url;
        if (extractedUrl) {
          card.url = extractedUrl;
        }
        return;
      }

      if (label === 'summary' || label === 'snapshot' || label === 'description') {
        card.summary = stripMarkdown(value);
        return;
      }

      if (label === 'why similar' || label === 'similarity' || label === 'reason') {
        card.whySimilar = stripMarkdown(value);
        return;
      }

      if (label === 'distinguishing signal' || label === 'signal' || label === 'differentiator' || label === 'wedge') {
        card.signal = stripMarkdown(value);
        return;
      }

      card.notes.push(`${labelMatch[1].trim()}: ${stripMarkdown(value)}`);
    });

  return card;
};

const parseResearchCard = (title: string, lines: string[]): ResearchCard => {
  const titleLink = extractLink(title);
  const titleLabel = titleLink.label || stripMarkdown(title);
  const card: ResearchCard = {
    title: titleLabel,
    url: titleLink.url || undefined,
    sourceLinks: [],
    notes: [],
  };

  lines
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line) => {
      const bullet = line.replace(/^[-*]\s+/, '');
      const labelMatch = bullet.match(/^([^:]+):\s*(.+)$/);

      if (!labelMatch) {
        card.notes.push(stripMarkdown(bullet));
        return;
      }

      const label = normalizeLabel(labelMatch[1]);
      const rawValue = labelMatch[2].trim();
      const value = stripMarkdown(rawValue);

      if (label === 'suggested sources' || label === 'sources' || label === 'source') {
        card.sourceSummary = value;
        card.sourceLinks = dedupeLinks([...card.sourceLinks, ...getSourceLinks(rawValue)]);
        return;
      }

      if (label === 'why it matters' || label === 'importance' || label === 'why this matters') {
        card.importance = value;
        return;
      }

      if (label === 'what to validate' || label === 'validation' || label === 'next check') {
        card.validation = value;
        return;
      }

      card.notes.push(`${labelMatch[1].trim()}: ${value}`);
    });

  return card;
};

const parseSimilarIdeas = (markdown: string) => {
  const sections = splitSections(markdown);
  const companies: LandscapeCard[] = [];
  const research: ResearchCard[] = [];

  sections.forEach((section) => {
    const entries = splitEntries(section.body);
    const normalizedTitle = normalizeLabel(section.title);

    if (normalizedTitle.includes('comparable') || normalizedTitle.includes('company') || normalizedTitle.includes('landscape')) {
      if (entries.length) {
        entries.forEach((entry) => companies.push(parseLandscapeCard(entry.title, entry.lines)));
      }
      return;
    }

    if (
      normalizedTitle.includes('research') ||
      normalizedTitle.includes('literature') ||
      normalizedTitle.includes('watchlist') ||
      normalizedTitle.includes('emerging')
    ) {
      if (entries.length) {
        entries.forEach((entry) => research.push(parseResearchCard(entry.title, entry.lines)));
      }
    }
  });

  return { companies, research };
};

const SimilarIdeasSkeleton: React.FC = () => (
  <div className="manifest-related-skeleton" role="status">
    <span className="sr-only">Researching the market…</span>
    {Array.from({ length: 4 }).map((_, index) => (
      <div className="manifest-related-skeleton-row" data-testid="similar-ideas-skeleton-card" key={index}>
        <i />
        <div>
          <b />
          <b />
        </div>
      </div>
    ))}
  </div>
);

/** The AI brief's companies and research, as sources in the same list as everything else. */
const briefAsSources = (companies: LandscapeCard[], research: ResearchCard[]): LandscapeItem[] => [
  ...companies.map((company) => ({
    kind: 'product',
    title: company.title,
    source: 'AI brief',
    url: company.url ?? null,
    snippet: company.summary || company.whySimilar || company.signal || null,
    year: null,
    metric: null,
    ideaId: null,
  })),
  ...research.map((item) => ({
    kind: 'research',
    title: item.title,
    source: 'AI brief',
    url: item.url || item.sourceLinks[0]?.url || null,
    snippet: item.importance || item.validation || item.sourceSummary || null,
    year: null,
    metric: null,
    ideaId: null,
  })),
];

const listWords = (words: string[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;

const SimilarIdeas = ({ similarIdeas = '', ideaId = null, headerAction = null }: SimilarIdeasProps) => {
  const similarIdeasState = useReactiveVar(similarIdeasVar);
  const entry = ideaId ? getSimilarIdeasEntry(similarIdeasState, ideaId) : null;
  const briefLoading =
    entry?.loading ??
    (ideaId ? similarIdeasState.ideaId === ideaId && similarIdeasState.loading : similarIdeasState.loading);
  const briefError =
    entry?.error ??
    (ideaId ? (similarIdeasState.ideaId === ideaId ? similarIdeasState.error : null) : similarIdeasState.error);
  const resolvedMarkdown =
    typeof similarIdeas === 'string' && similarIdeas.trim()
      ? similarIdeas
      : entry?.data || (ideaId && similarIdeasState.ideaId !== ideaId ? '' : similarIdeasState.data);
  const hasBrief = typeof resolvedMarkdown === 'string' && resolvedMarkdown.trim() !== '';
  const { companies, research } = useMemo(
    () => (hasBrief ? parseSimilarIdeas(resolvedMarkdown) : { companies: [], research: [] }),
    [hasBrief, resolvedMarkdown],
  );
  const landscape = getLandscapeEntry(useReactiveVar(landscapeVar), ideaId);
  const publicData = landscape.data;

  const [focus, setFocus] = useState<Focus>(NO_FOCUS);
  // With public results, the server's order is the numbering the summary cites.
  const sources = useMemo(
    () => publicData?.items ?? mixResults(briefAsSources(companies, research)),
    [companies, research, publicData],
  );
  const summary = publicData?.summary ?? [];
  const quotes = useMemo(() => quotesBySource(summary), [summary]);
  const loading = (landscape.loading || briefLoading) && sources.length === 0;
  const unstructuredBrief = !publicData && hasBrief && companies.length === 0 && research.length === 0;
  const insight = publicData?.insight?.take.length ? publicData.insight : null;
  const answered = publicData?.sources.filter((source) => source.ok).map((source) => source.name) ?? [];

  return (
    <div className="manifest-similar-panel manifest-related flex min-h-0 flex-col" data-testid="similar-ideas">
      <header className="manifest-related-header">
        <h3 className="manifest-related-title">Market research</h3>
        {headerAction}
      </header>

      <div className="manifest-related-body min-h-0 flex-1 overflow-y-auto overflow-x-hidden" data-testid="similar-ideas-body">
        {landscape.loading && publicData ? (
          <p className="manifest-document-updating" data-delayed role="status">Updating the market research…</p>
        ) : null}
        {publicData && insight ? <InsightRead data={publicData} insight={insight} /> : null}

        {!insight && sources.length && publicData?.terms.length ? (
          <p className="manifest-source-intro">
            {publicData.summaryBy === 'ai' ? 'Market assessment written by AI from ' : 'Compiled from '}
            {sources.length} public sources matching <strong>{listWords(publicData.terms.slice(0, 3))}</strong>
          </p>
        ) : null}

        {!insight && summary.length ? (
          <SourceSummary paragraphs={summary} items={sources} focus={focus} onFocus={setFocus} />
        ) : null}

        {insight ? null : loading ? (
          <SimilarIdeasSkeleton />
        ) : sources.length ? (
          <SourceList items={sources} quotes={quotes} focus={focus} onFocus={setFocus} />
        ) : unstructuredBrief ? null : (
          <div className="manifest-related-note">
            <h4>{publicData?.terms.length ? 'No matches yet' : 'No market research yet'}</h4>
            <p>
              {landscape.error
                ? 'Market research could not be loaded. It will try again when you edit the note.'
                : publicData?.terms.length
                  ? 'Nothing public matched this note. Say in a sentence what it does and who it is for, and it looks again.'
                  : 'Write a sentence or two about the idea and similar products, papers and discussions appear here.'}
            </p>
          </div>
        )}

        {unstructuredBrief ? (
          <div className="manifest-similar-brief prose max-w-none dark:prose-invert">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{resolvedMarkdown}</ReactMarkdown>
          </div>
        ) : null}

        {(!insight && answered.length) || (publicData && !publicData.aiAvailable) || publicData?.aiProblem ? (
          <p className="manifest-source-footnote">
            {!insight && sources.length && answered.length ? `From ${listWords(answered)}. Public matches, so check one before you rely on it.` : null}
            {publicData && !publicData.aiAvailable ? (
              <>
                {' '}
                <Link to="/account#ai-key">Add your OpenAI key</Link> to have these findings read for your idea.
              </>
            ) : null}
            {publicData?.aiProblem ? (
              <> {publicData.aiProblem} <Link to="/account#ai-key">Check your key</Link></>
            ) : null}
          </p>
        ) : null}

        {!briefLoading && briefError && hasBrief && !publicData ? (
          <p className="manifest-related-warning">Showing the last results; the latest refresh hit an issue.</p>
        ) : null}
      </div>
    </div>
  );
};

export default SimilarIdeas;
