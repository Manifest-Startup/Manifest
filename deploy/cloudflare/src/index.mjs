import {
  backendStub,
  buildOriginRequest,
  CONTAINER_ORIGIN,
  originFor,
  isBackendPath,
  legacyFileUrl,
  requireOrigin,
  rewriteLocation,
  shellForRoute,
  useBackendContainer,
  VOICE_PATH_PREFIX,
  withSecurityHeaders
} from "./edge.mjs";
import { handleManifestMcpRequest } from "./mcp.mjs";
import { handleManifestDocsMcpRequest } from "./mcp-docs.mjs";
import { recordOraRequest } from "./ora-reporting.mjs";

export { BackendContainer } from "./backend-container.mjs";

async function proxyToOrigin(request, env) {
  const { pathname } = new URL(request.url);
  const separateVoice = env.VOICE_ORIGIN && pathname.startsWith(VOICE_PATH_PREFIX);
  if (useBackendContainer(env, request) && !separateVoice) {
    const response = await backendStub(env).fetch(buildOriginRequest(request, CONTAINER_ORIGIN, env.EDGE_SHARED_SECRET));
    if (response.status === 101) return response;
    return rewriteLocation(response, CONTAINER_ORIGIN, new URL(request.url));
  }
  const origin = requireOrigin(originFor(pathname, env));
  const response = await fetch(buildOriginRequest(request, origin, env.EDGE_SHARED_SECRET));
  if (response.status === 101) return response; // WebSocket upgrade (GraphQL subscriptions, live voice)
  return rewriteLocation(response, origin, new URL(request.url));
}

async function serveLegacyFile(request, env, ctx) {
  const target = legacyFileUrl(new URL(request.url).pathname, env.FILES_PUBLIC_BASE);
  if (!target || !["GET", "HEAD"].includes(request.method)) return null;
  const cache = caches.default;
  const cached = await cache.match(request);
  if (cached) return cached;
  const upstream = await fetch(target, { method: request.method });
  if (!upstream.ok) return null; // fall back to the backend copy
  const response = new Response(upstream.body, upstream);
  response.headers.set("cache-control", "public, max-age=86400");
  if (request.method === "GET") ctx.waitUntil(cache.put(request, response.clone()));
  return response;
}

async function handleRequest(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (request.method === "GET" && pathname === "/__ora/status") {
      return Response.json(
        { reporting: Boolean(env.ORA_INGEST_KEY), domainId: env.ORA_DOMAIN_ID || null },
        { headers: { "cache-control": "no-store" } }
      );
    }
    if (pathname === "/docs/mcp") {
      return handleManifestDocsMcpRequest(request, (documentRequest) => proxyToOrigin(documentRequest, env));
    }
    if (pathname === "/mcp") {
      return handleManifestMcpRequest(request, (apiRequest) => proxyToOrigin(apiRequest, env));
    }
    if (pathname === "/chatgpt/mcp") {
      return handleManifestMcpRequest(request, (apiRequest) => proxyToOrigin(apiRequest, env), { edition: "chatgpt" });
    }
    const userAgent = request.headers.get("user-agent") || "";
    const wantsMarkdown = (request.headers.get("accept") || "").includes("text/markdown");
    const isAgentBrowser = /ChatGPT-User|Claude-User|Perplexity-User/i.test(userAgent);
    if (pathname === "/.well-known/openai-apps-challenge") {
      // ChatGPT plugin directory domain check: the exact token from the OpenAI dashboard,
      // as plain text. Set it with `wrangler secret put OPENAI_APPS_CHALLENGE_TOKEN`.
      const token = (env.OPENAI_APPS_CHALLENGE_TOKEN || "").trim();
      return new Response(token || "Not found", {
        status: token ? 200 : 404,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
      });
    }
    if (pathname === "/.well-known/agent-skills/index.json") {
      return env.ASSETS.fetch(request);
    }
    if (pathname === "/.well-known/mcp/server-card.json") {
      return env.ASSETS.fetch(request);
    }
    if (pathname === "/.well-known/mcp/docs-server-card.json") {
      return env.ASSETS.fetch(request);
    }
    if (pathname === "/terms") {
      return Response.redirect(new URL("/legal/terms", request.url).toString(), 301);
    }
    if (pathname === "/.well-known/security.txt") {
      const asset = await env.ASSETS.fetch(new Request(new URL("/.well-known/security.txt", request.url), request));
      if (!asset.ok) return asset;
      const headers = new Headers(asset.headers);
      headers.set("Content-Type", "text/plain; charset=utf-8");
      return new Response(asset.body, { status: asset.status, headers });
    }
    if (pathname === "/auth.md") {
      return env.ASSETS.fetch(request);
    }
    if (pathname === "/api/llms.txt") {
      return env.ASSETS.fetch(request);
    }
    if (pathname === "/schema-map.xml" || pathname === "/structured-data.jsonl") {
      const asset = await env.ASSETS.fetch(request);
      if (!asset.ok) return asset;
      const headers = new Headers(asset.headers);
      headers.set(
        "Content-Type",
        pathname === "/schema-map.xml" ? "application/xml; charset=utf-8" : "application/x-jsonlines; charset=utf-8"
      );
      return new Response(asset.body, { status: asset.status, headers });
    }
    if (pathname === "/" && request.method === "GET" && (wantsMarkdown || isAgentBrowser)) {
      const markdownRequest = new Request(new URL("/index.md", request.url), request);
      const markdownResponse = await proxyToOrigin(markdownRequest, env);
      const headers = new Headers(markdownResponse.headers);
      headers.set("Content-Type", "text/markdown; charset=utf-8");
      headers.set("Vary", "Accept, User-Agent");
      return new Response(markdownResponse.body, { status: markdownResponse.status, headers });
    }
    if (!isBackendPath(pathname)) {
      const knownSpaRoutes = new Set([
        "/", "/home", "/research", "/feedback/survey", "/ideas", "/ideas/qualify",
        "/account", "/account/billing", "/admin/cost", "/login", "/signup", "/auth",
        "/auth/forgot-password", "/auth/reset-password", "/learn-more", "/company", "/download", "/start", "/messages", "/notes",
        "/pitch-reels", "/shorts", "/discover", "/pitch-shorts", "/portfolio", "/docs",
        "/docs/guide", "/docs/api", "/pricing", "/legal/terms", "/legal/privacy", "/about", "/contact",
        "/privacy", "/developers"
      ]);
      const isIdeaRoute = /^\/ideas\/[^/]+(?:\/[^/]+)?$/.test(pathname);
      const isMessageRoute = /^\/messages\/[^/]+$/.test(pathname);
      const isDeckRoute = /^\/deck\/[^/]+$/.test(pathname);
      const hasAssetExtension = /\.[a-zA-Z0-9]{1,10}$/.test(pathname);
      let response;
      if (knownSpaRoutes.has(pathname) || isIdeaRoute || isMessageRoute || isDeckRoute) {
        response = await env.ASSETS.fetch(new Request(new URL("/", request.url), request));
        if (pathname !== "/" && response.ok && (response.headers.get("content-type") || "").includes("text/html")) {
          const headers = new Headers(response.headers);
          headers.delete("content-length");
          headers.delete("etag");
          return new Response(shellForRoute(await response.text(), pathname), { status: response.status, headers });
        }
      } else {
        response = await env.ASSETS.fetch(request);
        if (response.status === 404 && hasAssetExtension) {
          // Never let a browser keep "missing": mid-deploy the file may exist a moment later.
          return new Response("Not found", {
            status: 404,
            headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }
          });
        }
        if (response.status === 404) {
          const wantsMarkdown = (request.headers.get("accept") || "").includes("text/markdown");
          const content = wantsMarkdown
            ? `# Page not found\n\nThere is no page at \`${pathname}\` on manifeststartup.com.\n\n- [Home](/)\n- [Documentation](/docs)\n- [API reference](/docs/api)\n`
            : `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex"><title>Page not found · Manifest</title><h1>Page not found</h1><p>There is no page at this address on Manifest.</p><p><a href="/">Home</a> · <a href="/docs">Documentation</a></p></html>`;
          return new Response(content, {
            status: 404,
            headers: {
              "Content-Type": wantsMarkdown ? "text/markdown; charset=utf-8" : "text/html; charset=utf-8",
              "Cache-Control": "no-store",
              "Vary": "Accept"
            }
          });
        }
      }
      if (pathname === "/index.md" && response.ok) {
        const headers = new Headers(response.headers);
        headers.set("Content-Type", "text/markdown; charset=utf-8");
        headers.set("Vary", "Accept, User-Agent");
        return new Response(response.body, { status: response.status, headers });
      }
      if (pathname === "/" && response.ok) {
        const headers = new Headers(response.headers);
        headers.append("Link", '</llms.txt>; rel="describedby"; type="text/plain"');
        headers.append("Link", '</index.md>; rel="alternate"; type="text/markdown"');
        headers.append("Link", '</openapi.json>; rel="service-desc"; type="application/vnd.oai.openapi+json;version=3.1"');
        headers.append("Link", '</.well-known/api-catalog>; rel="api-catalog"');
        headers.append("Link", '</.well-known/ard.json>; rel="ard"; type="application/json"');
        headers.append("Link", '</sitemap.xml>; rel="sitemap"; type="application/xml"');
        headers.set("Vary", "Accept, User-Agent");
        return new Response(response.body, { status: response.status, headers });
      }
      return response;
    }
    try {
      const file = await serveLegacyFile(request, env, ctx);
      if (file) return file;
      return await proxyToOrigin(request, env);
    } catch (error) {
      console.error("Manifest edge proxy error", error);
      return Response.json({ error: "Service temporarily unavailable" }, { status: 503 });
    }
}

export default {
  async fetch(request, env, ctx) {
    const startedAt = Date.now();
    let response;
    try {
      response = withSecurityHeaders(await handleRequest(request, env, ctx));
    } catch (error) {
      console.error("Manifest edge proxy error", error);
      response = Response.json({ error: "Service temporarily unavailable" }, { status: 503 });
    }
    ctx.waitUntil(recordOraRequest(request, response, env, ctx, startedAt).catch((error) => {
      console.warn(`[ora] event recording failed: ${error}`);
    }));
    return response;
  },

  // Every 10 minutes: keeps the backend warm (the container's inactivity timeout is longer).
  async scheduled(_event, env, ctx) {
    const ping = useBackendContainer(env)
      ? backendStub(env).fetch(new Request(new URL("/ping", CONTAINER_ORIGIN), { headers: { "user-agent": "manifest-edge-keepalive" } }))
      : fetch(new URL("/ping", requireOrigin(env.BACKEND_ORIGIN)), { headers: { "user-agent": "manifest-edge-keepalive" } });
    ctx.waitUntil(
      ping
        .then((r) => console.log("keepalive", r.status))
        .catch((e) => console.error("keepalive failed", e))
    );
  }
};
