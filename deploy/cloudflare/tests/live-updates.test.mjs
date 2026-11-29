// GraphQL subscriptions (docs/REALTIME.md): the WebSocket upgrade on /graphql reaches the backend.
import assert from "node:assert/strict";
import test from "node:test";

import worker from "../src/index.mjs";

test("a graphql-transport-ws upgrade on /graphql is proxied to the backend and returned as-is", async (t) => {
  let forwarded;
  // Node's Response cannot carry status 101; the Workers runtime returns it with a `webSocket`.
  const upgraded = { status: 101, headers: new Headers({ "sec-websocket-protocol": "graphql-transport-ws" }), webSocket: {} };
  t.mock.method(globalThis, "fetch", async (request) => {
    forwarded = request;
    return upgraded;
  });
  const request = new Request("https://manifeststartup.com/graphql", {
    headers: {
      upgrade: "websocket",
      connection: "Upgrade",
      "sec-websocket-protocol": "graphql-transport-ws",
      "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
      "sec-websocket-version": "13",
      origin: "https://manifeststartup.com",
      cookie: "session_token=abc",
      "x-manifest-edge": "spoofed"
    }
  });
  const env = {
    BACKEND_ORIGIN: "https://api.example.com",
    EDGE_SHARED_SECRET: "edge-secret",
    ASSETS: { fetch: () => assert.fail("a WebSocket upgrade must not be served from assets") }
  };
  const response = await worker.fetch(request, env, { waitUntil: () => {} });

  assert.equal(response, upgraded);
  assert.equal(new URL(forwarded.url).href, "https://api.example.com/graphql");
  assert.equal(forwarded.method, "GET");
  assert.equal(forwarded.headers.get("upgrade"), "websocket");
  assert.equal(forwarded.headers.get("sec-websocket-protocol"), "graphql-transport-ws");
  assert.equal(forwarded.headers.get("origin"), "https://manifeststartup.com");
  assert.equal(forwarded.headers.get("cookie"), "session_token=abc");
  assert.equal(forwarded.headers.get("x-manifest-edge"), "edge-secret");
});
