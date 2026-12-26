-- Each idea's knowledge graph is kept with the idea, so searching what the person said reads one
-- small row per idea instead of every document (ADR 0034). `stamp` says which version of the idea it
-- was read from; a row that no longer matches is rebuilt on the next search. Derived data: safe to
-- empty at any time. Additive: one table. Backend-only (RLS on).

CREATE TABLE IF NOT EXISTS public.idea_knowledge (
    idea_id    uuid PRIMARY KEY REFERENCES public.ideas(idea_id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    stamp      text NOT NULL,
    graph      jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idea_knowledge_user_idx ON public.idea_knowledge (user_id);

ALTER TABLE public.idea_knowledge ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON public.idea_knowledge FROM anon, authenticated, service_role;
