import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { rateLimitKey, resetRateLimiterWarningForTests, resetGetPageLimiterWarningForTests, GET_PAGE_LIMIT } from "../src/index.ts";

// P13 (ChatGPT outside read F4): the rate limiter stays fail open when its binding is
// missing (agent-memory do-not-fix, test M5 in catalog.test.ts), but the missing binding is
// logged once per isolate, and an IPv6 client is counted by its /64 prefix.

class NoSpan {
  get isTraced() { return false; }
  setAttribute() {}
  end() {}
}
const ctx: ExecutionContext = {
  waitUntil() {},
  passThroughOnException() {},
  props: undefined,
  tracing: {
    enterSpan: (_name, callback, ...args) => callback(new NoSpan(), ...args),
    startActiveSpan: (_name, callback, ...args) => callback(new NoSpan(), ...args),
    Span: NoSpan,
  },
};

test("R1: a missing binding still serves the request and warns once per isolate, without request data", async () => {
  resetRateLimiterWarningForTests();
  const original = console.warn;
  const lines: unknown[][] = [];
  console.warn = (...args: unknown[]) => { lines.push(args); };
  try {
    for (let i = 0; i < 3; i++) {
      const r = await worker.fetch(
        new Request("https://mcp.turva.dev/", { headers: { "CF-Connecting-IP": "203.0.113.9" } }),
        {},
        ctx,
      );
      assert.equal(r.status, 200, "fail open is unchanged");
    }
  } finally {
    console.warn = original;
  }
  assert.equal(lines.length, 1, "one warning for three requests");
  const text = lines.flat().join(" ");
  assert.match(text, /RATE_LIMITER/);
  assert.doesNotMatch(text, /203\.0\.113\.9/, "no address in the log");
});

test("R2: a present binding never warns", async () => {
  resetRateLimiterWarningForTests();
  const original = console.warn;
  let warned = 0;
  console.warn = () => { warned++; };
  try {
    await worker.fetch(new Request("https://mcp.turva.dev/"), { RATE_LIMITER: { limit: async () => ({ success: true }) } }, ctx);
  } finally {
    console.warn = original;
  }
  assert.equal(warned, 0);
});

test("R3: two IPv6 addresses in one /64 share a key, another /64 does not", () => {
  const a = rateLimitKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
  const b = rateLimitKey("2001:0DB8:0001:0002::1");
  const c = rateLimitKey("2001:db8:1:3::1");
  assert.equal(a, b, "same /64, compressed and upper case forms included");
  assert.notEqual(a, c);
  assert.equal(rateLimitKey("2001:db8:1:2::1%eth0"), a, "a zone id is dropped");
  assert.equal(rateLimitKey("::1"), rateLimitKey("0:0:0:0:1:2:3:4"), "an all-zero /64 is one key");
});

test("R4: the key a limiter receives for an IPv6 client is the /64, for IPv4 the full address", async () => {
  const keys: string[] = [];
  const env = { RATE_LIMITER: { limit: async ({ key }: { key: string }) => { keys.push(key); return { success: true }; } } };
  for (const ip of ["2001:db8:1:2:1:2:3:4", "2001:db8:1:2:ffff::9", "198.51.100.7"]) {
    await worker.fetch(new Request("https://mcp.turva.dev/", { headers: { "CF-Connecting-IP": ip } }), env, ctx);
  }
  await worker.fetch(new Request("https://mcp.turva.dev/"), env, ctx);
  assert.equal(keys[0], keys[1]);
  assert.equal(keys[2], "198.51.100.7");
  assert.equal(keys[3], "no-ip", "a request without the header keeps the shared bucket");
});

test("R5: an IPv4-mapped IPv6 address maps to the IPv4 key", () => {
  assert.equal(rateLimitKey("::ffff:192.0.2.33"), "192.0.2.33");
  assert.equal(rateLimitKey("::FFFF:c000:221"), "192.0.2.33", "hex form of the same mapping");
  assert.equal(rateLimitKey("192.0.2.33"), "192.0.2.33");
});

test("R6: a value that does not parse falls back to the header value itself", () => {
  for (const bad of ["not-an-ip", "2001:db8::1::2", "2001:db8:1:2:3:4:5:6:7", "12345::1", "::ffff:999.1.1.1", "2001:zz::1"]) {
    assert.equal(rateLimitKey(bad), bad, bad);
  }
  assert.equal(rateLimitKey(null), "no-ip");
  assert.equal(rateLimitKey("  "), "no-ip");
});

// Per-caller get_page limit (2026-12-20): every get_page call reaches the site with one constant address, so
// GET_PAGE_LIMITER holds each caller to a quarter of the shared site bucket before the site is called.
const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
};
function getPageCall(ip: string, env: Record<string, unknown>) {
  return worker.fetch(new Request("https://mcp.turva.dev/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json", Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": "get_page", "CF-Connecting-IP": ip,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_page", arguments: { path: "/services" }, _meta: META } }),
  }), env as Parameters<typeof worker.fetch>[1], ctx);
}
function countingSite() {
  const state = { calls: 0 };
  return { state, site: { async fetch() { state.calls++; return new Response("# Services\n", { status: 200, headers: { "Content-Type": "text/markdown" } }); } } };
}
// A limiter that lets each key through `quota` times, like the binding does per key.
function quotaLimiter(quota: number) {
  const seen = new Map<string, number>();
  return { limit: async ({ key }: { key: string }) => { const n = (seen.get(key) ?? 0) + 1; seen.set(key, n); return { success: n <= quota }; } };
}

test("R7: get_page is limited per caller with a tool error, the site is not called, and a second caller is unaffected", async () => {
  const { state, site } = countingSite();
  const env = { SITE: site, GET_PAGE_LIMITER: quotaLimiter(2) };
  for (let i = 0; i < 2; i++) {
    const ok = (await (await getPageCall("198.51.100.1", env)).json()) as { result: { isError?: boolean } };
    assert.notEqual(ok.result.isError, true, "within the quota");
  }
  assert.equal(state.calls, 2);
  const limited = (await (await getPageCall("198.51.100.1", env)).json()) as { result: { isError?: boolean; content: { text: string }[] } };
  assert.equal(limited.result.isError, true);
  assert.match(limited.result.content[0]!.text, /get_page is limited to about 25 calls per 60 seconds per client, counted together with get_page_index and search_pages\./);
  assert.doesNotMatch(limited.result.content[0]!.text, /198\.51\.100\.1|GET_PAGE_LIMITER|namespace/);
  assert.equal(state.calls, 2, "a limited call never reaches the site");
  const other = (await (await getPageCall("198.51.100.2", env)).json()) as { result: { isError?: boolean } };
  assert.notEqual(other.result.isError, true, "another caller has its own budget");
  assert.equal(state.calls, 3);
});

// Strix deep run 2026-12-21 (Tek-1054): get_page_index reaches the same shared site bucket on every call, so it draws
// on the same per-caller budget as get_page, under the same key.
function pageIndexCall(ip: string, env: Record<string, unknown>) {
  return worker.fetch(new Request("https://mcp.turva.dev/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json", Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": "get_page_index", "CF-Connecting-IP": ip,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_page_index", arguments: {}, _meta: META } }),
  }), env as Parameters<typeof worker.fetch>[1], ctx);
}

test("R10: get_page_index draws on the per-caller budget of get_page, a limited call never reaches the site, and a second caller is unaffected", async () => {
  const { state, site } = countingSite();
  const env = { SITE: site, GET_PAGE_LIMITER: quotaLimiter(2) };
  await pageIndexCall("198.51.100.3", env);
  await getPageCall("198.51.100.3", env);
  assert.equal(state.calls, 2, "one index call and one page call within the shared quota");
  const limited = (await (await pageIndexCall("198.51.100.3", env)).json()) as { result: { isError?: boolean; content: { text: string }[] } };
  assert.equal(limited.result.isError, true);
  assert.match(limited.result.content[0]!.text, /get_page_index is limited to about 25 calls per 60 seconds per client, counted together with get_page and search_pages\./);
  assert.doesNotMatch(limited.result.content[0]!.text, /198\.51\.100\.3|GET_PAGE_LIMITER|namespace/);
  assert.equal(state.calls, 2, "a limited index call never reaches the site");
  const page = (await (await getPageCall("198.51.100.3", env)).json()) as { result: { isError?: boolean } };
  assert.equal(page.result.isError, true, "the budget is shared with get_page");
  assert.equal(state.calls, 2);
  await pageIndexCall("198.51.100.4", env);
  assert.equal(state.calls, 3, "another caller has its own budget");
});

test("R9: wrangler.jsonc declares GET_PAGE_LIMITER with the numbers GET_PAGE_LIMIT carries, in a namespace of its own, below the site bucket", () => {
  const conf = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  const block = /"name":\s*"GET_PAGE_LIMITER",\s*"namespace_id":\s*"(\d+)",\s*"simple":\s*\{\s*"limit":\s*(\d+),\s*"period":\s*(\d+)\s*\}/.exec(conf);
  assert.ok(block, "the binding is declared");
  assert.equal(Number(block[2]), GET_PAGE_LIMIT.requests);
  assert.equal(Number(block[3]), GET_PAGE_LIMIT.windowSeconds);
  assert.ok(!["1001", "2001"].includes(block[1]!), "not a namespace another Worker or binding uses");
  assert.ok(GET_PAGE_LIMIT.requests <= 100 / 4, "at most a quarter of the site bucket of 100 per 60 seconds");
  assert.match(readFileSync(new URL("../src/index.ts", import.meta.url), "utf8"), /interface Env \{[^}]*\bGET_PAGE_LIMITER\?: RateLimiterBinding;/);
});

test("R8: a missing GET_PAGE_LIMITER fails open and warns once without request data, and a throwing binding fails open", async () => {
  resetGetPageLimiterWarningForTests();
  const original = { warn: console.warn, error: console.error };
  const warnings: unknown[][] = [];
  console.warn = (...args: unknown[]) => { warnings.push(args); };
  console.error = () => {};
  try {
    const { state, site } = countingSite();
    for (let i = 0; i < 3; i++) {
      const r = (await (await getPageCall("203.0.113.9", { SITE: site })).json()) as { result: { isError?: boolean } };
      assert.notEqual(r.result.isError, true);
    }
    assert.equal(state.calls, 3);
    assert.equal(warnings.length, 1, "one warning for three calls");
    assert.match(warnings.flat().join(" "), /GET_PAGE_LIMITER/);
    assert.doesNotMatch(warnings.flat().join(" "), /203\.0\.113\.9/);
    const broken = { SITE: site, GET_PAGE_LIMITER: { limit: async () => { throw new Error("binding on fire"); } } };
    const r = (await (await getPageCall("203.0.113.9", broken)).json()) as { result: { isError?: boolean } };
    assert.notEqual(r.result.isError, true, "a binding error fails open");
    assert.equal(state.calls, 4);
  } finally {
    console.warn = original.warn;
    console.error = original.error;
  }
});
