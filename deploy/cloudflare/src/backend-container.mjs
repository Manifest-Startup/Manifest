// The Manifest backend (backend/Dockerfile) as a Cloudflare Container.
//
// One Durable Object, "main", owns one container instance, the same single
// instance shape as the old Render service (Socket.IO and live voice keep
// working without Redis). The Worker forwards backend paths here when
// BACKEND_TARGET is "container"; any other value keeps BACKEND_ORIGIN, so a
// rollback is one variable. The */10 cron pings it, which with the inactivity
// timeout below keeps it always on.
//
// Runtime configuration is the BACKEND_ENV secret: a JSON object of the
// backend's environment variables (DATABASE_URL, SESSION_SECRET, ...).
import { BACKEND_PORT, backendEnv } from "./edge.mjs";

const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
const READY_ATTEMPTS = 300; // x 200 ms: a cold Python start gets up to a minute

// A plain Durable Object class (no cloudflare:workers import), so Node's test runner can load index.mjs.
export class BackendContainer {
  starting;
  monitoring;

  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    const container = ctx.container;
    if (container?.running) {
      void ctx.blockConcurrencyWhile(() => container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS));
      this.observeExit();
    }
  }

  async fetch(request) {
    // Concurrent requests share one start-up and readiness check.
    this.starting ??= this.startAndWaitForPort().finally(() => {
      this.starting = undefined;
    });
    await this.starting;

    const url = new URL(request.url);
    url.protocol = "http:";
    url.host = "container";
    const forwarded = new Request(url, request);
    forwarded.headers.delete("host");
    // Returned as is, so WebSocket upgrades (Socket.IO, live voice) pass through.
    return this.ctx.container.getTcpPort(BACKEND_PORT).fetch(forwarded);
  }

  async startAndWaitForPort() {
    const container = this.ctx.container;
    if (!container.running) {
      container.start({ env: backendEnv(this.env.BACKEND_ENV), enableInternet: true });
      console.log("backend container starting");
    }
    this.observeExit();
    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);

    const port = container.getTcpPort(BACKEND_PORT);
    let lastError;
    for (let attempt = 0; attempt < READY_ATTEMPTS; attempt++) {
      try {
        const response = await port.fetch("http://container/ping", { signal: AbortSignal.timeout(2000) });
        await response.body?.cancel();
        if (response.ok) return;
        lastError = new Error(`/ping returned ${response.status}`);
      } catch (error) {
        lastError = error;
      }
      await scheduler.wait(200);
    }
    throw new Error("Backend container did not become ready", { cause: lastError });
  }

  observeExit() {
    if (this.monitoring) return;
    this.monitoring = this.ctx.container
      .monitor()
      .then(() => console.log("backend container exited"))
      .catch((error) => console.error("backend container failed", error))
      .finally(() => {
        this.monitoring = undefined;
      });
    this.ctx.waitUntil(this.monitoring);
  }
}
