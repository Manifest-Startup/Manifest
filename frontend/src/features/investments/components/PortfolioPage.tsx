import React from "react";
import { useQuery } from "@apollo/client/react";
import { Link } from "react-router-dom";

import { GET_MY_PORTFOLIO } from "features/core/apollo/queries";
import type { PortfolioItem } from "features/core/apollo/operationTypes";
import PageHeader from "features/common-ui/PageHeader";
import { usePageTitle } from "features/common-ui/hooks/usePageTitle";

const money = (value: number) => `$${value.toLocaleString()}`;

/** Contributions you've recorded to other people's ideas. Records only, never investments. */
const PortfolioPage: React.FC = () => {
  usePageTitle("Your contributions");
  const { data, loading, error, refetch } = useQuery(GET_MY_PORTFOLIO);
  const records: PortfolioItem[] = data?.myPortfolio || [];

  return (
    <div className="manifest-page">
      <div className="manifest-page-shell gap-6">
        <PageHeader
          title="Your contributions"
          description="The cash and time you've recorded on other people's ideas. These are records for you and the idea's owner, not investments, agreements or payments. Recognition is not ownership."
        />

        {loading ? (
          <section className="manifest-panel p-6" role="status" aria-label="Loading your contributions">
            <div className="animate-pulse space-y-3">
              <div className="h-5 w-40 rounded-lg bg-theme-tertiary" />
              <div className="h-24 rounded-lg bg-theme-tertiary" />
            </div>
          </section>
        ) : error ? (
          <section className="manifest-panel p-6 text-center">
            <p className="text-sm font-semibold text-danger" role="alert">
              Your contributions couldn&apos;t be loaded.
            </p>
            <button type="button" onClick={() => refetch()} className="manifest-control manifest-control-secondary mt-4">
              Try again
            </button>
          </section>
        ) : records.length === 0 ? (
          <section className="manifest-empty">
            <h2 className="text-lg font-semibold text-theme-primary">No contributions recorded yet</h2>
            <p className="mt-2 text-sm text-theme-secondary">
              When you help with someone&apos;s idea, record it from their pitch short so you both have a history.
            </p>
            <Link to="/pitch-reels" className="manifest-control manifest-control-secondary mt-4">
              Open pitch shorts
            </Link>
          </section>
        ) : (
          <ul className="space-y-3">
            {records.map((record) => (
              <li key={record.investmentId}>
                <Link to={`/ideas/${record.ideaId}`} className="manifest-panel block p-5 hover:bg-theme-secondary">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold text-theme-primary">{record.ideaTitle}</h2>
                        <span className="manifest-pill">{record.status}</span>
                      </div>
                      {record.ideaDescription ? (
                        <p className="mt-2 max-w-3xl text-sm leading-6 text-theme-secondary">{record.ideaDescription}</p>
                      ) : null}
                    </div>
                    <p className="text-sm text-theme-secondary">
                      Recorded {new Date(record.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
                    <div>
                      <dt className="text-theme-secondary">Cash</dt>
                      <dd className="font-semibold text-theme-primary">{money(record.cashAmount)}</dd>
                    </div>
                    <div>
                      <dt className="text-theme-secondary">Time, valued</dt>
                      <dd className="font-semibold text-theme-primary">{money(record.sweatEquityValue)}</dd>
                    </div>
                    {record.equityPercentage > 0 ? (
                      <div>
                        <dt className="text-theme-secondary">Share agreed separately</dt>
                        <dd className="font-semibold text-theme-primary">{record.equityPercentage.toFixed(2)}%</dd>
                      </div>
                    ) : null}
                  </dl>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default PortfolioPage;
