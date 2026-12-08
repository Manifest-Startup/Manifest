-- Report and block (App Store Guideline 1.2 for user-generated content): a person can report a
-- reel, comment, conversation or idea, and block its author so that author's content no longer
-- reaches them. Author ids are opaque text because they may be Manifest user ids, Open Media
-- author ids or Open Media conversation ids. Additive: two tables. Backend-only (RLS on).

CREATE TABLE IF NOT EXISTS public.content_reports (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_user_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    kind             text NOT NULL CHECK (kind IN ('reel', 'comment', 'conversation', 'idea', 'user')),
    target_id        text NOT NULL CHECK (char_length(target_id) BETWEEN 1 AND 200),
    author_id        text CHECK (char_length(author_id) <= 200),
    reason           text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 1000),
    status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'actioned', 'dismissed')),
    created_at       timestamptz NOT NULL DEFAULT now(),
    resolved_at      timestamptz
);
CREATE INDEX IF NOT EXISTS content_reports_open_idx ON public.content_reports (status, created_at);

CREATE TABLE IF NOT EXISTS public.user_blocks (
    blocker_user_id uuid NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
    blocked_id      text NOT NULL CHECK (char_length(blocked_id) BETWEEN 1 AND 200),
    label           text NOT NULL DEFAULT '' CHECK (char_length(label) <= 200),
    created_at      timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (blocker_user_id, blocked_id)
);

ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON public.content_reports FROM anon, authenticated, service_role;
REVOKE ALL PRIVILEGES ON public.user_blocks FROM anon, authenticated, service_role;
