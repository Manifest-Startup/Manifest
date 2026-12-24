// Pure request-routing helpers for the Manifest edge Worker (unit-tested).

export const BACKEND_PREFIXES = [
  "/graphql",
  "/socket.io/",
  "/api/",
  "/auth/",
  "/scim/",
  "/generated/",
  "/trust",
  "/ping",
  "/health",
  "/healthz",
  "/.well-known/",
  "/openapi.json",
  "/agents.md",
  "/AGENTS.md",
  "/pricing.md",
  "/internal/"
];

// Agent-discovery documents served by the backend (app/routes/agent_discovery_routes.py).
const EXACT = new Set([
  "/graphql", "/trust", "/ping", "/health", "/healthz", "/openapi.json",
  "/agents.md", "/AGENTS.md", "/pricing.md", "/index.md",
  "/about.md", "/contact.md", "/docs.md", "/docs/api.md", "/privacy.md",
  "/legal/privacy.md", "/legal/terms.md"
]);
const LEGACY_FILES_PREFIX = "/generated/pdfs/";
const SPA_AUTH_PATHS = new Set(["/auth/forgot-password", "/auth/reset-password"]);

export function isBackendPath(pathname) {
  if (SPA_AUTH_PATHS.has(pathname)) return false;
  if (EXACT.has(pathname)) return true;
  return BACKEND_PREFIXES.some((p) => p.endsWith("/") && pathname.startsWith(p)) ||
    pathname.startsWith("/graphql/");
}

// Live voice can run as its own service (same image, see render.yaml); unset = the backend.
export const VOICE_PATH_PREFIX = "/api/voice-agent/live";

export function originFor(pathname, env) {
  if (env.VOICE_ORIGIN && pathname.startsWith(VOICE_PATH_PREFIX)) return env.VOICE_ORIGIN;
  return env.BACKEND_ORIGIN;
}

// The backend can run as a Cloudflare Container (src/backend-container.mjs) instead of
// at BACKEND_ORIGIN: BACKEND_TARGET="container" switches, anything else is BACKEND_ORIGIN.
export const BACKEND_PORT = 8000;
export const BACKEND_INSTANCE = "main";
// Internal address for requests the Worker sends to the container (never public).
export const CONTAINER_ORIGIN = new URL("http://backend.internal");

/** Parse the BACKEND_ENV secret into the container's environment. */
export function backendEnv(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw || "{}");
  } catch {
    throw new Error("BACKEND_ENV must be a JSON object of environment variables");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("BACKEND_ENV must be a JSON object of environment variables");
  }
  const env = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (value === null || value === undefined) continue;
    env[key] = String(value);
  }
  env.PORT = String(BACKEND_PORT);
  return env;
}

export const CANARY_HEADER = "x-manifest-backend-canary";

/** Container when switched on, or for a canary request that carries the edge secret. */
export function useBackendContainer(env, request) {
  if (!env.BACKEND_CONTAINER) return false;
  if (env.BACKEND_TARGET === "container") return true;
  const canary = request?.headers.get(CANARY_HEADER);
  return Boolean(canary && env.EDGE_SHARED_SECRET && canary === env.EDGE_SHARED_SECRET);
}

export function backendStub(env) {
  return env.BACKEND_CONTAINER.getByName(BACKEND_INSTANCE);
}

export function requireOrigin(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("BACKEND_ORIGIN must be a valid URL");
  }
  if (url.protocol !== "https:") throw new Error("BACKEND_ORIGIN must use HTTPS");
  return url;
}

/** Map a legacy /generated/pdfs/<bucket>/<object> URL to durable public storage. */
export function legacyFileUrl(pathname, filesPublicBase) {
  if (!filesPublicBase || !pathname.startsWith(LEGACY_FILES_PREFIX)) return null;
  const rest = pathname.slice(LEGACY_FILES_PREFIX.length);
  const parts = rest.split("/");
  if (parts.length < 2 || parts.some((p) => p === "" || p === "." || p === "..")) return null;
  return `${filesPublicBase.replace(/\/+$/, "")}/${rest}`;
}

/** Build the request forwarded to the backend origin. */
export function buildOriginRequest(request, originUrl, edgeSecret = "") {
  const incoming = new URL(request.url);
  const target = new URL(incoming.pathname + incoming.search, originUrl);
  const headers = new Headers(request.headers);
  for (const name of ["forwarded", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto",
    "x-forwarded-port", "x-real-ip", "x-manifest-edge", CANARY_HEADER]) {
    headers.delete(name);
  }
  headers.set("x-forwarded-host", incoming.host);
  headers.set("x-forwarded-proto", incoming.protocol.slice(0, -1));
  const clientIp = request.headers.get("cf-connecting-ip");
  if (clientIp) headers.set("x-forwarded-for", clientIp);
  headers.delete("host");
  if (edgeSecret) headers.set("x-manifest-edge", edgeSecret);
  return new Request(target, {
    method: request.method,
    headers,
    body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
    redirect: "manual",
    duplex: "half" // required by Node for streamed bodies; ignored by Workers
  });
}

/** Rewrite absolute redirects that point at the origin host back to the public host. */
export function rewriteLocation(response, originUrl, publicUrl) {
  const location = response.headers.get("location");
  if (!location) return response;
  let loc;
  try {
    loc = new URL(location, originUrl);
  } catch {
    return response;
  }
  if (loc.host !== originUrl.host) return response;
  loc.protocol = publicUrl.protocol;
  loc.host = publicUrl.host;
  const rewritten = new Response(response.body, response);
  rewritten.headers.set("location", loc.toString());
  return rewritten;
}

// Each public route gets its own title, description, canonical URL and first heading in the
// pre-hydration shell, so crawlers, link previews and screen readers see the page they asked
// for instead of the home page (issue #6). Signed-in app routes are marked noindex.
const SITE = "https://manifeststartup.com";
export const ROUTE_SHELLS = {
  "/about": ["About Manifest", "Manifest helps people explore ideas before committing to them, and connects ideas with the people who can build and back them."],
  "/contact": ["Contact Manifest", "How to reach the Manifest team with product and general questions."],
  "/docs": ["Manifest documentation", "The user guide, the REST and GraphQL API, the MCP server and the agent plugin."],
  "/docs/guide": ["Manifest user guide", "How to explore an idea in Manifest: similar ideas and competitors, first drafts, collaborators and next steps."],
  "/legal/terms": ["Manifest Terms of Service", "The terms that apply when you use Manifest."],
  "/legal/privacy": ["Manifest Privacy Policy", "What Manifest collects, why, how long it keeps it and how to exercise your rights."],
  "/privacy": ["Manifest privacy", "Your privacy controls, consent and data requests in Manifest."],
  "/pricing": ["Pricing", "Manifest is free to use: AI drafts run on your own OpenAI key with no markup. API tiers and rate limits for the public REST API."],
  "/docs/api": ["Manifest API reference", "The Manifest REST and GraphQL API, API keys, the MCP server and the agent plugin."],
  "/developers": ["Build with Manifest", "API keys, the REST and GraphQL API, the MCP server and the agent plugin for building on Manifest."],
  "/research": ["Idea research survey", "Tell us how you take an idea forward; it shapes what Manifest builds next."],
  "/feedback/survey": ["Manifest product feedback", "Tell the Manifest team what works and what doesn't."],
  "/company": ["Anyfound, Inc.", "Anyfound, Inc. is the parent company of Manifest. Our mission is to make bringing an idea to life almost as easy as having one."],
  "/learn-more": ["How Manifest works", "You don't need to become an entrepreneur to be an innovator. Explore an idea, see what exists, and decide what to do next."],
  "/start": ["Set up Manifest with your AI", "Copy one prompt into ChatGPT, Claude, Codex or Cursor and it sets up the Manifest app or plugin for you, asking only for what you have to do yourself."],
  "/download": ["Download the Manifest app", "Install Manifest on Mac, Windows, Linux or Android, or join the iPhone beta. It's the same Manifest as the website, in its own window."],
  "/pitch-reels": ["Pitch shorts on Manifest", "Short video pitches for ideas shared on Manifest."],
  "/discover": ["Discover ideas on Manifest", "Ideas and pitch shorts people have chosen to share on Manifest."],
  "/login": ["Sign in to Manifest", "Sign in to Manifest with Open Media to keep exploring your ideas."],
  "/signup": ["Create your Manifest account", "Start with a thought. See where it takes you."],
};
const PRIVATE_SHELL_ROUTES = /^\/(ideas|account|messages|portfolio|admin|deck)(\/|$)/;

function escapeHtml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Routes that show the same page as another: they take that page's text and canonical URL,
// as the backend shells do, so search engines see one page.
const CANONICAL_ALIASES = {
  "/home": "/",
  "/auth": "/login",
  "/pitch-shorts": "/pitch-reels",
  "/shorts": "/pitch-reels",
};

export function shellForRoute(html, requestedPath) {
  const pathname = CANONICAL_ALIASES[requestedPath] ?? requestedPath;
  const meta = ROUTE_SHELLS[pathname];
  if (!meta) {
    if (!PRIVATE_SHELL_ROUTES.test(pathname)) return html;
    return html.replace("</head>", '    <meta name="robots" content="noindex" />\n  </head>');
  }
  const [title, description] = meta.map(escapeHtml);
  const url = `${SITE}${pathname}`;
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${/\bManifest\b/.test(title) ? title : `${title} · Manifest`}</title>`)
    .replace(/(<meta name="description" content=")[^"]*/, `$1${description}`)
    .replace(/(<meta property="og:title" content=")[^"]*/, `$1${title}`)
    .replace(/(<meta property="og:description" content=")[^"]*/, `$1${description}`)
    .replace(/(<meta property="og:url" content=")[^"]*/, `$1${url}`)
    .replace(/(<link rel="canonical" href=")[^"]*/, `$1${url}`)
    .replace(
      /(<main id="manifest-static-shell"[^>]*>\s*)<h1>[^<]*<\/h1>\s*<p>[^<]*<\/p>/,
      `$1<h1>${title}</h1>\n        <p>${description}</p>`
    );
}

// Security headers for everything the edge serves itself (static pages, the SPA,
// assets). Backend responses already carry their own (app/security/security_headers.py,
// including a nonce CSP); a header that is already present is never overwritten.
// The CSP here is the part that cannot break the SPA: no framing (clickjacking), no
// plugins, no <base> hijacking. Keep the Permissions-Policy in step with the backend.
export const EDGE_SECURITY_HEADERS = Object.freeze({
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Content-Security-Policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
  "Permissions-Policy": [
    "accelerometer=()", "autoplay=(self)", "camera=(self)", "clipboard-read=(self)",
    "clipboard-write=(self)", "display-capture=()", "encrypted-media=(self)", "fullscreen=(self)",
    "geolocation=()", "gyroscope=()", "magnetometer=()", "microphone=(self)", "midi=()",
    "payment=()", "picture-in-picture=(self)", "publickey-credentials-get=(self)",
    "screen-wake-lock=()", "sync-xhr=()", "usb=()", "xr-spatial-tracking=()"
  ].join(", ")
});

export function withSecurityHeaders(response) {
  if (!response || response.status === 101 || response.webSocket) return response;
  const missing = Object.entries(EDGE_SECURITY_HEADERS).filter(([name]) => !response.headers.has(name));
  if (!missing.length) return response;
  const secured = new Response(response.body, response);
  for (const [name, value] of missing) secured.headers.set(name, value);
  return secured;
}
