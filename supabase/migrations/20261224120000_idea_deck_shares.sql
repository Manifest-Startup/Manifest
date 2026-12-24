-- A pitch deck shared by link (ADR 0032): one link per idea, holding a copy of the slides as they
-- were when the owner shared them. Anyone with the token can read that copy and nothing else.
-- Turning the link off deletes the row. Additive: one table. Backend-only (RLS on).

CREATE TABLE IF NOT EXISTS public.idea_deck_shares (
    idea_id    uuid PRIMARY KEY REFERENCES public.ideas(idea_id) ON DELETE CASCADE,
    token      text NOT NULL UNIQUE CHECK (char_length(token) >= 32),
    title      text NOT NULL DEFAULT '',
    deck       text NOT NULL,
    created_by uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.idea_deck_shares ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON public.idea_deck_shares FROM anon, authenticated, service_role;
