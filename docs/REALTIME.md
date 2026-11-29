# Live updates (GraphQL subscriptions)

Open apps learn that something changed without polling: one WebSocket per tab carries short
**hints** ("your goals changed"), and the app refetches what it shows. Polling stays as the
fallback, so nothing breaks when WebSockets are blocked, refused or switched off.
Part of the performance roadmap, issue #102 (stage 7).

## Protocol

- **Endpoint:** `/graphql`, the same path as queries and mutations. Browsers use
  `wss://manifeststartup.com/graphql`; the edge Worker forwards the upgrade to the backend
  like any other `/graphql` request (`deploy/cloudflare/tests/live-updates.test.mjs`).
- **Subprotocol:** `graphql-transport-ws` (the [graphql-ws](https://github.com/enisdenjo/graphql-ws)
  protocol). The legacy `graphql-ws` (subscriptions-transport-ws) protocol is not offered.
- **Operation:** one subscription.

```graphql
subscription LiveUpdates {
  liveUpdates { kind ideaId goalId jobId conversationId reelId }
}
```

The first event is always `kind: "ready"`: the subscription is live, so refetch once to catch
up on anything missed while disconnected. Every later event names what changed and carries ids
only, never content.

| `kind` | Published when | Ids |
| --- | --- | --- |
| `messages` | An Open Media webhook reports `message.created` / `conversation.read` for the person (sender or recipient); the person sends, replies or marks read from another tab | `conversationId` |
| `goals` | Any goal or step change: every write to the goal timeline (`goal_events`, `app/services/goals/store.record_event`) | `goalId` |
| `documents` | Generated documents are saved on an idea (`document_generation._update_idea_documents`) | `ideaId` |
| `generation` | A durable generation job finishes, successfully or not (`generation_worker.process_once`) | `jobId`, `ideaId` |
| `pitchReels` | A pitch reel video job ends (ready, failed or waiting for Open Media) | `reelId` |

Limits: 4 subscriptions per socket, 8 per person and 500 per process (more are refused and those
apps poll); the client must send `connection_init` within 10 seconds; the client pings every
25 seconds to stay under proxy idle timeouts.

## Authentication

The socket is authenticated once, at `connection_init`, with the same rules as live voice
(`app/security/websocket_auth.py`, shared by both):

- **Browsers** send the `session_token` cookie. Because WebSockets skip CORS, a cookie session is
  accepted only when `Origin` is this host, a configured frontend origin (`FRONTEND_ORIGINS`,
  `APP_BASE_URL`) or localhost outside production. This is the CSRF defence for sockets: the
  page that opens the socket must be Manifest.
- **CLI and agents** send `Authorization: Bearer <session token>`, which another site cannot
  attach, so no Origin is needed.
- The session itself is checked by `get_current_user_id_optional` (expiry, idle timeout,
  revocation), off the event loop.

Anonymous sockets and cookie sockets from another origin are closed with **4403**. The person is
kept in the connection context; the default-deny auth extension also refuses any `Subscription`
field without it. Guest sessions (bearer token in `localStorage`) are not sent by browsers on a
WebSocket, so guests stay on polling.

## Delivery

`app/services/shared/live_updates.py` is a per-person pub/sub:

- **In-process by default.** With `WEB_CONCURRENCY=1` (Render free tier) and the in-process
  generation worker, every publisher and subscriber share one process, so nothing else is
  needed. Cost: one small queue per open tab; publishing is a dictionary lookup.
- **Redis when `REDIS_URL` is set and reachable.** Events go through one channel
  (`manifest:live-updates`) and a daemon thread in each process fans them out, so several web
  workers (or a separate worker service) reach every tab.
- Open Media webhooks name people by their Open Media user id; a socket subscribes to both its
  Manifest id and its linked Open Media id (looked up once per connection).
- Publishing never raises and never blocks. Each subscriber has a 32-event queue; a slow tab
  drops hints rather than holding memory (the next hint or the fallback poll catches up).

## Client and fallback

- `frontend/src/features/core/apollo/client.ts` splits on operation type: subscriptions go to a
  WebSocket link, everything else over HTTP as before. The `graphql-ws` client
  (`apollo/liveSocket.ts`, pinned `graphql-ws@6.4.2`, MIT) loads the first time something
  subscribes, so it is not in the boot bundle.
- `features/core/live/useLiveUpdates.ts` keeps **one** shared subscription per app for every
  listening component, debounces bursts (300 ms) and reports whether live is up.
- `livePollInterval(live, normalMs)` gives each surface its normal poll while live is down and a
  10-minute safety poll while live is up. The socket counts as down until `ready` arrives and
  again whenever it closes; graphql-ws reconnects (5 tries) and resubscribes, and each new
  `ready` triggers a catch-up refetch. After a refusal (4403, 4406) or exhausted retries the app
  tries again after 1 minute, backing off to 15 minutes.

| Surface | Live kind | Poll while down | Poll while live |
| --- | --- | --- | --- |
| Unread badge (web and iOS shells) | `messages` | 2 min | 10 min |
| Messages list and open thread | `messages` (plus Open Media Realtime) | 5 min | 10 min |
| Goals panel | `goals` | 30 s | 10 min |
| Pitch Shorts while a visible reel is processing | `pitchReels` | 8 s | 60 s |

Unchanged (low value or no publisher yet): collaboration invitations (30 s), billing (30 s) and
admin cost (60 s) dashboards.

## Operations

- **Rollback / kill switch:** set `LIVE_UPDATES_ENABLED=false` on the backend and restart. The
  server stops offering the WebSocket subprotocol (sockets close with 4406), `publish` becomes a
  no-op and every app keeps polling at its normal interval. No frontend deploy is needed.
- **Scaling past one worker:** set `REDIS_URL` (already used by the shared cache) before raising
  `WEB_CONCURRENCY`; without it, a hint published in one worker does not reach tabs connected to
  another, and those tabs rely on the 10-minute safety poll.
- **Messages depend on the Open Media webhook** (`OPEN_MEDIA_WEBHOOK_SECRET`). Without it,
  messages from other people produce no hint and the badge refreshes on its safety poll.
- Local development: the Vite dev server proxies `/graphql` WebSockets to the backend
  (`vite.config.ts`, `ws: true`).
