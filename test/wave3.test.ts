import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { parsePageIndex } from "../src/index.ts";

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
