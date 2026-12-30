import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/index.ts";
import { ctx } from "../test-support/context.ts";

// The outside read of 2026-12-30. K1: get_contact gives the legal page's sentence on the copies that outlast the thirty days. K10:
// search_pages states the word rule in the order in which the site applies it. Its error message is read in tek1083-search-pages.test.ts.
// K4: every price of turva.dev excludes VAT, and no boolean or sentence of this server says the opposite.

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

test("K1: get_contact follows the thirty-day deletion sentence with the one on the copies that outlast it", async () => {
  const answer = await rpc("tools/call", { name: "get_contact", arguments: {} });
  const want = "it is deleted from them within thirty days of the engagement closing. Some copies can outlast that, as described below for backups and in the sections AI tools and Where the work runs. The engagement closes on the day";
  assert.ok(answer.structuredContent.privacy.client_material.some((p: string) => p.includes(want)));
  assert.ok(answer.content[0].text.includes(want), "the text form of the answer too");
});

/** The values of the VAT booleans of a parsed answer, at any depth. */
function vatBooleans(value: unknown): unknown[] {
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) => [...(/^vat_?included$/i.test(key) ? [child] : []), ...vatBooleans(child)]);
}

test("K4: the services answer and the server card say that prices exclude VAT, and no sentence says that they include it", async () => {
  const answer = await rpc("tools/call", { name: "get_services", arguments: {} });
  assert.deepEqual(vatBooleans(answer.structuredContent), [false]);
  const card = await worker.fetch(new Request("https://mcp.turva.dev/mcp/server-card"), {} as Env, ctx);
  assert.equal(card.status, 200);
  assert.deepEqual(vatBooleans(await card.json()), [false]);
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  // The one hit is the description of the field itself.
  assert.deepEqual(src.match(/\b(?:includ\w+|incl?\.?)\s+VAT\b|\bVAT\s+(?:is\s+|are\s+)?included\b/gi), ["include VAT"]);
  assert.ok(src.includes("Whether the prices include VAT. False means every price excludes VAT."));
});

test("K10: search_pages says in its parameter and its description that the ends of a word are cut before its length counts", async () => {
  const { tools } = await rpc("tools/list");
  const search = tools.find((t: { name: string }) => t.name === "search_pages");
  assert.ok(search.inputSchema.properties.query.description.includes("At least one word must have two or more code units left once the characters that are not letters or numbers are cut from its ends."));
  assert.ok(search.description.includes("when no word of the query has at least two UTF-16 code units left once the characters that are not letters or numbers are cut from its ends, or when"));
});
