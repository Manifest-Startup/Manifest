import assert from "node:assert/strict";
import test from "node:test";
import {
  originFor,
  buildOriginRequest,
  isBackendPath,
  legacyFileUrl,
  requireOrigin,
  rewriteLocation,
  shellForRoute,
  ROUTE_SHELLS
} from "../src/edge.mjs";
import { existsSync, readFileSync, statSync } from "node:fs";

test("routes backend paths to origin and everything else to static assets", () => {
  for (const p of ["/graphql", "/graphql/", "/socket.io/?EIO=4", "/api/v1/ideas", "/auth/login",
    "/scim/v2/Users", "/trust", "/openapi.json", "/.well-known/api-catalog", "/agents.md",
    "/internal/openapi.json", "/ping", "/health", "/healthz", "/generated/pdfs/a/b.pdf",
    "/api/auth/open-media/start", "/api/auth/open-media/callback", "/api/auth/logout",
    "/api/webhooks/open-media"]) {
    assert.equal(isBackendPath(p.split("?")[0]), true, p);
  }
  for (const p of ["/", "/ideas/123", "/assets/index.js", "/apiary", "/authors", "/trusty", "/robots.txt",
    "/oauth/open-media-client.json", "/brand/open-media-mark-light.png", "/login", "/auth",
    "/auth/forgot-password", "/auth/reset-password"]) {
    assert.equal(isBackendPath(p), false, p);
  }
});

test("requires an https origin", () => {
  assert.throws(() => requireOrigin("http://x.onrender.com"), /HTTPS/);
  assert.throws(() => requireOrigin("nope"), /valid URL/);
  assert.equal(requireOrigin("https://x.onrender.com").host, "x.onrender.com");
});

test("maps legacy generated file URLs to public storage safely", () => {
  const base = "https://ref.supabase.co/storage/v1/object/public/";
  assert.equal(legacyFileUrl("/generated/pdfs/patents/u/spec.pdf", base),
    "https://ref.supabase.co/storage/v1/object/public/patents/u/spec.pdf");
  assert.equal(legacyFileUrl("/generated/pdfs/patents/u/spec.pdf", ""), null);
  assert.equal(legacyFileUrl("/generated/pdfs/onlybucket", base), null);
  assert.equal(legacyFileUrl("/generated/pdfs/a/../secret", base), null);
  assert.equal(legacyFileUrl("/api/x", base), null);
});

test("forwards to origin with trusted forwarding headers", async () => {
  const req = new Request("https://manifeststartup.com/graphql?x=1", {
    method: "POST",
    headers: { "x-forwarded-host": "evil", "x-forwarded-for": "6.6.6.6", "x-manifest-edge": "forged",
      "cf-connecting-ip": "203.0.113.9", cookie: "s=1" },
    body: "{}"
  });
  const out = buildOriginRequest(req, new URL("https://manifest-backend.onrender.com"), "edge-secret");
  assert.equal(out.url, "https://manifest-backend.onrender.com/graphql?x=1");
  assert.equal(out.headers.get("x-forwarded-host"), "manifeststartup.com");
  assert.equal(out.headers.get("x-forwarded-proto"), "https");
  assert.equal(out.headers.get("x-forwarded-for"), "203.0.113.9");
  assert.equal(out.headers.get("cookie"), "s=1");
  assert.equal(out.headers.get("x-manifest-edge"), "edge-secret");
  const unsigned = buildOriginRequest(new Request("https://manifeststartup.com/ping",
    { headers: { "x-manifest-edge": "forged" } }), new URL("https://o.example"));
  assert.equal(unsigned.headers.get("x-manifest-edge"), null);
  assert.equal(await out.text(), "{}");
});

test("Open Media sign-in redirects keep their target and the session cookie", () => {
  const origin = new URL("https://manifest-backend.onrender.com");
  const pub = new URL("https://manifeststartup.com/api/auth/open-media/callback?code=c&state=s");
  const headers = new Headers({ location: "/ideas?merged=2" });
  headers.append("set-cookie", "session_token=jwt; HttpOnly; Path=/; SameSite=lax");
  headers.append("set-cookie", 'manifest_om_signin=""; Path=/api/auth/open-media; Max-Age=0');
  const back = rewriteLocation(new Response(null, { status: 303, headers }), origin, pub);
  assert.equal(back.headers.get("location"), "https://manifeststartup.com/ideas?merged=2");
  assert.equal(back.headers.getSetCookie().length, 2);
  const out = rewriteLocation(new Response(null, { status: 303, headers: {
    location: "https://api.openmedia.site/authorize?client_id=x" } }), origin, pub);
  assert.equal(out.headers.get("location"), "https://api.openmedia.site/authorize?client_id=x");
});

test("rewrites origin redirects to the public host only", () => {
  const origin = new URL("https://manifest-backend.onrender.com");
  const pub = new URL("https://manifeststartup.com/auth/login");
  const r1 = rewriteLocation(new Response(null, { status: 302, headers: { location: "https://manifest-backend.onrender.com/app?a=1" } }), origin, pub);
  assert.equal(r1.headers.get("location"), "https://manifeststartup.com/app?a=1");
  const r2 = rewriteLocation(new Response(null, { status: 302, headers: { location: "https://accounts.google.com/o" } }), origin, pub);
  assert.equal(r2.headers.get("location"), "https://accounts.google.com/o");
});

test("live voice can be routed to its own origin; everything else stays on the backend", () => {
  const env = { BACKEND_ORIGIN: "https://api.example.com", VOICE_ORIGIN: "https://voice.example.com" };
  assert.equal(isBackendPath("/api/voice-agent/live"), true);
  assert.equal(originFor("/api/voice-agent/live", env), "https://voice.example.com");
  assert.equal(originFor("/api/voice-agent/live/status", env), "https://voice.example.com");
  assert.equal(originFor("/api/voice-agent/tts", env), "https://api.example.com");
  assert.equal(originFor("/api/voice-agent/live", { BACKEND_ORIGIN: "https://api.example.com" }), "https://api.example.com");
});

test("public routes get their own title, description, canonical and h1 in the shell (#6)", () => {
  const shell = readFileSync(new URL("../../../frontend/index.html", import.meta.url), "utf8");
  const about = shellForRoute(shell, "/about");
  assert.match(about, /<title>About Manifest<\/title>/); // never "About Manifest · Manifest"
  assert.match(about, /<link rel="canonical" href="https:\/\/manifeststartup.com\/about"/);
  assert.match(about, /<meta property="og:url" content="https:\/\/manifeststartup.com\/about"/);
  assert.match(about, /<h1>About Manifest<\/h1>/);
  assert.match(about, /<meta name="description" content="Manifest helps people explore ideas/);
  assert.equal((about.match(/<h1>/g) || []).length, 1);
  const pages = Object.keys(ROUTE_SHELLS).map((route) => shellForRoute(shell, route));
  assert.equal(new Set(pages).size, pages.length);
  assert.ok(pages.every((page) => page !== shell));
  assert.equal(shellForRoute(shell, "/"), shell);
  assert.match(shellForRoute(shell, "/ideas/abc"), /<meta name="robots" content="noindex" \/>/);
  // Aliases show their page's text and canonical URL, and are never noindex.
  assert.equal(shellForRoute(shell, "/home"), shell);
  assert.equal(shellForRoute(shell, "/auth"), shellForRoute(shell, "/login"));
  assert.match(shellForRoute(shell, "/auth"), /<link rel="canonical" href="https:\/\/manifeststartup.com\/login"/);
  assert.equal(shellForRoute(shell, "/shorts"), shellForRoute(shell, "/pitch-reels"));
});

test("serves security.txt from static assets and redirects /terms to the terms page", async () => {
  const { default: worker } = await import("../src/index.mjs");
  const seen = [];
  const env = {
    BACKEND_ORIGIN: "https://backend.example.com",
    ASSETS: {
      fetch: async (req) => {
        seen.push(new URL(req.url).pathname);
        return new Response("Contact: mailto:security@manifeststartup.com\n", { status: 200 });
      }
    }
  };
  const ctx = { waitUntil() {}, passThroughOnException() {} };

  const sec = await worker.fetch(new Request("https://manifeststartup.com/.well-known/security.txt"), env, ctx);
  assert.equal(sec.status, 200);
  assert.match(sec.headers.get("content-type"), /^text\/plain/);
  assert.match(await sec.text(), /^Contact: /);
  assert.deepEqual(seen, ["/.well-known/security.txt"]);

  const terms = await worker.fetch(new Request("https://manifeststartup.com/terms"), env, ctx);
  assert.equal(terms.status, 301);
  assert.equal(terms.headers.get("location"), "https://manifeststartup.com/legal/terms");
});

test("serves the OpenAI apps challenge token as plain text, and 404 until it is set", async () => {
  const { default: worker } = await import("../src/index.mjs");
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const url = "https://manifeststartup.com/.well-known/openai-apps-challenge";

  const unset = await worker.fetch(new Request(url), { BACKEND_ORIGIN: "https://backend.example.com" }, ctx);
  assert.equal(unset.status, 404);

  const env = { BACKEND_ORIGIN: "https://backend.example.com", OPENAI_APPS_CHALLENGE_TOKEN: " tok_123\n" };
  const set = await worker.fetch(new Request(url), env, ctx);
  assert.equal(set.status, 200);
  assert.match(set.headers.get("content-type"), /^text\/plain/);
  assert.equal(await set.text(), "tok_123");
});

test("/chatgpt/mcp serves the ChatGPT edition of the MCP server", async () => {
  // Cloudflare only runs the Worker for listed paths; others get the static 404 page.
  const wrangler = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const runWorkerFirst = JSON.parse(wrangler).assets.run_worker_first;
  for (const path of ["/mcp", "/chatgpt/mcp", "/docs/mcp"]) assert.ok(runWorkerFirst.includes(path), path);
  const { default: worker } = await import("../src/index.mjs");
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const env = { BACKEND_ORIGIN: "https://backend.example.com" };
  const info = await worker.fetch(new Request("https://manifeststartup.com/chatgpt/mcp"), env, ctx);
  assert.equal((await info.json()).endpoint, "/chatgpt/mcp");
  const challenge = await worker.fetch(
    new Request("https://manifeststartup.com/chatgpt/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
    }),
    env,
    ctx,
  );
  assert.equal(challenge.status, 401);
  assert.match(challenge.headers.get("www-authenticate"), /oauth-protected-resource\/chatgpt\/mcp"/);
});

test("every page in the app opens directly, not only by clicking inside the app", async () => {
  const { default: worker } = await import("../src/index.mjs");
  const appRoutes = readFileSync(new URL("../../../frontend/src/App.tsx", import.meta.url), "utf8");
  const paths = [...appRoutes.matchAll(/<Route path="(\/[^"]*)"/g)].map((m) => m[1]).filter((p) => !p.includes(":"));
  assert.ok(paths.includes("/download"));
  const env = {
    BACKEND_ORIGIN: "https://backend.example.com",
    ASSETS: {
      // Serve "/" (the app shell) and real files from frontend/public, like Workers Static Assets.
      fetch: async (req) => {
        const pathname = new URL(req.url).pathname;
        const file = new URL(`../../../frontend/public${pathname}`, import.meta.url);
        if (pathname === "/" || (existsSync(file) && statSync(file).isFile())) {
          return new Response("<!doctype html><html><head><title>Manifest</title></head><body></body></html>", { headers: { "content-type": "text/html" } });
        }
        return new Response("not found", { status: 404 });
      }
    }
  };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  // Cloudflare runs the Worker only for paths in run_worker_first; others get the static 404 page.
  const wrangler = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const runWorkerFirst = JSON.parse(wrangler).assets.run_worker_first;
  const reachesWorker = (path) =>
    runWorkerFirst.some((rule) => rule === path || (rule.endsWith("/*") && path.startsWith(rule.slice(0, -1))));
  for (const path of paths) {
    const file = new URL(`../../../frontend/public${path}`, import.meta.url);
    const isStaticFile = existsSync(file) && statSync(file).isFile();
    assert.ok(isStaticFile || reachesWorker(path), `${path} is a page in App.tsx but missing from run_worker_first in wrangler.jsonc`);
    const response = await worker.fetch(new Request(`https://manifeststartup.com${path}`), env, ctx);
    assert.notEqual(response.status, 404, `${path} is a page in App.tsx but the Worker answers 404`);
  }
});

test("a missing file is never cached, even though /assets/* is cached for a year", async () => {
  const wrangler = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "");
  assert.equal(JSON.parse(wrangler).assets.not_found_handling, "none", "missing files must reach the Worker");
  const { default: worker } = await import("../src/index.mjs");
  const yearLong = { "cache-control": "public, max-age=31536000, immutable" };
  const env = {
    BACKEND_ORIGIN: "https://backend.example.com",
    ASSETS: {
      fetch: async (req) => new URL(req.url).pathname === "/assets/here.js"
        ? new Response("export {}", { headers: yearLong })
        : new Response(null, { status: 404, headers: yearLong })
    }
  };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const get = (path) => worker.fetch(new Request(`https://manifeststartup.com${path}`), env, ctx);
  for (const path of ["/assets/gone.js", "/assets/gone.css", "/assets/gone", "/no-such-page"]) {
    const missing = await get(path);
    assert.equal(missing.status, 404, path);
    assert.equal(missing.headers.get("cache-control"), "no-store", path);
  }
  assert.equal((await get("/assets/here.js")).headers.get("cache-control"), yearLong["cache-control"]);
});

test("adds security headers to edge-served pages without overriding the backend's", async () => {
  const { withSecurityHeaders, EDGE_SECURITY_HEADERS } = await import("../src/edge.mjs");
  const page = withSecurityHeaders(new Response("<!doctype html>", { headers: { "content-type": "text/html" } }));
  for (const [name, value] of Object.entries(EDGE_SECURITY_HEADERS)) assert.equal(page.headers.get(name), value, name);
  assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);

  const strict = "default-src 'self'; frame-ancestors 'none'";
  const api = withSecurityHeaders(new Response("{}", { headers: { "content-security-policy": strict } }));
  assert.equal(api.headers.get("content-security-policy"), strict);
  assert.equal(api.headers.get("x-frame-options"), "DENY");
});

test("backend container: switched by BACKEND_TARGET, canary only with the edge secret", async () => {
  const { useBackendContainer, CANARY_HEADER } = await import("../src/edge.mjs");
  const binding = {};
  const req = (headers = {}) => new Request("https://manifeststartup.com/graphql", { headers });
  assert.equal(useBackendContainer({ BACKEND_TARGET: "container", BACKEND_CONTAINER: binding }, req()), true);
  assert.equal(useBackendContainer({ BACKEND_TARGET: "container" }, req()), false, "no binding, no container");
  const render = { BACKEND_TARGET: "render", BACKEND_CONTAINER: binding, EDGE_SHARED_SECRET: "s3cret" };
  assert.equal(useBackendContainer(render, req()), false);
  assert.equal(useBackendContainer(render, req({ [CANARY_HEADER]: "wrong" })), false);
  assert.equal(useBackendContainer(render, req({ [CANARY_HEADER]: "s3cret" })), true);
  assert.equal(useBackendContainer({ ...render, EDGE_SHARED_SECRET: "" }, req({ [CANARY_HEADER]: "" })), false);
  const forwarded = buildOriginRequest(req({ [CANARY_HEADER]: "s3cret" }), new URL("http://backend.internal"), "s3cret");
  assert.equal(forwarded.headers.get(CANARY_HEADER), null, "the canary header never reaches the backend");
});

test("backend container: BACKEND_ENV becomes the container environment", async () => {
  const { backendEnv } = await import("../src/edge.mjs");
  assert.deepEqual(backendEnv('{"DATABASE_URL":"postgres://x","WEB_CONCURRENCY":1,"EMPTY":null,"PORT":"10000"}'), {
    DATABASE_URL: "postgres://x",
    WEB_CONCURRENCY: "1",
    PORT: "8000"
  });
  assert.throws(() => backendEnv("not json"), /BACKEND_ENV/);
  assert.throws(() => backendEnv("[1]"), /BACKEND_ENV/);
});

test("backend container: backend paths go to the container with the edge secret, rollback is one variable", async () => {
  const { default: worker } = await import("../src/index.mjs");
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const sent = [];
  const BACKEND_CONTAINER = {
    getByName: (name) => ({
      fetch: async (r) => {
        sent.push({ name, url: r.url, edge: r.headers.get("x-manifest-edge") });
        return new Response("{}", { status: 302, headers: { location: "http://backend.internal/account" } });
      }
    })
  };
  const env = { BACKEND_TARGET: "container", BACKEND_CONTAINER, BACKEND_ORIGIN: "https://backend.example.com", EDGE_SHARED_SECRET: "s3cret" };
  const res = await worker.fetch(new Request("https://manifeststartup.com/api/auth/logout?next=1"), env, ctx);
  assert.deepEqual(sent, [{ name: "main", url: "http://backend.internal/api/auth/logout?next=1", edge: "s3cret" }]);
  assert.equal(res.headers.get("location"), "https://manifeststartup.com/account");

  const originalFetch = globalThis.fetch;
  const viaOrigin = [];
  globalThis.fetch = async (r) => {
    viaOrigin.push(new URL(r.url).host);
    return new Response("ok");
  };
  try {
    await worker.fetch(new Request("https://manifeststartup.com/graphql"), { ...env, BACKEND_TARGET: "render" }, ctx);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.deepEqual(viaOrigin, ["backend.example.com"]);
  assert.equal(sent.length, 1);
});
