import { createHash } from "node:crypto";
import { createServer } from "node:http";
import path from "node:path";
import { once } from "node:events";
import { expect, it, vi } from "vitest";
import { createApp } from "../../src/api/app.js";

it("isolates the static game document while keeping the main app CSP in force", async () => {
  vi.stubEnv("REIWA_WEB_DIST", path.resolve("web/public"));
  const server = createServer(createApp({
    adminClient:null, sessionStore:null, webSessionStore:null,
    config:{NODE_ENV:"test", REIWA_BOT_INTERNAL_URL:"http://127.0.0.1:1"} as never,
  }));
  try {
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test listener");
    const base = "http://127.0.0.1:" + address.port;
    const response = await fetch(base + "/runtime40.html");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const html = (await response.text()).replace(/\r\n/g,"\n");
    const script = html.split("<script>")[1]!.split("</script>")[0]!;
    const pin = "script-src 'sha256-" + createHash("sha256").update(script).digest("base64") + "'";
    const policy = response.headers.get("content-security-policy");
    expect(html).toContain(pin);
    expect(policy).toContain(pin);
    expect(policy).toContain("sandbox allow-scripts;");
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("worker-src blob:");
    for (const src of ["img-src", "media-src", "font-src"]) expect(policy + ";").toContain(src + " data:;");
    expect(policy).not.toContain("connect-src");
    expect(policy).not.toContain("script-src data:");
    expect(policy).not.toContain("allow-same-origin");
    const ordinary = await fetch(base + "/theme-bootstrap.js");
    expect(ordinary.status).toBe(200);
    expect(ordinary.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(ordinary.headers.get("content-security-policy")).not.toContain("worker-src blob:");
    await ordinary.text();
  } finally {
    vi.unstubAllEnvs();
    server.close();
  }
});
