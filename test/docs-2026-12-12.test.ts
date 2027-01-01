import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import worker, { CONTACT, SERVICES, parsePageIndex } from "../src/index.ts";
import { ctx } from "../test-support/context.ts";

// Fix session 2026-12-12 (K22 part 1, K23, K3 mirror): documents and descriptions are held against the code they describe.

type Env = Parameters<typeof worker.fetch>[1];
const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
};
const MODERN = { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/call", "Mcp-Name": "get_page" };

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
// PROTOCOL_DOC_OVERRIDE lets a red run point the doc cases at an altered copy of docs/protocol.md.
const protocolDoc = () => (process.env.PROTOCOL_DOC_OVERRIDE ? readFileSync(process.env.PROTOCOL_DOC_OVERRIDE, "utf8") : read("../docs/protocol.md"));
const source = () => read("../src/index.ts");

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
async function toolList(): Promise<any[]> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } });
  const r = await readJson(await post(body, { "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "tools/list" }));
  return r.result.tools;
}

function constantOf(name: string): number {
  const m = new RegExp(`const ${name} = (\\d+);`).exec(source());
  assert.ok(m, `${name} is declared in src/index.ts`);
  return Number(m![1]);
}

// 2026-12-23: the excerpt in the README had stayed behind get_contact, and the summary of the audit did not name its manual review.
test("the README's excerpt of get_contact says what the tool answers", () => {
  const block = /```json\n(\{\s*"email"[\s\S]*?\n\})\n```/.exec((read("../README.md") + "\n" + read("../docs/reference.md")).replace(/\r\n/g, "\n"));
  assert.ok(block, "the README shows an excerpt");
  const excerpt = Object.entries(JSON.parse(block![1]));
  assert.ok(excerpt.length > 3);
  for (const [key, value] of excerpt) assert.deepEqual((CONTACT as Record<string, unknown>)[key], value, key);
});

test("get_services names the manual review and the report in the summary of the audit, and the recorded answers in what it delivers", () => {
  const audit = SERVICES.services.find((s) => s.id === "audit")!;
  assert.match(audit.summary, /public scanner runs .* followed by a manual review and a written report/);
  assert.match(audit.deliverable, /recorded AI questions and answers/);
});

test("K23 R29: docs/protocol.md states the depth and key limits the code enforces", () => {
  const doc = protocolDoc();
  const depth = constantOf("MAX_PARAMS_DEPTH");
  const keys = constantOf("MAX_PARAMS_KEYS");
  const depths = [...doc.matchAll(/more than (\d+) levels deep/g)].map((m) => Number(m[1]));
  const keyLimits = [...doc.matchAll(/more than (\d+) object keys/g)].map((m) => Number(m[1]));
  assert.ok(depths.length >= 2 && keyLimits.length >= 2, "the doc states each limit more than once");
  assert.ok(depths.every((n) => n === depth), `every depth limit in the doc is ${depth}`);
  assert.ok(keyLimits.every((n) => n === keys), `every key limit in the doc is ${keys}`);
});

test("K23 R29: the two messages the doc quotes are what the Worker answers, on both lanes, with the status and code the doc gives", async () => {
  const doc = protocolDoc();
  const depthMessage = /`(Invalid params: params are nested more than \d+ levels deep)`/.exec(doc)?.[1];
  const keysMessage = /`(Invalid params: params hold more than \d+ object keys)`/.exec(doc)?.[1];
  assert.ok(depthMessage && keysMessage, "the doc quotes both messages");
  assert.match(doc, /receive `200` and error `-32602` on both lanes/);
  const wide: Record<string, number> = {};
  for (let i = 0; i < 1001; i += 1) wide["k" + i] = 0;
  let deep: Record<string, unknown> = wide;
  for (let i = 0; i < 65; i += 1) deep = { d: deep };
  const cases: [string, Record<string, unknown>, string][] = [
    ["flat keys", { name: "get_page", arguments: {}, extra: wide, _meta: META }, keysMessage!],
    ["nested and wide", { name: "get_page", arguments: {}, extra: deep, _meta: META }, depthMessage!],
  ];
  for (const [label, params, message] of cases) {
    for (const [lane, headers] of [["current", MODERN], ["legacy", {}]] as const) {
      const res = await post(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params }), headers);
      assert.equal(res.status, 200, `${label} ${lane}`);
      const body = await readJson(res);
      assert.equal(body.error.code, -32602, `${label} ${lane}`);
      assert.equal(body.error.message, message, `${label} ${lane}`);
    }
  }
});

test("K23 R29: the lane rule and the notification and transport refusals in the doc match the code", async () => {
  const doc = protocolDoc();
  const version = /const MODERN_PROTOCOL_VERSION = "([^"]+)";/.exec(source())?.[1];
  assert.ok(version);
  assert.match(doc, new RegExp("exactly `" + version + "`"), "the current lane header value is the one the code compares");
  // A notification nested past the limit gets 400 and -32600 from the Worker, as the doc says.
  let deep: unknown = 1;
  for (let i = 0; i < 70; i += 1) deep = { d: deep };
  const note = await post(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: deep }), MODERN);
  assert.equal(note.status, 400);
  assert.equal((await readJson(note)).error.code, -32600);
  assert.match(doc, /notification whose `params` are nested more than 64 levels deep or hold more than 1000 object keys, which the Worker answers with `400` and error `-32600`/);
  // A body that is not declared as JSON: -32600 on the current lane and -32000 on the legacy lane.
  for (const [lane, headers, code] of [["current", MODERN, -32600], ["legacy", {}, -32000]] as const) {
    const res = await post("{}", { ...headers, "Content-Type": "text/plain" });
    assert.ok(res.status >= 400 && res.status < 500, lane);
    assert.equal((await readJson(res)).error.code, code, lane);
  }
  assert.match(doc, /carries error `-32600` on the current lane and `-32000` on the legacy lane/);
  // A missing Mcp-Method on the current lane: 400 and -32020, as the doc says.
  const missing = await post(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } }), { "MCP-Protocol-Version": version! });
  assert.equal(missing.status, 400);
  assert.equal((await readJson(missing)).error.code, -32020);
});

test("K23 R30: the get_page_index description and the README name only the line forms that are counted", async () => {
  const tool = (await toolList()).find((t) => t.name === "get_page_index");
  const description: string = tool.outputSchema.properties.skipped_links.description;
  // R7/n1 of the rerun of 2026-12-16: the Agent endpoints section is skipped whole (K24), and both texts say so.
  for (const phrase of [/bullet list item/, /\[text\]\(address\)/, /no space or parenthesis/, /numbered list item/, /link with a title/, /reference-style link/, /Agent endpoints section is skipped whole/, /not listed or counted/]) {
    assert.match(description, phrase, String(phrase));
  }
  const readme = (read("../README.md") + "\n" + read("../docs/reference.md"));
  const line = readme.split(/\r?\n/).find((l) => l.startsWith("- `get_page_index` reads `/llms.txt`"))!;
  for (const phrase of [/bullet list item/, /no space or parenthesis/, /numbered list item/, /link with a title/, /reference-style link/, /Agent endpoints section is skipped whole/]) {
    assert.match(line, phrase, "README: " + String(phrase));
  }
  // The counted and the uncounted forms behave as the two texts say.
  const text = [
    "## S",
    "- [ok](https://turva.dev/ok.md)",
    "- [off](https://example.com/x.md)",
    "* [star](https://example.com/y.md)",
    "1. [numbered](https://example.com/z.md)",
    "- [titled](https://example.com/t.md \"Title\")",
    "- [ref][r]",
    "plain [text](https://example.com/p.md)",
  ].join("\n");
  const index = parsePageIndex(text);
  assert.equal(index.count, 1);
  assert.equal(index.skipped_links, 2, "only the bullet items with a plain link are counted");
  // A counted form inside Agent endpoints changes neither number.
  const withEndpoints = parsePageIndex(text + "\n## Agent endpoints\n- [api](https://example.com/api.md)\n- [mcp](https://turva.dev/mcp-page.md)\n");
  assert.equal(withEndpoints.count, 1);
  assert.equal(withEndpoints.skipped_links, 2, "the Agent endpoints section is neither listed nor counted");
});

test("K23 R27: the README CI sentence names the install command ci.yml runs", () => {
  const ci = read("../.github/workflows/ci.yml");
  const run = /^\s*- run: (npm ci[^\r\n]*)$/m.exec(ci)?.[1];
  assert.equal(run, "npm ci --ignore-scripts");
  assert.ok((read("../README.md") + "\n" + read("../docs/reference.md")).includes("The job runs `" + run + "`, then"), "README names the same command");
});

test("K23 R28: no other test file names tools/verify.mjs, which does not exist in the worker repository", () => {
  const files = readdirSync(new URL(".", import.meta.url)).filter((name) => name.endsWith(".test.ts") && name !== "docs-2026-12-12.test.ts");
  assert.ok(files.includes("catalog.test.ts") && files.length > 10, "the test files are read (saw " + files.length + ")");
  for (const name of files) assert.doesNotMatch(read("./" + name), /tools\/verify\.mjs/, name);
});

test("K22 R11: the privacy.overview description promises only what the field holds and names the cookies field", async () => {
  const privacy = (await toolList()).map((t) => t.outputSchema?.properties?.privacy).find(Boolean);
  const description: string = privacy.properties.overview.description;
  assert.doesNotMatch(description, /where cookies are described/);
  assert.match(description, /sibling field cookies/);
  assert.ok("cookies" in privacy.properties, "the sibling field exists");
});

test("K3 R2: the cancellation paragraph of the mirrored terms keeps the sentence ending that points to the terms below", () => {
  const paragraphs: readonly string[] = SERVICES.contract_terms.cancellation_and_refunds;
  assert.ok(paragraphs[0]!.endsWith("Cancellation after the agreed written kickoff is charged for the work already delivered, as set out below."));
  assert.equal(SERVICES.contract_terms.url, "https://turva.dev/legal");
});

// 2026-12-13 (Tek-1001 P1): the closing condition changed, so the date this test pins moved from 2026-12-04 to 2026-12-13.
// 2026-12-22 (Tek-1058): the page-text sentence under intellectual_property moved it again.
test("K3 R2: the terms date is 2026-12-22 in both places the mirror states it", () => {
  const hits = source().match(/Terms last updated:\*\* 2026-12-22/g) ?? [];
  assert.equal(hits.length, 2);
});

test("K2 K9 K10 mirror: the three /legal fields carry the sentences the site now words them with", async () => {
  const terms = SERVICES.contract_terms.intellectual_property;
  // 2026-12-22 (Tek-1058): the last sentence states how the site's public text may be used.
  assert.equal(terms.at(-1), "The live Agent API and the data it returns are turva.dev's. You may read, quote and link them. No other license to them is granted. The site's source code is MIT-licensed. The site's public text may be used for search and AI training, and quoted, or used in AI answers, with credit to Erik Rekola.");
  assert.equal(terms.length, 2);
  const overview: readonly string[] = (CONTACT as any).privacy.overview;
  assert.deepEqual(overview, ["The site does not use analytics cookies, tracking pixels or third-party scripts. Cookies are described under Cookies below."]);
  const transfers: readonly string[] = (CONTACT as any).privacy.international_transfers;
  assert.equal(transfers.at(-1), "For a site that is not on Cloudflare, the validator sends the fixed address instead of the visitor's IP address. turva.dev observed this on the receiving side only at the one test site above.");
  assert.ok(!transfers.some((p) => /For a site outside the EEA/.test(p)), "the old EEA sentence is gone");
  const privacy = (await toolList()).map((t) => t.outputSchema?.properties?.privacy).find(Boolean);
  assert.doesNotMatch(privacy.properties.international_transfers.description, /outside the EEA/);
});
