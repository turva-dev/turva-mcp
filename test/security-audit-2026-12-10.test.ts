import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.ts";

// Security audit 2026-12-10 (Cloudflare security-audit skill, unit review of commit 9156d4ed): guardMcpPost bounded
// params only for notifications and for well-formed requests, and result and error only for bodies without a string
// method. Each refusal case below reached the SDK unbounded before the fix. The cases assert the Worker's own answer
// and never a time limit, because a fixed millisecond limit passes locally and fails on a loaded CI runner.

type Env = Parameters<typeof worker.fetch>[1];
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

function post(body: string, headers: Record<string, string> = {}, env: Env = {}) {
  return worker.fetch(new Request("https://mcp.turva.dev/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body,
  }), env, ctx);
}

// 1 100 short keys stay far below the 64 KiB body limit and above the 1 000-key limit.
function wide(): Record<string, number> {
  const o: Record<string, number> = {};
  for (let i = 0; i < 1100; i++) o["k" + i] = 0;
  return o;
}
// 100 levels of objects: past the 64-level limit and within the key limit.
function deep(): Record<string, unknown> {
  let o: Record<string, unknown> = {};
  for (let i = 0; i < 100; i++) o = { a: o };
  return o;
}

const MODERN = { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "ping" };

for (const [lane, headers] of [["legacy", {}], ["2026-07-28", MODERN]] as const) {
  test(`F-d6b36d2dc0 (${lane}): jsonrpc "1.0" with a readable id and params of more than 1000 keys is refused by the Worker`, async () => {
    const r = await post(JSON.stringify({ jsonrpc: "1.0", id: 7, method: "ping", params: wide() }), headers);
    assert.equal(r.status, 400);
    const j = await r.json() as any;
    assert.equal(j.error.code, -32600);
    assert.equal(j.error.message, "Invalid Request: params hold more than 1000 object keys");
    assert.equal(j.id, 7);
  });

  test(`F-d6b36d2dc0 (${lane}): a body without jsonrpc and with params nested past 64 levels is refused by the Worker`, async () => {
    const r = await post(JSON.stringify({ id: "a", method: "ping", params: deep() }), headers);
    assert.equal(r.status, 400);
    const j = await r.json() as any;
    assert.equal(j.error.code, -32600);
    assert.equal(j.error.message, "Invalid Request: params are nested more than 64 levels deep");
    assert.equal(j.id, "a");
  });

  test(`F-d6b36d2dc0 (${lane}): a client response that also carries wide params is refused by the Worker`, async () => {
    const r = await post(JSON.stringify({ jsonrpc: "2.0", id: 1, result: {}, params: wide() }), headers);
    assert.equal(r.status, 400);
    const j = await r.json() as any;
    assert.equal(j.error.message, "Invalid Request: params hold more than 1000 object keys");
  });

  test(`X-33159dc58d (${lane}): a string method with a result nested past 64 levels is refused by the Worker`, async () => {
    const r = await post(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", params: {}, result: deep() }), headers);
    assert.equal(r.status, 400);
    const j = await r.json() as any;
    assert.equal(j.error.code, -32600);
    assert.equal(j.error.message, "Invalid Request: result is nested more than 64 levels deep");
    assert.equal(j.error.data, undefined);
  });

  test(`X-33159dc58d (${lane}): a string method with an error of more than 1000 keys is refused by the Worker`, async () => {
    const r = await post(JSON.stringify({ jsonrpc: "2.0", id: null, method: "ping", error: { code: 1, message: "m", data: wide() } }), headers);
    assert.equal(r.status, 400);
    const j = await r.json() as any;
    assert.equal(j.error.message, "Invalid Request: error holds more than 1000 object keys");
  });
}

// Controls: bodies within both limits keep the answer they had before the fix.
test("control: jsonrpc \"1.0\" with small params still gets the SDK's 400 -32600, not a Worker limit message", async () => {
  const r = await post(JSON.stringify({ jsonrpc: "1.0", id: 7, method: "ping", params: { a: 1 } }));
  assert.equal(r.status, 400);
  const j = await r.json() as any;
  assert.equal(j.error.code, -32600);
  assert.doesNotMatch(j.error.message, /nested more than|object keys/);
});

test("control: a well-formed legacy ping with small params is still answered", async () => {
  const r = await post(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", params: {} }));
  assert.notEqual(r.status, 400);
});
