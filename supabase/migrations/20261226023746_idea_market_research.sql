-- Market research is kept with its idea, so opening the idea shows it at once instead of searching
-- again (ADR 0031). One row per idea: what was found and how AI read it, for the note as it was
-- then. Additive: one table. Backend-only (RLS on).

CREATE TABLE IF NOT EXISTS public.idea_market_research (
    idea_id    uuid PRIMARY KEY REFERENCES public.ideas(idea_id) ON DELETE CASCADE,
    note       text NOT NULL,
    research   jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.idea_market_research ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON public.idea_market_research FROM anon, authenticated, service_role;
