import React from "react";
import { Link } from "react-router-dom";

import MarketingShell from "./MarketingShell";

/** Pricing: the workspace is free (your own OpenAI key); API tiers for scripts and agents. */
const API_TIERS: [tier: string, price: string, perMonth: string, perMinute: string][] = [
  ["Free", "$0", "1,000", "10"],
  ["Starter", "$29", "10,000", "60"],
  ["Pro", "$99", "100,000", "300"],
  ["Enterprise", "Custom", "Unlimited", "1,000"],
];

const STRUCTURED_DATA = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "Product",
  name: "Manifest API access",
  description: "API-key-backed access to the Manifest public REST API. These tiers apply to API usage, not the web workspace.",
  url: "https://manifeststartup.com/pricing",
  brand: { "@type": "Brand", name: "Manifest" },
  offers: {
    "@type": "AggregateOffer",
    priceCurrency: "USD",
    lowPrice: "0",
    highPrice: "99",
    offerCount: "3",
  },
});

const PricingPage: React.FC = () => (
  <MarketingShell>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: STRUCTURED_DATA }} />
    <article className="mx-auto max-w-3xl pb-16 pt-16 sm:pt-24">
      <h1 className="mf-display text-[clamp(2.25rem,5vw,3.25rem)]">Pricing</h1>
      <p className="mf-muted mt-4 text-[1.1rem] leading-8">
        Manifest is free to use. You bring your own OpenAI key, so you pay OpenAI directly for the AI drafting you use,
        with no markup from Manifest.
      </p>

      <section className="mf-card mt-10 p-6 sm:p-8" aria-labelledby="workspace-heading">
        <h2 id="workspace-heading" className="text-lg font-semibold">
          Workspace
        </h2>
        <p className="mt-1 text-[2.25rem] font-semibold tracking-[-0.03em]">Free</p>
        <ul className="mf-muted mt-4 list-disc space-y-2 pl-5 leading-7">
          <li>Ideas, pressure-test questions, business model canvas, pitch deck, product requirements and patent notes</li>
          <li>Collaborators, versions, messages and pitch shorts</li>
          <li>AI drafting on your own OpenAI key (Account, then AI settings)</li>
          <li>Try it as a guest with no sign-up; sign in with Open Media to keep your work</li>
        </ul>
        <Link to="/ideas" className="manifest-control manifest-control-primary mt-6">
          Explore an idea
        </Link>
      </section>

      <section className="mt-14" aria-labelledby="api-heading">
        <h2 id="api-heading" className="text-[1.5rem] font-semibold tracking-[-0.02em]">
          API access
        </h2>
        <p className="mf-muted mt-3 leading-7">
          For software and AI agents that call the public REST API with an API key. The Free tier is self-serve. Paid
          tiers are set up on request: email <a href="mailto:hello@manifeststartup.com">hello@manifeststartup.com</a>.
        </p>
        <div className="mt-6 overflow-x-auto" tabIndex={0} role="region" aria-label="API tiers">
          <table className="w-full min-w-[28rem] border-collapse text-left text-[0.95rem]">
            <thead>
              <tr className="mf-muted border-b border-[var(--mf-border)]">
                <th scope="col" className="py-3 pr-4 font-semibold">API tier</th>
                <th scope="col" className="py-3 pr-4 font-semibold">Price (USD a month)</th>
                <th scope="col" className="py-3 pr-4 font-semibold">Requests a month</th>
                <th scope="col" className="py-3 font-semibold">Requests a minute</th>
              </tr>
            </thead>
            <tbody>
              {API_TIERS.map(([tier, price, perMonth, perMinute]) => (
                <tr key={tier} className="border-b border-[var(--mf-border)]">
                  <th scope="row" className="py-3 pr-4 font-semibold">{tier}</th>
                  <td className="py-3 pr-4">{price}</td>
                  <td className="py-3 pr-4">{perMonth}</td>
                  <td className="py-3">{perMinute}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mf-muted mt-4 leading-7">
          Limits are per API key. Requests over the per-minute or monthly limit may receive HTTP 429. See the{" "}
          <Link to="/docs/api">API reference</Link> and the <a href="/pricing.md">pricing details in Markdown</a>. The MCP
          server and agent plugins use the same API.
        </p>
      </section>
    </article>
  </MarketingShell>
);

export default PricingPage;
