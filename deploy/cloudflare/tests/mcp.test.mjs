import assert from "node:assert/strict";
import { test } from "node:test";
import generated from "../src/mcp-tools.generated.json" with { type: "json" };
import { handleManifestMcpRequest } from "../src/mcp.mjs";
import { ACCOUNT_INSTRUCTIONS } from "../src/mcp-account.mjs";

const URL_MCP = "https://manifeststartup.com/mcp";

function rpc(method, params, token = "session.jwt.token") {
  const headers = { "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": "203.0.113.7" };
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request(URL_MCP, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
}

function recorder(reply = { data: {} }, status = 200) {
  const calls = [];
  const proxy = async (request) => {
    calls.push({ url: request.url, method: request.method, auth: request.headers.get("authorization"), ip: request.headers.get("cf-connecting-ip"), body: request.body ? await request.json() : null });
    return Response.json(typeof reply === "function" ? reply(calls.at(-1)) : reply, { status });
  };
  return { calls, proxy };
}

test("requests without a token get an OAuth challenge", async () => {
  const res = await handleManifestMcpRequest(rpc("initialize", {}, null), recorder().proxy);
  assert.equal(res.status, 401);
  assert.match(res.headers.get("www-authenticate"), /resource_metadata="https:\/\/manifeststartup.com\/.well-known\/oauth-protected-resource\/mcp"/);
});

test("a signed-in agent sees every generated tool, without call internals", async () => {
  const res = await handleManifestMcpRequest(rpc("tools/list"), recorder().proxy);
  const { result } = await res.json();
  assert.equal(result.tools.length, generated.tools.length);
  assert.ok(result.tools.length > 100);
  assert.ok(result.tools.every((t) => !("_call" in t) && t.inputSchema.type === "object"));
  const names = new Set(result.tools.map((t) => t.name));
  for (const name of ["create_idea", "generate_pitch_deck", "send_message", "my_portfolio", "invite_collaborator"]) {
    assert.ok(names.has(name), name);
  }
  for (const replaced of ["start_guest_session", "open_media_realtime_token", "save_openai_api_key"]) {
    assert.ok(!names.has(replaced), replaced);
  }
  for (const name of ["connectors", "request_step_up", "request_standing_authorization", "set_profile_picture_from_url", "logout_user"]) {
    assert.ok(names.has(name), name);
  }
});

test("the ChatGPT edition leaves out its generated exclude list and refuses those calls", async () => {
  const exclude = new Set(generated.editions.chatgpt.exclude);
  for (const name of ["github_api", "github_api_request", "connect_github", "admin_set_user_role"]) {
    assert.ok(exclude.has(name), name);
  }
  const at = (request) => new Request("https://manifeststartup.com/chatgpt/mcp", request);
  const res = await handleManifestMcpRequest(at(rpc("tools/list")), recorder().proxy, { edition: "chatgpt" });
  const { result } = await res.json();
  const names = new Set(result.tools.map((t) => t.name));
  assert.equal(result.tools.length, generated.tools.length - exclude.size);
  for (const name of exclude) assert.ok(!names.has(name), name);
  for (const name of ["create_idea", "github_repos", "github_put_file", "send_message"]) assert.ok(names.has(name), name);

  const { calls, proxy } = recorder();
  const call = await handleManifestMcpRequest(
    at(rpc("tools/call", { name: "github_api_request", arguments: { method: "DELETE", path: "/repos/o/r" } })),
    proxy,
    { edition: "chatgpt" },
  );
  assert.equal((await call.json()).error.code, -32602);
  assert.equal(calls.length, 0);

  const challenge = await handleManifestMcpRequest(at(rpc("initialize", {}, null)), proxy, { edition: "chatgpt" });
  assert.match(challenge.headers.get("www-authenticate"), /oauth-protected-resource\/chatgpt\/mcp"/);
});

test("GitHub writes and public comments need confirm: true", async () => {
  const byName = new Map(generated.tools.map((t) => [t.name, t]));
  for (const name of ["github_put_file", "github_run_workflow", "github_rerun_workflow_run", "github_update_issue", "create_pitch_reel_comment"]) {
    assert.equal(byName.get(name).annotations.destructiveHint, true, name);
  }
  for (const tool of generated.tools.filter((t) => t.name.startsWith("github"))) {
    assert.equal(tool.annotations.openWorldHint, true, tool.name);
    assert.doesNotMatch(tool.description, /Manifest account/, tool.name);
  }
  const { calls, proxy } = recorder();
  const res = await handleManifestMcpRequest(
    rpc("tools/call", { name: "github_put_file", arguments: { repo: "o/r", path: "a.md", content: "x" } }),
    proxy,
  );
  assert.equal((await res.json()).result.structuredContent.needs_confirmation, true);
  assert.equal(calls.length, 0);
});

test("API keys keep the original small tool set", async () => {
  const res = await handleManifestMcpRequest(rpc("tools/list", {}, "manifest_sk_abc"), recorder().proxy);
  const { result } = await res.json();
  assert.ok(result.tools.some((t) => t.name === "generate_documents"));
  assert.ok(result.tools.length < 10);
});

test("initialize negotiates a supported protocol version", async () => {
  const res = await handleManifestMcpRequest(rpc("initialize", { protocolVersion: "2025-11-25" }), recorder().proxy);
  const { result } = await res.json();
  assert.equal(result.protocolVersion, "2025-11-25");
  assert.equal(result.serverInfo.name, "manifest");
  assert.match(result.instructions, /confirm: true/);
});

test("GraphQL tools forward the caller's token and variables", async () => {
  const { calls, proxy } = recorder({ data: { createIdea: { ideaId: "i1", title: "Solar" } } });
  const res = await handleManifestMcpRequest(rpc("tools/call", { name: "create_idea", arguments: { title: "Solar" } }), proxy);
  const { result } = await res.json();
  assert.equal(calls[0].url, "https://manifeststartup.com/graphql");
  assert.equal(calls[0].auth, "Bearer session.jwt.token");
  assert.equal(calls[0].ip, "203.0.113.7");
  assert.match(calls[0].body.query, /^mutation CreateIdea\(/);
  assert.deepEqual(calls[0].body.variables, { title: "Solar" });
  assert.equal(result.isError, false);
  assert.deepEqual(result.structuredContent, { createIdea: { ideaId: "i1", title: "Solar" } });
});

test("destructive tools need confirm: true and never call the backend without it", async () => {
  const { calls, proxy } = recorder({ data: { deleteIdea: true } });
  const first = await (await handleManifestMcpRequest(rpc("tools/call", { name: "delete_idea", arguments: { ideaId: "i1" } }), proxy)).json();
  assert.equal(calls.length, 0);
  assert.equal(first.result.structuredContent.needs_confirmation, true);
  await handleManifestMcpRequest(rpc("tools/call", { name: "delete_idea", arguments: { ideaId: "i1", confirm: true } }), proxy);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body.variables, { ideaId: "i1" });
});

test("unknown or missing arguments are explained", async () => {
  const { calls, proxy } = recorder();
  const bad = await (await handleManifestMcpRequest(rpc("tools/call", { name: "create_idea", arguments: { nope: 1 } }), proxy)).json();
  assert.equal(bad.result.isError, true);
  assert.match(bad.result.content[0].text, /Unknown argument|Missing required/);
  assert.equal(calls.length, 0);
});

test("REST tools fill path parameters and the body", async () => {
  const { calls, proxy } = recorder({ ok: true });
  await handleManifestMcpRequest(rpc("tools/call", { name: "keys_delete_client", arguments: { client_id: "a/b", confirm: true } }), proxy);
  assert.equal(calls[0].method, "DELETE");
  assert.equal(calls[0].url, "https://manifeststartup.com/api/keys/clients/a%2Fb");
  await handleManifestMcpRequest(rpc("tools/call", { name: "privacy_set_consent", arguments: { analytics_enabled: false } }), proxy);
  assert.deepEqual(calls[1].body, { analytics_enabled: false });
});

test("GraphQL errors become tool errors; an expired session asks for sign-in again", async () => {
  const failing = recorder({ errors: [{ message: "Idea not found" }] });
  const res = await (await handleManifestMcpRequest(rpc("tools/call", { name: "idea", arguments: { ideaId: "x" } }), failing.proxy)).json();
  assert.equal(res.result.isError, true);
  assert.match(res.result.content[0].text, /Idea not found/);
  const expired = recorder({ detail: "expired" }, 401);
  const challenge = await handleManifestMcpRequest(rpc("tools/call", { name: "me", arguments: {} }), expired.proxy);
  assert.equal(challenge.status, 401);
  assert.ok(challenge.headers.get("www-authenticate"));
});

test("no tool selects credentials into agent context", () => {
  for (const tool of generated.tools) {
    if (tool._call.via !== "graphql") continue;
    assert.doesNotMatch(tool._call.document, /\b(accessToken|refreshToken|mergeSecret|apiKey|password)\b/, tool.name);
  }
});

test("every write tool says so in its annotations", () => {
  for (const tool of generated.tools) {
    const a = tool.annotations;
    assert.equal(typeof a.readOnlyHint, "boolean");
    if (a.destructiveHint) assert.ok("confirm" in tool.inputSchema.properties, tool.name);
    if (tool._call.via === "rest") assert.equal(a.readOnlyHint, tool._call.method === "GET", tool.name);
  }
});

test("an operation that isn't a tool points at the tool that does its job", async () => {
  const { calls, proxy } = recorder();
  const res = await (await handleManifestMcpRequest(rpc("tools/call", { name: "save_openai_api_key", arguments: { apiKey: "sk-x" } }), proxy)).json();
  assert.equal(calls.length, 0);
  assert.equal(res.result.isError, true);
  assert.equal(res.result.structuredContent.use_instead, "start_integration_connection");
  for (const entry of Object.values(generated.replaced)) {
    assert.ok(generated.tools.some((t) => t.name === entry.use), entry.use);
  }
});

test("filters of a REST read travel in the URL, and only the ones given", async () => {
  const urls = [];
  const proxy = async (request) => {
    urls.push(request.url);
    return Response.json({ count: 0, requests: [] });
  };
  await handleManifestMcpRequest(rpc("tools/call", { name: "admin_dsar_requests", arguments: { status: "open", limit: 5 } }), proxy);
  await handleManifestMcpRequest(rpc("tools/call", { name: "admin_dsar_requests", arguments: {} }), proxy);
  assert.deepEqual(urls, [
    "https://manifeststartup.com/api/admin/dsar/requests?status=open&limit=5",
    "https://manifeststartup.com/api/admin/dsar/requests",
  ]);
});

test("a step-up refusal becomes a confirmation link, not a sign-in error", async () => {
  const link = { action: "step_up", url: "https://manifeststartup.com/api/handoff?t=abc", message: "Open the link", checkWith: "retry", expiresAt: "2026-11-28T00:15:00Z" };
  const calls = [];
  const proxy = async (request) => {
    const body = request.body ? await request.json() : null;
    calls.push({ url: request.url, body });
    if (body?.query?.includes("requestStepUp")) return Response.json({ data: { requestStepUp: link } });
    return Response.json({ detail: "Re-authentication required" }, { status: 401, headers: { "x-step-up-required": "1" } });
  };
  const rest = await handleManifestMcpRequest(rpc("tools/call", { name: "keys_delete_client", arguments: { client_id: "c1", confirm: true } }), proxy);
  assert.equal(rest.status, 200);
  const { result } = await rest.json();
  assert.equal(result.isError, true);
  assert.equal(result.structuredContent.step_up_required, true);
  assert.equal(result.structuredContent.action_required.url, link.url);
  assert.equal(calls.at(-1).url, "https://manifeststartup.com/graphql");

  const gql = recorder((call) => (call.body.query.includes("requestStepUp") ? { data: { requestStepUp: link } } : { errors: [{ message: "Re-authentication required: confirm it's you, then try again." }] }));
  const res = await (await handleManifestMcpRequest(rpc("tools/call", { name: "export_ideas", arguments: {} }), gql.proxy)).json();
  assert.equal(res.result.structuredContent.action_required.url, link.url);
});

test("instructions tell agents nothing is out of reach and how to connect what's missing", async () => {
  const { result } = await (await handleManifestMcpRequest(rpc("initialize", {}), recorder().proxy)).json();
  assert.match(result.instructions, /connectors/);
  assert.match(result.instructions, /start_integration_connection/);
});

test("API-key mode asks before deleting an idea and reports the plugin version", async () => {
  const { readFileSync } = await import("node:fs");
  const version = JSON.parse(readFileSync(new URL("../../../agent-plugin/plugin.json", import.meta.url))).version;
  const calls = [];
  const proxy = async (req) => {
    calls.push(`${req.method} ${new URL(req.url).pathname}`);
    return Response.json({ deleted: true, id: "i1" });
  };
  const keyRpc = (method, params) =>
    new Request("https://manifeststartup.com/mcp", {
      method: "POST",
      headers: { authorization: "Bearer manifest_sk_test", "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
  const first = await (await handleManifestMcpRequest(keyRpc("tools/call", { name: "delete_idea", arguments: { idea_id: "i1" } }), proxy)).json();
  assert.match(first.result.content[0].text, /needs_confirmation/);
  assert.deepEqual(calls, []);
  await handleManifestMcpRequest(keyRpc("tools/call", { name: "delete_idea", arguments: { idea_id: "i1", confirm: true } }), proxy);
  assert.deepEqual(calls, ["DELETE /api/v1/ideas/i1"]);
  const init = await (await handleManifestMcpRequest(keyRpc("initialize", { protocolVersion: "2025-06-18" }), proxy)).json();
  assert.equal(init.result.serverInfo.version, version);
});

test("argument errors name the valid arguments and wrong types", async () => {
  const { calls, proxy } = recorder();
  const unknown = await (await handleManifestMcpRequest(rpc("tools/call", { name: "create_idea", arguments: { name: "x" } }), proxy)).json();
  assert.match(unknown.result.content[0].text, /create_idea takes: title, description/);
  const typed = await (await handleManifestMcpRequest(rpc("tools/call", { name: "ideas", arguments: { first: "ten" } }), proxy)).json();
  assert.match(typed.result.content[0].text, /first must be an integer/);
  assert.equal(calls.length, 0);
});

test("an unknown tool suggests the closest real ones", async () => {
  const res = await (await handleManifestMcpRequest(rpc("tools/call", { name: "list_ideas", arguments: {} }), recorder().proxy)).json();
  assert.equal(res.error.code, -32602);
  assert.match(res.error.message, /Did you mean: .*ideas/);
});

test("backend errors an agent can act on carry a next step", async () => {
  const { proxy } = recorder({ errors: [{ message: "No OpenAI API key configured for this account" }] });
  const res = await (await handleManifestMcpRequest(rpc("tools/call", { name: "idea", arguments: { ideaId: "i1" } }), proxy)).json();
  assert.equal(res.result.isError, true);
  assert.doesNotMatch(res.result.structuredContent.next_step, /start_integration_connection/);
  assert.match(res.result.structuredContent.next_step, /don't need one|you are the model/i);
});

test("a missing OpenAI key never sends an agent to fetch one: it gets the tool's own-model path", async () => {
  const { proxy } = recorder({ errors: [{ message: "Add your OpenAI API key in Account → AI settings to use AI features." }] });
  const calls = {
    start_idea_qualification: { ideaId: "i1" },
    generate_pitch_deck: { ideaId: "i1", description: "x" },
    research_market: { ideaId: "i1" },
  };
  for (const [name, args] of Object.entries(calls)) {
    const res = await (await handleManifestMcpRequest(rpc("tools/call", { name, arguments: args }), proxy)).json();
    const next = res.result.structuredContent.next_step;
    assert.match(next, /must not ask them for one/);
    assert.doesNotMatch(next, /start_integration_connection/);
  }
});

test("server instructions tell agents never to ask for an OpenAI key", () => {
  assert.match(ACCOUNT_INSTRUCTIONS, /never ask the person for an OpenAI key/);
  assert.doesNotMatch(ACCOUNT_INSTRUCTIONS, /tell them where to add it/);
});

test("oversized results are cut with a note naming the tool's paging arguments", async () => {
  const big = Array.from({ length: 3000 }, (_, i) => ({ ideaId: `i${i}`, title: "x".repeat(40) }));
  const res = await (await handleManifestMcpRequest(rpc("tools/call", { name: "ideas", arguments: {} }), recorder({ data: { ideas: big } }).proxy)).json();
  const text = res.result.content[0].text;
  assert.ok(text.length < 81_000);
  assert.match(text, /call ideas again with a smaller first \/ after/);
});
