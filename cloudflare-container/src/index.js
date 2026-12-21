import { DurableObject } from "cloudflare:workers";

const PORT = 8000;
const INACTIVITY_TIMEOUT_MS = 10 * 60 * 1000;

export class EpicBackend extends DurableObject {
  starting;

  constructor(ctx, env) {
    super(ctx, env);

    if (ctx.container?.running) {
      void ctx.blockConcurrencyWhile(() =>
        ctx.container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS)
      );
    }
  }

  getContainerEnv() {
    const names = [
      "DATABASE_URL",
      "SECRET_KEY",
      "R2_BUCKET_NAME",
      "R2_ENDPOINT_URL",
      "R2_ACCESS_KEY_ID",
      "R2_SECRET_ACCESS_KEY",
      "CLOUDFLARE_ACCOUNT_ID",
      "CLOUDFLARE_D1_DATABASE_ID",
      "CLOUDFLARE_D1_API_TOKEN",
      "CLOUDFLARE_MONITORING_API_TOKEN",
      "EPIC_LINK_MODE",
      "EPIC_LINK_USERS",
      "EASYPAY_ACCOUNT_ID",
      "EASYPAY_API_KEY",
      "EASYPAY_API_URL",
      "EASYPAY_WEBHOOK_USERNAME",
      "EASYPAY_WEBHOOK_PASSWORD",
      "SMSUP_API_KEY",
      "SMSUP_API_URL",
      "SMSUP_SENDER",
    ];

    return Object.fromEntries(
      names
        .filter((name) => typeof this.env[name] === "string")
        .map((name) => [name, this.env[name]])
    );
  }

  async ensureReady() {
    const container = this.ctx.container;

    if (!container) {
      throw new Error("Container binding unavailable");
    }

    if (!container.running) {
      container.start({
        enableInternet: true,
        env: this.getContainerEnv(),
      });
    }

    await container.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);

    const port = container.getTcpPort(PORT);

    for (let attempt = 0; attempt < 100; attempt++) {
      try {
        const response = await port.fetch(
          "http://container/health",
          { signal: AbortSignal.timeout(1000) }
        );

        const ok = response.ok;
        await response.body?.cancel();

        if (ok) return;
      } catch {
        // Retry readiness only.
      }

      await scheduler.wait(200);
    }

    throw new Error("Backend not ready");
  }

  async fetch(request) {
    this.starting ??= this.ensureReady().finally(() => {
      this.starting = undefined;
    });

    await this.starting;

    const url = new URL(request.url);
    url.protocol = "http:";
    url.host = "container";

    const forwarded = new Request(url, request);
    forwarded.headers.delete("host");

    return this.ctx.container
      .getTcpPort(PORT)
      .fetch(forwarded);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (
      request.method === "POST" &&
      url.pathname === "/payments/easypay-webhook"
    ) {
      const container = env.EPIC_BACKEND.getByName("epic-backend");
      return container.fetch(request);
    }

    const key = env.MIGRATION_GATE_KEY;
    const provided = request.headers.get("X-Migration-Key");

    if (!key || !provided || provided !== key) {
      return new Response("Not Found", { status: 404 });
    }

    const container = env.EPIC_BACKEND.getByName("epic-backend");
    return container.fetch(request);
  },
};
