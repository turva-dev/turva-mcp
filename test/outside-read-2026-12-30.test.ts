import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/index.ts";
import { ctx } from "../test-support/context.ts";

// The outside read of 2026-12-30. K1: get_contact gives the legal page's sentence on the copies that outlast the thirty days. K10:
// search_pages states the word rule in the order in which the site applies it. Its error message is read in tek1083-search-pages.test.ts.
// K4: every price of turva.dev excludes VAT. No boolean of this server says the opposite, and its sentences on the tax are compared with
// a pinned list.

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

/** The line without its inline tags. The delete repeats until nothing changes, so that no tag is left behind when one stood inside another. */
function withoutInlineTags(line: string): string {
  let prev;
  do { prev = line; line = line.replace(/<\/?(?:a|strong|em|b|i|span|code|abbr|sup|sub|small|nobr|mark)(?=[\s/>])[^>]*>/gi, ""); } while (line !== prev);
  return line;
}

/** Every distinct piece of a source that speaks of the tax: each line but a line comment, inline tags taken out, cut at sentence ends,
 * escaped newlines, double quotes and the other tags. A piece speaks of the tax when it has the word in any letter case, a figure with a
 * % sign beside "Finnish" or "rate", or a figure with the word percent beside both. Two things get past it: a sentence with none of
 * these, and one whose cut leaves only approved pieces. */
function vatSentences(src: string): string[] {
  const pieces = src.split(/\r?\n/).filter((line) => !/^\s*\/\//.test(line))
    .flatMap((line) => withoutInlineTags(line)
      .split(/(?<=[.!?])(?<!(?:incl|excl|inc)\.)\s+|\\n|"|<[^>]*>/i))
    .map((s) => s.trim())
    .filter((s) => /\b(?:vat|tax|taxes|alv)\b|arvonlis/i.test(s) || (/\d\s?%/.test(s) && /\b(?:Finnish|rate)\b/i.test(s)) || (/\d\s?per\s?cent\b/i.test(s) && /\bFinnish\b/i.test(s) && /\brate\b/i.test(s)));
  return [...new Set(pieces)].sort();
}
// Every sentence of the source on the tax, as approved. A new or changed one fails here until it is added to this list on purpose.
const VAT_SENTENCES: string[] = [
  "25,5% for Finnish customers, reverse charge for business customers in another EU member state with a valid VAT ID, no Finnish VAT for customers outside the EU, because the place of supply is outside Finland.",
  "All prices exclude VAT.",
  "EUR, VAT not included, or on request.",
  "False means every price excludes VAT.",
  "For monthly advisory, that fee is the fees paid in the twelve months before the claim, excluding VAT.",
  "Liability is limited to the fee for the engagement excluding VAT, including any add-on bought with it, as one aggregate limit for the whole engagement.",
  "Listed prices exclude VAT and are valid until 2027-06-30.",
  "Looking up a Business ID there, a foreign register ID in that country's open register or a VAT ID in the EU's VIES service sends that ID to the public register or service.",
  "Price in EUR, VAT not included.",
  "Prices exclude VAT.",
  "The Finnish Patent and Registration Office is responsible for its technical maintenance and development, and that Office and the Tax Administration can make entries in it.",
  "The VAT identification number of the business.",
  "The VAT treatment by customer type, the services quoted per engagement and the rule for the add-ons.",
  "The audit, advisory and implementation have fixed list prices in EUR, VAT not included: 25,5% for Finnish customers, reverse charge for business customers in another EU member state with a valid VAT ID, no Finnish VAT for customers outside the EU, because the place of supply is outside Finland.",
  "Whether the prices include VAT."
];
/** The values of the VAT booleans of a parsed answer, at any depth. */
function vatBooleans(value: unknown): unknown[] {
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) => [...(/^vat_?included$/i.test(key) ? [child] : []), ...vatBooleans(child)]);
}

test("K4: the services answer and the server card say that prices exclude VAT, and the sentences on the tax are the approved ones", async () => {
  const answer = await rpc("tools/call", { name: "get_services", arguments: {} });
  assert.deepEqual(vatBooleans(answer.structuredContent), [false]);
  const card = await worker.fetch(new Request("https://mcp.turva.dev/mcp/server-card"), {} as Env, ctx);
  assert.equal(card.status, 200);
  assert.deepEqual(vatBooleans(await card.json()), [false]);
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  assert.deepEqual(vatSentences(src), VAT_SENTENCES);
});

test("K10: search_pages says in its parameter and its description that the ends of a word are cut before its length counts", async () => {
  const { tools } = await rpc("tools/list");
  const search = tools.find((t: { name: string }) => t.name === "search_pages");
  assert.ok(search.inputSchema.properties.query.description.includes("At least one word must have two or more code units left once the characters that are not letters or numbers are cut from its ends."));
  assert.ok(search.description.includes("when no word of the query has at least two UTF-16 code units left once the characters that are not letters or numbers are cut from its ends, or when"));
});

// Added 2026-12-31 (Tek-1120, Tek-1122): get_contact's sentences on a deleted repository and on the sessions that Anthropic keeps, its field
// descriptions, and the list prices of the services catalogue against those of the server card and of its description.
test("get_contact: the outreach records say that a deleted repository can be restored, and three field descriptions say what the field holds", async () => {
  const { privacy } = (await rpc("tools/call", { name: "get_contact", arguments: {} })).structuredContent;
  assert.ok(privacy.outreach_records.some((p: string) => p.endsWith("from turva.dev's backups within 16 weeks after that. A deleted repository can be restored for 90 days.")));
  // 2027-01-01 (Tek-1059): the server logs say that the old private repository is deleted, with the same words as the legal page.
  assert.ok(privacy.server_logs.some((p: string) => p.includes("On 1 January 2027 turva.dev moved to a repository without those addresses and deleted the old one. A deleted repository can be restored for 90 days.")));
  // Tek-1122: how long Anthropic keeps the sessions of the outreach, and the exceptions, in one paragraph.
  assert.ok(privacy.outreach_records.some((p: string) => p.startsWith("Within the Claude app, turva.dev does this work in Claude Code.") && p.includes("a retention period of 30 days")
    && p.includes("a deleted conversation leaves Anthropic's back-end storage systems within 30 days. If Anthropic's systems flag a chat or session as violating its Usage Policy, inputs and outputs are kept for up to two years, and their trust and safety classification scores for up to seven years.") && p.endsWith("as necessary to combat violations of its Usage Policy.")));
  const { tools } = await rpc("tools/list");
  const fields = tools.find((t: { name: string }) => t.name === "get_contact").outputSchema.properties.privacy.properties;
  // The field also covers a company that nobody has written to, and the site sets no cookies of its own.
  assert.match(privacy.outreach_records.join(" "), /If turva\.dev never wrote to the person/);
  assert.match(fields.outreach_records.description, /a company researched for outreach/);
  assert.match(privacy.cookies.join(" "), /This site sets no cookies of its own\./);
  for (const name of ["overview", "cookies"]) assert.doesNotMatch(fields[name].description, /\bsets\b/, name);
});

test("the services catalogue gives the prices of the server card, service by service", async () => {
  const res = await worker.fetch(new Request("https://mcp.turva.dev/mcp/server-card"), {} as Env, ctx);
  assert.equal(res.status, 200);
  const card = await res.json() as { serverInfo: { description: string }; _meta: { pricing: Record<string, any>; bundledImplementation: { name: string; price: number }[] } };
  const catalogue = (await rpc("tools/call", { name: "get_services", arguments: {} })).structuredContent;
  const prices = (list: { id: string; price: unknown }[]) => Object.fromEntries(list.filter((s) => typeof s.price === "number").map((s) => [s.id, s.price]));
  const inCard = Object.fromEntries(Object.entries(card._meta.pricing).filter(([, v]) => v && typeof v.price === "number").map(([id, v]) => [id, v.price]));
  assert.deepEqual(Object.keys(inCard).sort(), ["advisory", "audit", "implementation"], "the services that have a list price");
  assert.deepEqual(prices(catalogue.services), inCard);
  const addOns = (list: { name: string; price: number }[]) => list.map((s) => [s.name, s.price]);
  assert.equal(card._meta.bundledImplementation.length, 1, "one add-on has a list price");
  assert.deepEqual(addOns(catalogue.bundled_implementation), addOns(card._meta.bundledImplementation));
  const inProse = [...card.serverInfo.description.matchAll(/€(\d+(?:[.,]\d+)*)/g)].map((m) => Number(m[1]!.replace(/,/g, "")));
  assert.deepEqual(inProse, card._meta.bundledImplementation.map((s) => s.price), "the server description names the price of the add-on and no other");
});
