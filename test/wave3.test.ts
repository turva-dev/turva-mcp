import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { parsePageIndex, withoutExceptionText } from "../src/index.ts";

// Wave 3 of the 2026-12-01 outside read (K22, K27, K29 to K32): each case here failed against the
// code before its fix. The helpers are small copies of the ones in protocol.test.ts, which keeps
// this file independent of that file's layout.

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
const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
};
const MODERN = { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": "get_page" };

function post(body: string, headers: Record<string, string>, env: Env = {}) {
  return worker.fetch(new Request("https://mcp.turva.dev/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body,
  }), env, ctx);
}
async function readJson(r: Response): Promise<any> {
  const text = await r.text();
  if ((r.headers.get("content-type") || "").includes("text/event-stream")) {
    const data = text.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim());
    return JSON.parse(data.at(-1)!);
  }
  return JSON.parse(text);
}
function mockSite(answer: () => Response) {
  return { async fetch() { return answer(); } };
}
async function callGetPage(site: { fetch(): Promise<Response> }, path: string): Promise<any> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "get_page", arguments: { path }, _meta: META } });
  return readJson(await post(body, MODERN, { SITE: site } as unknown as Env));
}

test("K22: a raw __proto__ argument to get_page is reported alone, without the permitted path key, on both lanes", async () => {
  const raw = '{"jsonrpc":"2.0","id":42,"method":"tools/call","params":{"name":"get_page","arguments":{"path":"/services","__proto__":{"audit":true}},"_meta":' + JSON.stringify(META) + "}}";
  for (const [lane, headers] of [["modern", MODERN], ["legacy", {}]] as const) {
    const r = await readJson(await post(raw, headers));
    assert.equal(r.result.isError, true, lane);
    const text: string = r.result.content[0].text;
    assert.match(text, /unrecognized key\(s\) in object: '__proto__'$/, lane + ": only the refused key is listed");
    assert.doesNotMatch(text, /'path'/, lane + ": the permitted key is not listed");
  }
});

test("K27: the package description names the page tools", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.match(pkg.description, /get_page_index/);
  assert.match(pkg.description, /get_page\b/);
  assert.match(pkg.description, /search_pages/);
});

test("K29: bytes counts the UTF-8 of the returned markdown, also for a BOM and for invalid bytes", async () => {
  const bom = mockSite(() => new Response(new Uint8Array([0xef, 0xbb, 0xbf, 0x61, 0x62, 0x63]), { status: 200, headers: { "Content-Type": "text/markdown" } }));
  const withBom = (await callGetPage(bom, "/bom.md")).result.structuredContent;
  assert.equal(withBom.markdown, "abc");
  assert.equal(withBom.bytes, new TextEncoder().encode(withBom.markdown).byteLength, "the BOM is not counted");
  const bad = mockSite(() => new Response(new Uint8Array([0x61, 0xff]), { status: 200, headers: { "Content-Type": "text/markdown" } }));
  const invalid = (await callGetPage(bad, "/bad.md")).result.structuredContent;
  assert.equal(invalid.bytes, new TextEncoder().encode(invalid.markdown).byteLength, "the replacement character is counted as returned");
});

test("K30: a redirect message carries the whole target, the query string and the fragment included", async () => {
  const moved = mockSite(() => new Response(null, { status: 301, headers: { Location: "https://turva.dev/search?q=x#f" } }));
  const text: string = (await callGetPage(moved, "/Search")).result.content[0].text;
  assert.match(text, /the page is at \/search\?q=x#f\./);
  assert.match(text, /Call get_page again with the path \/search\./, "the hint names a path get_page accepts");
});

test("K31: an index line whose title nests brackets is counted as skipped, not dropped silently", () => {
  const index = parsePageIndex("## A\n- [Optional[T]](https://turva.dev/optional.md)\n- [fine](https://turva.dev/fine.md)\n");
  assert.equal(index.count, 1);
  assert.equal(index.skipped_links, 1);
});

test("K31: the page path description does not promise that every listed path ends in .md", async () => {
  const r = await readJson(await post(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } }), { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/list" }));
  const index = r.result.tools.find((t: any) => t.name === "get_page_index");
  const description: string = index.outputSchema.properties.sections.items.properties.pages.items.properties.path.description;
  assert.doesNotMatch(description, /It ends in \.md/);
});

test("K32: a GET from a foreign Origin, and a 429, are not cacheable", async () => {
  for (const headers of [{ "MCP-Protocol-Version": "2026-07-28", Origin: "https://evil.example" }, { Origin: "https://evil.example" }] as Record<string, string>[]) {
    const r = await worker.fetch(new Request("https://mcp.turva.dev/mcp", { method: "GET", headers }), {}, ctx);
    assert.equal(r.status, 403);
    assert.equal(r.headers.get("cache-control"), "no-store");
  }
  const limited = { RATE_LIMITER: { async limit() { return { success: false }; } } } as unknown as Env;
  for (const url of ["https://mcp.turva.dev/mcp", "https://mcp.turva.dev/"]) {
    const r = await worker.fetch(new Request(url, { method: "GET" }), limited, ctx);
    assert.equal(r.status, 429);
    assert.equal(r.headers.get("cache-control"), "no-store", url);
  }
});

// Outside read 2026-12-02 (V5): the depth limit that covers params covers the result and error
// members of a client's JSON-RPC response too. The refusal is the same plain 400, no data field.
const nestedObjects = (depth: number) => '{"a":'.repeat(depth) + "1" + "}".repeat(depth);

test("W1: a JSON-RPC response nested deeper than the limit in result or error is refused with a plain 400", async () => {
  const bodies: [string, string, string][] = [
    ["result", `{"jsonrpc":"2.0","id":1,"result":${nestedObjects(5000)}}`, "result"],
    ["error.data", `{"jsonrpc":"2.0","id":"x","error":{"code":1,"message":"m","data":${nestedObjects(5000)}}}`, "error"],
    ["result arrays", `{"jsonrpc":"2.0","id":2,"result":${"[".repeat(300)}${"]".repeat(300)}}`, "result"],
  ];
  for (const [label, raw, member] of bodies) {
    for (const [lane, headers] of [["legacy", {}], ["2026-07-28", { "MCP-Protocol-Version": "2026-07-28" }]] as [string, Record<string, string>][]) {
      const res = await post(raw, headers);
      const text = await res.text();
      const where = `${label}, ${lane} lane`;
      assert.equal(res.status, 400, where);
      const body = JSON.parse(text);
      assert.equal(body.error.code, -32600, where);
      assert.equal(body.error.message, `Invalid Request: ${member} is nested more than 64 levels deep`, where);
      assert.equal(body.error.data, undefined, where + ": no data field");
      assert.equal(Object.hasOwn(body, "id"), lane === "legacy", where + ": id member follows the lane");
      assert.doesNotMatch(text, /RangeError|call stack/, where);
    }
  }
});

test("W1b: control: a response nested within the limit reaches the SDK as before", async () => {
  // result is level 1, so 62 nested objects reach level 63.
  const res = await post(`{"jsonrpc":"2.0","id":1,"result":${nestedObjects(62)}}`, {});
  assert.equal(res.status, 202);
  await res.text();
  // Since Tek-1054 an array element counts toward the key limit of 1 000, so the flat array stays under it.
  const flat = await post(`{"jsonrpc":"2.0","id":1,"result":{"a":[${Array.from({ length: 900 }, () => 1).join(",")}]}}`, {});
  assert.equal(flat.status, 202, "a flat array is not a depth problem");
  await flat.text();
});

test("W2: runtime exception text in the data member of an SDK error is replaced by a generic message", async () => {
  const sdkAnswer = () => Response.json(
    { jsonrpc: "2.0", error: { code: -32700, message: "Parse error", data: "RangeError: Maximum call stack size exceeded" }, id: null },
    { status: 400, headers: { "Content-Length": "999" } },
  );
  const cleaned = await withoutExceptionText(sdkAnswer());
  const text = await cleaned.text();
  assert.equal(cleaned.status, 400);
  assert.equal(cleaned.headers.get("content-type"), "application/json");
  assert.equal(cleaned.headers.get("content-length"), null);
  const body = JSON.parse(text);
  assert.equal(body.error.code, -32700);
  assert.equal(body.error.message, "Parse error: the request could not be processed");
  assert.equal(body.error.data, undefined);
  assert.equal(body.id, null);
  assert.doesNotMatch(text, /RangeError|call stack/);
});

test("W2b: control: every other answer passes through unchanged", async () => {
  const keep = async (res: Response, label: string) => {
    const before = await res.clone().text();
    const after = await withoutExceptionText(res);
    assert.equal(await after.text(), before, label);
    assert.equal(after.status, res.status, label);
  };
  // The Worker's own parse error carries no data member.
  await keep(Response.json({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error: Invalid JSON" }, id: null }, { status: 400 }), "own parse error");
  // A data object is structured information, not exception text, and so is a string under another code.
  await keep(Response.json({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error", data: { a: 1 } }, id: null }, { status: 400 }), "object data");
  await keep(Response.json({ jsonrpc: "2.0", error: { code: -32020, message: "Bad Request", data: "kept" }, id: 1 }, { status: 400 }), "other code");
  await keep(Response.json({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error", data: "kept" }, id: null }, { status: 200 }), "other status");
  await keep(new Response("-32700 data", { status: 400, headers: { "Content-Type": "text/plain" } }), "not JSON");
  await keep(new Response("{not json", { status: 400, headers: { "Content-Type": "application/json" } }), "broken JSON");
  const own = await post("{", {});
  assert.equal(own.status, 400);
  assert.equal((await readJson(own)).error.message, "Parse error: Invalid JSON");
});

test("W2c: the SDK handler's answer on /mcp passes through withoutExceptionText", () => {
  // The SDK's own catch path cannot be reached from outside, so W2 and W2b test the function
  // directly; this pins the wiring, so removing the wrapper at the call site fails a test.
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  assert.match(src, /const handled = await withoutExceptionText\(await createMcpHandler\(/);
});

// Outside read 2026-12-06 (Tek-955). M1: a _meta client-capabilities tree past the depth limit made the
// SDK's header classifier overflow the stack inside the Worker's own refusal, and the RangeError left
// fetch without an answer or the security headers. M2: a client-capabilities object with thousands of
// keys made the schema library's intersection merge quadratic. Both failed against 1.15.15.
const PV_KEY = "io.modelcontextprotocol/protocolVersion";
const CC_KEY = "io.modelcontextprotocol/clientCapabilities";
const LIST_HEADERS = { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/list" };
const manyKeys = (n: number, leaf = "1") => "{" + Array.from({ length: n }, (_, i) => `"${i.toString(36)}":${leaf}`).join(",") + "}";
const modernList = (capabilities: string) =>
  `{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"_meta":{"${PV_KEY}":"2026-07-28","${CC_KEY}":${capabilities}}}}`;

test("M1: a deep _meta client-capabilities tree reads -32602 with the security headers, never an exception", async () => {
  for (const depth of [100, 1000, 3000, 10000]) {
    const meta = `{"${PV_KEY}":"2026-07-28","${CC_KEY}":{"elicitation":{"form":${nestedObjects(depth)}}}}`;
    const cases: [string, string, Record<string, string>][] = [
      ["tools/list", `{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"_meta":${meta}}}`, LIST_HEADERS],
      ["tools/call", `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_page","arguments":{"path":"/"},"_meta":${meta}}}`, MODERN],
    ];
    for (const [label, raw, headers] of cases) {
      const where = `${label}, ${depth} levels`;
      const res = await post(raw, headers);
      const text = await res.text();
      assert.equal(res.status, 200, where);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff", where + ": the security headers are set");
      const body = JSON.parse(text);
      assert.equal(body.id, 1, where);
      assert.equal(body.error.code, -32602, where);
      assert.equal(body.error.message, "Invalid params: params are nested more than 64 levels deep", where);
      assert.doesNotMatch(text, /RangeError|call stack/, where);
    }
  }
});

test("M1b: a deep tree of arrays is answered without a RangeError, within and past the key limit", async () => {
  // The classifier overflowed the stack on this shape at 3 000 levels (round 3 of the independent check,
  // 2026-12-06), and the catch in ownAnswer answers it. Since Tek-1054 an array element counts as a key, so
  // 1 000, 3 000 and 10 000 levels are refused at the key limit before ownAnswer. With this request shape
  // the params hold 5 object keys plus depth - 1 array elements, so 990 levels (994 keys, within the limit
  // of 1 000) is the case that still goes through ownAnswer and the classifier. At that depth the classifier
  // does not throw (measured 2026-12-21) and its own _meta envelope error wins, as a header-level answer does.
  for (const depth of [990, 1000, 3000, 10000]) {
    const arrays = "[".repeat(depth) + "]".repeat(depth);
    const res = await post(modernList(`{"elicitation":{"form":${arrays}}}`), LIST_HEADERS);
    const text = await res.text();
    assert.equal(res.headers.get("x-content-type-options"), "nosniff", `${depth} levels`);
    assert.doesNotMatch(text, /RangeError|call stack/, `${depth} levels`);
    const error = JSON.parse(text).error;
    if (depth + 4 <= 1000) {
      assert.equal(res.status, 400, `${depth} levels`);
      assert.equal(error.code, -32602, `${depth} levels`);
      assert.match(error.message, /^Invalid _meta envelope/, `${depth} levels`);
    } else {
      assert.equal(res.status, 200, `${depth} levels`);
      assert.equal(error.message, "Invalid params: params are nested more than 64 levels deep", `${depth} levels`);
    }
  }
});

test("M2: a request whose params hold more than 1 000 object keys is refused before any schema runs", async () => {
  const initialize = (capabilities: string) =>
    `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":${capabilities},"clientInfo":{"name":"a","version":"1"}}}`;
  const big = `{"elicitation":{"form":${manyKeys(7800)}}}`;
  const cases: [string, string, Record<string, string>][] = [
    ["legacy initialize", initialize(big), {}],
    ["2026-07-28 tools/list", modernList(big), LIST_HEADERS],
    // The one exception to the header-first order (C3 finding 13): the classifier runs the same schema,
    // so a key-limit refusal is answered before it and a disagreeing Mcp-Method does not win.
    ["2026-07-28 tools/list with a disagreeing Mcp-Method", modernList(big), { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call" }],
  ];
  for (const [label, raw, headers] of cases) {
    assert.ok(raw.length < 65536, label + ": the body is under the body cap");
    const res = await post(raw, headers);
    const body = await readJson(res);
    assert.equal(res.status, 200, label);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff", label);
    assert.equal(body.id, 1, label);
    assert.equal(body.error.code, -32602, label);
    assert.equal(body.error.message, "Invalid params: params hold more than 1000 object keys", label);
  }
});

test("M2b: the key limit counts every object key in params, and 1 000 keys still pass", async () => {
  // params holds _meta, the two _meta keys and experimental: four keys before the generated ones. Each
  // experimental member must be an object, and an empty one adds no key.
  const atLimit = await readJson(await post(modernList(`{"experimental":${manyKeys(996, "{}")}}`), LIST_HEADERS));
  assert.equal(atLimit.error, undefined, "1 000 keys: " + JSON.stringify(atLimit.error));
  assert.ok(Array.isArray(atLimit.result.tools), "1 000 keys: the tool list is answered");
  const overLimit = await readJson(await post(modernList(`{"experimental":${manyKeys(997, "{}")}}`), LIST_HEADERS));
  assert.equal(overLimit.error.message, "Invalid params: params hold more than 1000 object keys", "1 001 keys");
});

test("M2d: a wide object beside a branch past the depth limit is answered before the classifier too", async () => {
  // The independent check of 2026-12-06: counting keys only in trees within the depth limit left this
  // shape to the classifier, which ran the quadratic merge (36.5 ms at 8 000 keys against about 2 to 3 ms).
  const deepWide = modernList(`{"elicitation":{"form":{"deep_":${nestedObjects(65)},${manyKeys(2000).slice(1)}}}`);
  const disagreeing = { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call" };
  const refused = await readJson(await post(deepWide, disagreeing));
  assert.equal(refused.error.code, -32602, "the classifier did not run, so the header error does not win");
  assert.equal(refused.error.message, "Invalid params: params are nested more than 64 levels deep", "the depth message is kept");
  // Control: a deep tree within the key limit still gets the header error first (C3 finding 13).
  const narrow = await post(modernList(`{"experimental":{"deep_":${nestedObjects(65)}}}`), disagreeing);
  assert.equal(narrow.status, 400);
  assert.equal((await readJson(narrow)).error.code, -32020);
});

test("M2e: an array element counts as a key, so a wide array of empty objects is refused before any schema runs (Tek-1054)", async () => {
  // Strix deep run 2026-12-21: an array of 16 000 empty objects held no object key, passed the key limit and made the
  // schema report one issue per element, about 32 700 issues for one body under the 64 KiB cap.
  const arrayOf = (n: number) => "[" + Array.from({ length: n }, () => "{}").join(",") + "]";
  const wideBody = modernList(`{"experimental":{"x":${arrayOf(16000)}}}`);
  assert.ok(wideBody.length < 65536, "the body is under the body cap");
  const wide = await readJson(await post(wideBody, LIST_HEADERS));
  assert.equal(wide.error.code, -32602);
  assert.equal(wide.error.message, "Invalid params: params hold more than 1000 object keys");
  const narrow = await readJson(await post(modernList(`{"experimental":{"x":${arrayOf(10)}}}`), LIST_HEADERS));
  assert.notEqual(narrow.error?.message, "Invalid params: params hold more than 1000 object keys", "ten elements stay under the limit");
});

test("M2c: a notification or a client's response holding more than 1 000 object keys gets the plain 400", async () => {
  const bodies: [string, string, string][] = [
    ["notification", `{"jsonrpc":"2.0","method":"notifications/initialized","params":${manyKeys(2000)}}`, "params hold"],
    ["result", `{"jsonrpc":"2.0","id":1,"result":${manyKeys(2000)}}`, "result holds"],
    ["error.data", `{"jsonrpc":"2.0","id":"x","error":{"code":1,"message":"m","data":${manyKeys(2000)}}}`, "error holds"],
  ];
  for (const [label, raw, subject] of bodies) {
    for (const [lane, headers] of [["legacy", {}], ["2026-07-28", { "MCP-Protocol-Version": "2026-07-28" }]] as [string, Record<string, string>][]) {
      const where = `${label}, ${lane} lane`;
      const res = await post(raw, headers);
      const body = JSON.parse(await res.text());
      assert.equal(res.status, 400, where);
      assert.equal(body.error.code, -32600, where);
      assert.equal(body.error.message, `Invalid Request: ${subject} more than 1000 object keys`, where);
      assert.equal(body.error.data, undefined, where + ": no data field");
    }
  }
});

test("E-C: an index line whose nested-bracket link is followed by text is counted as skipped too", () => {
  const index = parsePageIndex("## A\n- [Optional[T]](https://turva.dev/optional.md): a typed page\n- [List[T]](https://turva.dev/list.md)\n- [fine](https://turva.dev/fine.md): described\n");
  assert.equal(index.count, 1);
  assert.equal(index.skipped_links, 2);
});
