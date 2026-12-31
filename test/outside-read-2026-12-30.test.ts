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
  const includes = /\b(?:includ\w+|incl?\.?)\s+(?:the\s+)?(?:\d+(?:[.,]\d+)?\s?%\s+)?(?:Finnish\s+)?VAT\b|\bVAT[\s-]+(?:of\s+\d+(?:[.,]\d+)?\s?%\s+)?(?:is\s+|are\s+)?(?:included|inclusive)\b/gi;
  assert.deepEqual("Including 25,5% VAT, incl. 25.5 % Finnish VAT, includes the VAT, VAT-inclusive, VAT of 25,5% is included.".match(includes), ["Including 25,5% VAT", "incl. 25.5 % Finnish VAT", "includes the VAT", "VAT-inclusive", "VAT of 25,5% is included"], "the pattern finds each form that names the rate or the country");
  assert.deepEqual(src.match(includes), ["include VAT"]);
  assert.ok(src.includes("Whether the prices include VAT. False means every price excludes VAT."));
});

test("K10: search_pages says in its parameter and its description that the ends of a word are cut before its length counts", async () => {
  const { tools } = await rpc("tools/list");
  const search = tools.find((t: { name: string }) => t.name === "search_pages");
  assert.ok(search.inputSchema.properties.query.description.includes("At least one word must have two or more code units left once the characters that are not letters or numbers are cut from its ends."));
  assert.ok(search.description.includes("when no word of the query has at least two UTF-16 code units left once the characters that are not letters or numbers are cut from its ends, or when"));
});

// Added 2026-12-31 (Tek-1120): get_contact's sentence on a deleted repository and its field descriptions, the VAT rate in the two wordings that
// the source uses, and the list prices of the services catalogue against those of the server card.
test("get_contact: the outreach records say that a deleted repository can be restored, and three field descriptions say what the field holds", async () => {
  const { privacy } = (await rpc("tools/call", { name: "get_contact", arguments: {} })).structuredContent;
  assert.ok(privacy.outreach_records.some((p: string) => p.endsWith("from turva.dev's backups within 16 weeks after that. A deleted repository can be restored for 90 days.")));
  const { tools } = await rpc("tools/list");
  const fields = tools.find((t: { name: string }) => t.name === "get_contact").outputSchema.properties.privacy.properties;
  // The field also covers a company that nobody has written to, and the site sets no cookies of its own.
  assert.match(privacy.outreach_records.join(" "), /If turva\.dev never wrote to the person/);
  assert.match(fields.outreach_records.description, /a company researched for outreach/);
  assert.match(privacy.cookies.join(" "), /This site sets no cookies of its own\./);
  for (const name of ["overview", "cookies"]) assert.doesNotMatch(fields[name].description, /\bsets\b/, name);
});

test("VAT: every place that writes the Finnish rate writes 25,5%", () => {
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  const rates = [...src.matchAll(/\bVAT is (\d+(?:[.,]\d+)?)\s?%|(\d+(?:[.,]\d+)?)\s?% for Finnish customers/g)].map((m) => m[1] ?? m[2]);
  assert.ok(rates.length >= 2, "the source writes the rate (saw " + rates.length + ")");
  assert.deepEqual([...new Set(rates)], ["25,5"]);
});

test("the services catalogue gives the prices of the server card, service by service", async () => {
  const res = await worker.fetch(new Request("https://mcp.turva.dev/mcp/server-card"), {} as Env, ctx);
  assert.equal(res.status, 200);
  const card = await res.json() as { _meta: { pricing: Record<string, any>; bundledImplementation: { name: string; price: number }[] } };
  const catalogue = (await rpc("tools/call", { name: "get_services", arguments: {} })).structuredContent;
  const prices = (list: { id: string; price: unknown }[]) => Object.fromEntries(list.filter((s) => typeof s.price === "number").map((s) => [s.id, s.price]));
  const inCard = Object.fromEntries(Object.entries(card._meta.pricing).filter(([, v]) => v && typeof v.price === "number").map(([id, v]) => [id, v.price]));
  assert.deepEqual(Object.keys(inCard).sort(), ["advisory", "audit", "implementation"], "the services that have a list price");
  assert.deepEqual(prices(catalogue.services), inCard);
  const addOns = (list: { name: string; price: number }[]) => list.map((s) => [s.name, s.price]);
  assert.equal(card._meta.bundledImplementation.length, 1, "one add-on has a list price");
  assert.deepEqual(addOns(catalogue.bundled_implementation), addOns(card._meta.bundledImplementation));
});
