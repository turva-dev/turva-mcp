import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { parsePageIndex } from "../src/index.ts";
import { ctx } from "../test-support/context.ts";

// The fourth outside read of 2026-12-31 (server 1.17.5). Each test fails on the texts of that version.
type Env = Parameters<typeof worker.fetch>[1];
const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
};
async function rpc(method: string, params: Record<string, unknown> = {}): Promise<any> {
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": method };
  if (typeof params.name === "string") headers["Mcp-Name"] = params.name;
  const r = await worker.fetch(new Request("https://mcp.turva.dev/mcp", {
    method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: META } }),
  }), {} as Env, ctx);
  assert.equal(r.status, 200, method);
  return (await r.json() as { result: any }).result;
}
const outputOf = async (tool: string) => (await rpc("tools/list")).tools.find((t: any) => t.name === tool).outputSchema.properties;

test("K3: get_contact says that an overlapping engagement's restore point is removed within thirty days", async () => {
  const answer = await rpc("tools/call", { name: "get_contact", arguments: {} });
  const forms: [string, string][] = [["the structured answer", answer.structuredContent.privacy.where_the_work_runs.join("\n")], ["the text answer", answer.content[0].text]];
  for (const [form, body] of forms) {
    assert.match(body, /That copy is removed within thirty days of the later engagement closing/, form);
    assert.doesNotMatch(body, /when the later engagement closes/, form);
  }
});

test("K5: a repeated link is counted in the same section too, and the description does not limit it to a later one", async () => {
  const link = "- [Page](https://turva.dev/services.md)";
  const twice = parsePageIndex("## A\n" + link + "\n" + link + "\n");
  assert.deepEqual([twice.count, twice.skipped_links], [1, 1]);
  const later = parsePageIndex("## A\n" + link + "\n\n## B\n" + link + "\n" + link + "\n");
  assert.deepEqual([later.count, later.skipped_links], [1, 2]);
  const description: string = (await outputOf("get_page_index")).skipped_links.description;
  assert.match(description, /every link after the first to a page the index links twice or more/);
  assert.doesNotMatch(description, /after its first section/);
});

test("K6: the descriptions of international_transfers and ai_tools promise what the sections hold", async () => {
  const privacy = (await outputOf("get_contact")).privacy.properties;
  assert.match(privacy.international_transfers.description, /about the providers it names there/);
  assert.doesNotMatch(privacy.international_transfers.description, /each provider/);
  assert.match(privacy.ai_tools.description, /Which AI tools are used/);
  assert.doesNotMatch(privacy.ai_tools.description, /its provider/);
});
