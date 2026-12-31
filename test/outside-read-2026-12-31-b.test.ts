import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { parsePageIndex } from "../src/index.ts";
import { ctx } from "../test-support/context.ts";

// The fifth outside read of 2026-12-31 (server 1.17.6). Each test fails on the texts of that version.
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

test("K2: get_contact names every place where an earlier version of a client file can remain", async () => {
  const answer = await rpc("tools/call", { name: "get_contact", arguments: {} });
  const forms: [string, string][] = [["the structured answer", JSON.stringify(answer.structuredContent.privacy)], ["the text answer", answer.content[0].text]];
  for (const [form, body] of forms) {
    assert.match(body, /Earlier versions of client files can remain in backups, restore points and session records\./, form);
    assert.doesNotMatch(body, /only inside/, form);
  }
});

test("K7: a link to turva.dev with another scheme or port is not listed, and the description of skipped_links says so", async () => {
  for (const address of ["http://turva.dev/x.md", "https://turva.dev:8443/x.md", "https://example.com/x.md"]) {
    const index = parsePageIndex("## A\n- [Page](https://turva.dev/services.md)\n- [Other](" + address + ")\n");
    assert.deepEqual([index.count, index.skipped_links], [1, 1], address);
  }
  const tool = (await rpc("tools/list")).tools.find((t: any) => t.name === "get_page_index");
  assert.match(tool.outputSchema.properties.skipped_links.description, /a link to another host, scheme or port,/);
});
