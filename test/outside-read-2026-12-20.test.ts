import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { SERVICES, AGENT_READINESS, CONTACT, parsePageIndex, stripClosingHashes } from "../src/index.ts";

// Outside review 2026-12-20 (Tek-1045), verified findings MCP-1, MCP-3, MCP-5, MCP-6, MCP-7 and MCP-8. The patterns name
// each sentence in the words the site uses, so a later edit that drops or rewords one fails here before a deploy.
// Whether the price date equals the site's PRICE_VALID_UNTIL is read by tools/verify.mjs, which sees both repos.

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
async function rpc(method: string): Promise<Record<string, any>> {
  const r = await worker.fetch(new Request("https://mcp.turva.dev/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": method },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { _meta: META } }),
  }), {} as Env, ctx);
  assert.equal(r.status, 200, method + " is answered");
  return (await r.json() as { result: Record<string, any> }).result;
}

test("MCP-1: the audit carries the hostname rule, the question count, the three assistants and the work method", () => {
  const audit = SERVICES.services.find((s) => s.id === "audit");
  assert.ok(audit, "the audit is in the catalogue");
  assert.match(audit.summary, /Each hostname named in the written scope is one target: a site and its API count as two on different hostnames and one on the same\./);
  assert.match(audit.deliverable, /I put each of 20 recorded questions to all three assistants named in the written scope\./);
  assert.match(audit.deliverable, /I read the finished report and approve it before it is sent\. I do not reproduce each finding by hand\./);
  assert.match(SERVICES.pricing_note, /Listed prices exclude VAT and are valid until \d{4}-\d{2}-\d{2}\./);
});

test("MCP-1d: the MCP server security test and active security testing carry the report template and work method sentences of their site pages", () => {
  const mcpTest = SERVICES.services.find((s) => s.id === "mcp-server-security-test");
  assert.ok(mcpTest, "the MCP server security test is in the catalogue");
  // Tek-1064 (2026-12-22): the test is for a server that requires authentication, as its section on the services page says.
  assert.match(mcpTest.summary, /^On request\. One MCP server that requires authentication, .* A server without authentication is quoted separately\./);
  assert.match(mcpTest.deliverable, /The report follows a fixed template from turva\.dev that holds no client material\. By default Claude fills it in and checks it against the test's records\. I read and approve it before it is sent, without reproducing findings by hand\./);
  const active = SERVICES.quoted_add_ons.find((s) => s.id === "active-security-testing");
  assert.ok(active, "active security testing is in the catalogue");
  assert.match(active.summary, /By default Claude checks each finding against the test's records, marks what it cannot confirm and writes the report\. I read and approve it before it is sent, without reproducing each finding by hand\./);
});

test("MCP-3: the scanner note says Cloudflare also hosts the site and links the raw response whose date is the measurement date", () => {
  const scan = AGENT_READINESS.scans[0]!;
  assert.match(scan.note, /Cloudflare runs the scanner and also hosts this site, and scanner results can change\./);
  const url = /https:\/\/turva\.dev\/evidence\/isitagentready-turva-dev-(\d{4}-\d{2}-\d{2})\.json/.exec(scan.note);
  assert.ok(url, "the raw response is an absolute turva.dev evidence address");
  assert.equal(url[1], AGENT_READINESS.measured_at, "the address carries the measurement date of the reading");
});

test("MCP-5: every compiled-data tool says it makes no network request, and the server description names the page index", async () => {
  const list = await rpc("tools/list");
  const byName = new Map<string, string>((list.tools as { name: string; description: string }[]).map((t) => [t.name, t.description]));
  for (const name of ["get_services", "get_agent_readiness", "get_security_evidence", "get_principles", "get_contact"]) {
    assert.match(byName.get(name) ?? "", /It makes no network request/, name);
  }
  const d = await rpc("server/discover");
  const info = d._meta["io.modelcontextprotocol/serverInfo"];
  assert.match(info.description, /the page index, the site search and the markdown of pages on turva\.dev\./);
});

test("MCP-6: the contact data carries the weekend term, the report language and the no-subcontractor sentence", () => {
  assert.match(CONTACT.first_reply, /Weekends: no guaranteed response time\./);
  assert.match(CONTACT.channel_note, /Reports are in English unless we agree on Finnish in the written scope\./);
  assert.match(CONTACT.operator.team, /I do not use subcontractors\./);
});

test("MCP-7: the A2A discovery category is declared and the server log sentence names the query string", () => {
  assert.deepEqual(Object.keys(AGENT_READINESS.scans[0]!.categories), ["discoverability", "content", "bot_access_control", "api_auth_mcp_a2a_discovery", "commerce"]);
  assert.equal(AGENT_READINESS.scans[0]!.categories.api_auth_mcp_a2a_discovery, "100/100");
  assert.match(CONTACT.privacy.server_logs[0]!, /requested path and query string\./);
});

// MCP-8: the Agent endpoints section is skipped in every CommonMark heading form, not only the canonical "## Agent endpoints".
const ENDPOINT_FORMS: [string, string][] = [
  ["one leading space", " ## Agent endpoints"],
  ["three leading spaces", "   ## Agent endpoints"],
  ["a closing sequence", "## Agent endpoints ##"],
  ["a closing sequence of one #", "## Agent endpoints #"],
  ["bold", "## **Agent endpoints**"],
  ["underscore emphasis", "## __Agent endpoints__"],
  ["bold with a closing sequence", "## **Agent endpoints** ##"],
];
for (const [label, heading] of ENDPOINT_FORMS) {
  test("MCP-8: parsePageIndex skips the Agent endpoints section written with " + label, () => {
    const index = parsePageIndex("## Pages\n- [Home](https://turva.dev/index.md)\n" + heading + "\n- [Auth](https://turva.dev/auth.md)\n- [x402](https://turva.dev/x402)\n");
    assert.deepEqual(index.sections, [{ title: "Pages", pages: [{ path: "/index.md", title: "Home" }] }]);
    assert.equal(index.count, 1);
  });
}

test("MCP-8: a heading that only contains the words, a four-space indented line or a hash inside the title is not read as that section", () => {
  assert.equal(parsePageIndex("## Agent endpoints and more\n- [A](https://turva.dev/a.md)\n").count, 1);
  // Four leading spaces is an indented code block in CommonMark, not a heading, so the section before it continues.
  const code = parsePageIndex("## Pages\n    ## Agent endpoints\n- [A](https://turva.dev/a.md)\n");
  assert.deepEqual(code.sections.map((s) => s.title), ["Pages"]);
  assert.equal(code.count, 1);
  // A hash that is part of the title is kept; only a closing sequence after a space is dropped.
  assert.deepEqual(parsePageIndex("## C# guides\n- [A](https://turva.dev/a.md)\n").sections.map((s) => s.title), ["C# guides"]);
});

// Independent check 2026-12-20, F1: the price date sentence follows the quote line as its own sentence.
test("F1: the price validity sentence is a sentence of its own after the quote line", () => {
  assert.match(SERVICES.pricing_note, /Request a quote: turva\.dev\. Listed prices exclude VAT and are valid until 2027-06-30\./);
});

// Independent check 2026-12-20, F2: the heading is read in time linear in the line, also on a long run of spaces.
test("F2: a heading line with a long run of spaces parses quickly, and the closing sequence is removed by index scans", () => {
  const line = "## a" + " ".repeat(100000) + "x";
  const started = performance.now();
  const index = parsePageIndex(line + "\n- [A](https://turva.dev/a.md)\n");
  assert.ok(performance.now() - started < 250, "parsePageIndex took too long on a long run of spaces");
  assert.equal(index.count, 1);
  assert.equal(stripClosingHashes("Agent endpoints ##  "), "Agent endpoints");
  assert.equal(stripClosingHashes("Agent endpoints\t#"), "Agent endpoints");
  assert.equal(stripClosingHashes("C#"), "C#");
  assert.equal(stripClosingHashes("Guides #2"), "Guides #2");
  assert.equal(stripClosingHashes("##"), "");
});
