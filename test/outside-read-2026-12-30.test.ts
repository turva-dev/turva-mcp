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

/** The sentences of a source that hold the word VAT: each line but a line comment, cut at sentence ends, escaped newlines, double quotes and tags. */
function vatSentences(src: string): string[] {
  return src.split(/\r?\n/).filter((line) => !/^\s*\/\//.test(line))
    .flatMap((line) => line.split(/(?<=[.!?])(?<!(?:incl|excl|inc)\.)\s+|\\n|"|<[^>]*>/i)).filter((s) => /\bVAT\b/.test(s));
}
/** What keeps VAT out of a price ("plus VAT", "exclude 25,5% VAT", "VAT not included"), and VAT IDs and company names in Inc., which are no price. In "4,300, inc. VAT" the word is no company name. */
const LEFT_OUT = /(?:\b(?:exclud\w*|excl\.|ex|plus|without|before|no|subject\s+to)|\+)\s+(?:(?:the|any|Finnish|\d+(?:[.,]\d+)?\s?%)\s+)*VAT\b|\bVAT\s+is\s+(?:added|excluded)\b|(?:\bnot|n['’]t|\bnever)\s+includ\w*|, Inc\.(?!\s*(?:(?:the|any|Finnish|\d+(?:[.,]\d+)?\s?%)\s+)*VAT)|\bVAT ID\b/gi;
/** An include-word at most eight words before VAT, "included", "inclusive" or "incl" at most eight words after it, or "with" at most three words before it. */
const TAKEN_IN = /\b(?:includ\w*|inclusive|incl|inc)\b\W*(?:\S+\s+){0,8}\(?VAT\b|\bVAT\b\W*(?:\S+\s+){0,8}(?:included|inclusive|incl)\b|\bwith\s+(?:\S+\s+){0,3}VAT\b/i;
const saysIncluded = (sentence: string) => TAKEN_IN.test(sentence.replace(LEFT_OUT, ""));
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
  const found = (list: string[]) => list.filter((s) => vatSentences(s).some(saysIncluded));
  const wrong = ["Prices include VAT.", "Fees including VAT.", "VAT included.", "incl. VAT", "inc VAT", "Including 25,5% VAT.", "incl. 25.5 % Finnish VAT", "includes the VAT", "VAT-inclusive", "VAT of 25,5% is included.",
    "Prices include Finnish 25,5% VAT.", "(VAT 25,5% included)", "with 25,5% VAT", "Prices include travel and VAT.", "VAT at the Finnish rate of 25,5% is included.", "€4,300 plus support including VAT.", "€4,300, inc. VAT.", "Prices are in EUR, inc. 25,5% VAT.", "€4,300, inc. Finnish VAT.", "€4,300, inc. the 25,5% VAT."];
  const right = ["VAT not included.", "Prices do not include VAT.", "with a valid VAT ID", "excluding VAT, including any add-on bought with it", "€4,300 plus VAT, including one re-scan.",
    "The audit is €4,300 plus VAT and includes one re-scan.", "Card payments go through Stripe, Inc. and prices exclude VAT.", "Prices exclude 25,5% VAT, with one re-scan included.", "The price includes one re-scan, and VAT is added on the invoice.",
    "€4,300 + VAT, one re-scan included.", "Prices are subject to VAT, and one re-scan is included.", "Our prices don't include VAT.", "Prices never include VAT."];
  assert.deepEqual(found(wrong), wrong, "the reading finds each form that puts VAT into the price");
  assert.deepEqual(found(right), [], "and leaves the sentences that keep it out");
  // The one hit is the description of the field itself.
  assert.deepEqual(vatSentences(src).filter(saysIncluded), ["Whether the prices include VAT."]);
  assert.ok(src.includes("Whether the prices include VAT. False means every price excludes VAT."));
});

test("K10: search_pages says in its parameter and its description that the ends of a word are cut before its length counts", async () => {
  const { tools } = await rpc("tools/list");
  const search = tools.find((t: { name: string }) => t.name === "search_pages");
  assert.ok(search.inputSchema.properties.query.description.includes("At least one word must have two or more code units left once the characters that are not letters or numbers are cut from its ends."));
  assert.ok(search.description.includes("when no word of the query has at least two UTF-16 code units left once the characters that are not letters or numbers are cut from its ends, or when"));
});

// Added 2026-12-31 (Tek-1120, Tek-1122): get_contact's sentences on a deleted repository and on the sessions that Anthropic keeps, its field
// descriptions, each percentage in a sentence about VAT, and the list prices of the services catalogue against those of the server card and of its description.
test("get_contact: the outreach records say that a deleted repository can be restored, and three field descriptions say what the field holds", async () => {
  const { privacy } = (await rpc("tools/call", { name: "get_contact", arguments: {} })).structuredContent;
  assert.ok(privacy.outreach_records.some((p: string) => p.endsWith("from turva.dev's backups within 16 weeks after that. A deleted repository can be restored for 90 days.")));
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

test("VAT: every percentage in a sentence about VAT is 25,5", () => {
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  const rates = [...vatSentences(src).flatMap((s) => [...s.matchAll(/(\d+(?:[.,]\d+)?)\s?(?:%|per ?cent\b)/g)]), ...src.matchAll(/(\d+(?:[.,]\d+)?)\s?% for Finnish customers/g)].map((m) => m[1]);
  assert.ok(rates.length >= 2, "the source writes the rate (saw " + rates.length + ")");
  assert.deepEqual([...new Set(rates)], ["25,5"]);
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
