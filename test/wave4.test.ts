import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import worker, { SERVICES, parsePageIndex } from "../src/index.ts";

// Wave 1 of the 2026-12-06 outside read (K2, K3, K13, K16): each case except the legacy-lane pin failed
// against the code before its fix.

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
async function outputSchema(tool: string): Promise<any> {
  const r = await readJson(await post(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } }), { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/list" }));
  return r.result.tools.find((t: any) => t.name === tool).outputSchema;
}
const deliverable = (id: string): string => String(SERVICES.services.find((s) => s.id === id)!.deliverable);

// Outside read 2026-12-07, SK15: Tek-317 promises a fix instruction for every finding, so the reason to leave a gap
// open comes in addition to the fix and never in its place, as on the site's audit page.
test("SK15: the audit deliverable gives every finding a fix instruction and the reason only in addition to it", () => {
  const text = deliverable("audit");
  assert.match(text, /for each finding, a concrete fix instruction and, where leaving the gap open is justified, the reason as well/);
  assert.doesNotMatch(text, /or the reason the gap is left open/);
});

// Outside read 2026-12-07, SK16: the README named five test files when there were six.
test("SK16: the README names every test file under test/", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  const line = readme.split("\n").find((l) => l.includes("which discovers the test files itself")) || "";
  const files = readdirSync(new URL("./", import.meta.url)).filter((f) => f.endsWith(".test.ts")).sort();
  assert.ok(files.length >= 6, `test files read: ${files.length}`);
  for (const f of files) assert.ok(line.includes("`test/" + f + "`"), `README does not name test/${f}`);
  assert.equal((line.match(/`test\/[^`]+\.test\.ts`/g) || []).length, files.length, "README names no file that is not there");
});

test("K3: the MCP server security test retest carries the day-you-choose term and the lapse", () => {
  const text = deliverable("mcp-server-security-test");
  assert.match(text, /One retest of the reported findings within 30 days of the report, on a day you choose in writing in advance\. If you choose no day, the retest lapses\./);
});

test("K13 n6: the markdown description says the cap is on the source bytes and invalid bytes can make the text longer", async () => {
  const description: string = (await outputSchema("get_page")).properties.markdown.description;
  assert.doesNotMatch(description, /at most 262144 bytes\.?$/);
  assert.match(description, /262144 bytes of the page source/);
  assert.match(description, /U\+FFFD/);
  // A full-size source with one invalid byte: the cap holds on the source, bytes is measured on the returned text.
  const source = new Uint8Array(262_144).fill(0x61);
  source[0] = 0xff;
  const site = { async fetch() { return new Response(source, { status: 200, headers: { "Content-Type": "text/markdown" } }); } };
  const body = JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "get_page", arguments: { path: "/big.md" }, _meta: META } });
  const out = (await readJson(await post(body, MODERN, { SITE: site } as unknown as Env))).result.structuredContent;
  assert.equal(out.bytes, 262_144 - 1 + 3, "the invalid byte becomes three bytes of U+FFFD");
});

test("K13 n5: skipped_links names every reason that is counted, nested brackets included", async () => {
  const lines = [
    "## A",
    "- [ok](https://turva.dev/ok.md)",
    "- [other host](https://example.com/x.md)",
    "- [refused path](https://turva.dev/" + "a".repeat(600) + ".md)",
    "- [feed](https://turva.dev/feed.xml)",
    "- [query](https://turva.dev/q.md?x=1)",
    "- [fragment](https://turva.dev/f.md#x)",
    "- [again](https://turva.dev/ok.md)",
    "- [Optional[T]](https://turva.dev/o1.md)",
    "- [List[T]](https://turva.dev/o2.md): text",
  ];
  const index = parsePageIndex(lines.join("\n") + "\n");
  assert.equal(index.count, 1);
  assert.equal(index.skipped_links, 8, "the repeat, five link reasons and two nested-bracket lines");
  const description: string = (await outputSchema("get_page_index")).properties.skipped_links.description;
  for (const reason of [/another host/, /file that is not a page/, /query string or a fragment/, /links twice/, /limit of 500 pages/, /nested square brackets/]) {
    assert.match(description, reason);
  }
});

test("K13 n4: the legacy initialize answers with the final message as its first SSE event, no priming event", async () => {
  // This pins today's behaviour and is green before and after the wave: the legacy lane is the Agents SDK adapter
  // (Tek-895), so a later SDK change that adds a priming event (MCP 2025-11-25 Transports SHOULD) is noticed here.
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  const res = await post(body, {});
  assert.match(res.headers.get("content-type") ?? "", /text\/event-stream/);
  const first = (await res.text()).split(/\r?\n\r?\n/)[0]!;
  assert.doesNotMatch(first, /^id:/m, "no event id, so no priming event");
  const data = first.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).join("");
  assert.equal(JSON.parse(data).id, 1, "the first event already holds the response");
});

// The facts.json names as of 2026-12-07. A standalone checkout (this repository's CI) has no facts.json beside it, so the
// test compares with this copy there; where facts.json is present the copy itself must equal it, so it cannot drift (QA 1, QA1-03).
const FACTS_SERVICE_NAMES: [string, string][] = [
  ["audit", "Audit"],
  ["advisory", "Advisory"],
  ["implementation", "Implementation"],
  ["mcp-server-security-test", "MCP server security test"],
  ["agent-operations", "Agent operations"],
  ["mcp-server-design", "MCP server design"],
];

test("K16: every service display name equals the facts.json name for the same id", () => {
  let facts: any;
  try {
    facts = JSON.parse(readFileSync(new URL("../../turva-worker/tools/facts.json", import.meta.url), "utf8"));
  } catch {
    facts = undefined;
  }
  if (facts !== undefined) {
    assert.deepEqual((facts.services as { id: string; name: string }[]).map((s) => [s.id, s.name]), FACTS_SERVICE_NAMES, "the copy in this test equals facts.json");
  }
  const names = new Map<string, string>(FACTS_SERVICE_NAMES);
  let compared = 0;
  for (const s of SERVICES.services) {
    if (!names.has(s.id)) continue;
    compared += 1;
    assert.equal(s.name, names.get(s.id), `service ${s.id}`);
  }
  assert.ok(compared >= 6, `compared ${compared} names`);
});
