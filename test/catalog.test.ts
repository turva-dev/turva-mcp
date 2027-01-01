import { test } from "node:test";
import assert from "node:assert/strict";
import * as mainModule from "../src/index.ts";
import worker, { SERVICES, PRINCIPLES, AGENT_READINESS, SECURITY_EVIDENCE, CONTACT, SERVER_CARD } from "../src/index.ts";
import { ctx } from "../test-support/context.ts";

// turva-mcp had no test suite until 2026-09-10 (Tek-384). typecheck alone says nothing
// about runtime behaviour, and the two things this server can get wrong in production,
// the routing contract and the service promises, are both cheap to hold here.
//
// The service catalogue is the half a static check can reach: turva-worker/tools/verify.mts
// reads the same promises but only with --live, against the deployed server, so a wrong
// deliverable would ship first and fail afterwards. This file catches it before the deploy.

const noLimiter = {}; // no RATE_LIMITER binding: the documented fail-open path
type Env = Parameters<typeof worker.fetch>[1];
const call = (path: string, opts: { method?: string; headers?: Record<string, string>; env?: Env } = {}) =>
  worker.fetch(
    new Request("https://mcp.turva.dev" + path, { method: opts.method || "GET", headers: opts.headers || {} }),
    opts.env || noLimiter,
    ctx,
  );
const limiter = (success: boolean) => ({ RATE_LIMITER: { limit: async () => ({ success }) } });

test("M1: the discovery routes answer with the endpoint the card points at", async () => {
  for (const path of ["/", "/.well-known/mcp"]) {
    const r = await call(path);
    assert.equal(r.status, 200, path);
    assert.equal(r.headers.get("content-type"), "application/json");
    const b = JSON.parse(await r.text());
    assert.equal(b.name, "turva-mcp");
    assert.equal(b.transport, "streamable-http");
    assert.equal(b.endpoint, "https://mcp.turva.dev/mcp", "the endpoint is the one every card and README names");
    assert.equal(r.headers.get("cache-control"), "public, max-age=3600", path + " may be kept for the hour tools/list is");
  }
  const glama = await call("/.well-known/glama.json");
  assert.equal(glama.status, 200);
  assert.equal(glama.headers.get("cache-control"), "public, max-age=3600");
  assert.equal(JSON.parse(await glama.text()).maintainers[0].email, "info@turva.dev");
  const missing = await call("/no-such-path");
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("content-type"), "text/plain; charset=utf-8", "the 404 names its type");
});

test("M2: the discovery routes serve GET, HEAD and OPTIONS and refuse the rest", async () => {
  // Cloudflare's edge strips a HEAD body in production, so only this test sees whether the
  // Worker itself sends one. Round 20 found this as A1-2: the message promised an empty body
  // and the assertion read only the status.
  for (const path of ["/", "/.well-known/mcp", "/.well-known/glama.json", "/no-such-path"]) {
    const head = await call(path, { method: "HEAD" });
    assert.equal(head.status, path === "/no-such-path" ? 404 : 200, path);
    assert.equal((await head.arrayBuffer()).byteLength, 0, path + ": HEAD is a GET without the body");
  }
  for (const path of ["/", "/.well-known/mcp", "/.well-known/glama.json", "/no-such-path"]) {
    const pre = await call(path, { method: "OPTIONS" });
    assert.equal(pre.status, 204, path);
    assert.equal(pre.headers.get("allow"), "GET, HEAD, OPTIONS", path + ": OPTIONS names the same methods as the 405");
  }
  // Round 16 (C7-1, 2026-09-03): POST and DELETE on / used to answer 200 with the same
  // body while the CORS header promised GET and OPTIONS, so the header was a claim the
  // routing did not keep.
  for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
    const r = await call("/", { method });
    assert.equal(r.status, 405, method + " on a read-only document");
    assert.equal(r.headers.get("allow"), "GET, HEAD, OPTIONS", method + " names what is allowed");
  }
});

test("M3: the discovery routes and the 404 carry the security headers", async () => {
  for (const path of ["/", "/.well-known/glama.json", "/no-such-path"]) {
    const h = (await call(path)).headers;
    assert.equal(h.get("x-content-type-options"), "nosniff", path);
    assert.ok(h.get("content-security-policy"), path + " carries a CSP");
    assert.ok(h.get("referrer-policy"), path + " carries a referrer policy");
  }
});

// M4 proves the 429 code path with a stand-in binding that always refuses. It cannot prove
// the limit itself, because Cloudflare's binding is approximate and counts per location, as
// round 20 measured in TJ-2. protocol.test.ts P11 holds the numbers the answer states.
test("M4: a refusing limiter gets a 429 with the declared window, and the 429 answers with its own path's policy", async () => {
  const denied = await call("/", { env: limiter(false) });
  assert.equal(denied.status, 429);
  assert.equal(denied.headers.get("retry-after"), "60", "the declared window, not a guess");
  assert.match(await denied.text(), /100 requests per 60 seconds/);
  // The limiter runs before path routing. Without the split below the 429 on /mcp answered
  // with the discovery routes' wildcard policy, advertising a GET that /mcp itself refuses.
  const onMcp = await call("/mcp", { env: limiter(false) });
  assert.equal(onMcp.status, 429);
  assert.notEqual(
    onMcp.headers.get("access-control-allow-methods"),
    denied.headers.get("access-control-allow-methods"),
    "/mcp does not answer with the discovery routes' method list",
  );
  const allowed = await call("/", { env: limiter(true) });
  assert.equal(allowed.status, 200, "a request under the limit is served normally");
});

test("M5: a limiter that throws fails open rather than taking the endpoint down", async () => {
  const env = { RATE_LIMITER: { limit: async () => { throw new Error("binding on fire"); } } };
  const r = await call("/", { env });
  assert.equal(r.status, 200, "the documented fail-open path");
  const missing = await call("/", { env: {} });
  assert.equal(missing.status, 200, "a missing binding is the same case");
});

test("M6: every service the catalogue sells has a price and a deliverable", async () => {
  const ids = SERVICES.services.map((s) => s.id);
  assert.deepEqual(ids, ["audit", "advisory", "implementation", "mcp-server-security-test", "agent-operations", "mcp-server-design"]);
  for (const s of SERVICES.services) {
    assert.ok(s.name && s.summary && s.deliverable, s.id + " is fully described");
    assert.ok(typeof s.price === "number" || s.price === "on request", s.id + " carries a price or says on request");
  }
  assert.equal(SERVICES.currency, "EUR");
  assert.equal(SERVICES.vat_included, false);
});

// Astra measured the drift 2026-09-10: the audit deliverable had lost the re-scan within
// 30 days of the report that seven places on turva.dev promise, the advisory deliverable
// had lost the monthly written summary, and the retest of the since-retired Shopify check gave 14 days without the
// day it counts from. A promise carrying a DATE is the kind an agent acts on.
test("M7: the deliverables still carry the dated promises the site makes", async () => {
  const want: [string, RegExp][] = [
    ["audit", /re-scan within 30 days of the report/i],
    ["audit", /round of written follow-up questions/i],
    ["audit", /You choose the day, and if you choose no day, the re-scan lapses\./],
    ["advisory", /monthly re-scan/i],
    ["advisory", /monthly written summary/i],
    ["advisory", /quarterly summary/i],
    // Tek-481 gave the retest window the correction add-on exception and Tek-482 reads it
    // back: without it the window would again count from the report or the first package
    // for a buyer whose fixes arrive later.
    ["audit", /or within 30 days of the delivered corrections when the correction add-on is bought/i],
  ];
  for (const [id, re] of want) {
    const s = SERVICES.services.find((x) => x.id === id);
    assert.ok(s, id + " is in the catalogue");
    assert.match(s.deliverable, re, id + " deliverable keeps " + re.source);
  }
  // /services says in as many words that a higher score is not guaranteed, so the
  // catalogue may not promise the opposite (measured contradiction, 2026-09-09).
  assert.doesNotMatch(JSON.stringify(SERVICES), /each scanner cycle reads higher/i);
  // Round 20 found this as E-2: the measured-result principle promises a higher reading only
  // for the fixes the audit report names, with the tradeoff clause beside it, as the site does.
  // Corrected 2026-09-28 (V08-29): the principle no longer promises "reads higher" at
  // all, so this now checks it matches /agent-readiness-audit.md's own wording instead.
  const principles = JSON.stringify(PRINCIPLES);
  assert.match(principles, /the fixes the audit report names/);
  assert.doesNotMatch(principles, /reads higher/);
  assert.match(principles, /checks each one with the relevant scanner or a direct test/);
});

// Tek-528 (S3): the deliverables were tightened to the same delivery content /services
// states for these four services, so a mirroring drift is caught here instead of only
// by a live read of the deployed server.
test("M8: the deliverables mirror the approved delivery content for the four scoped services", async () => {
  const want: [string, RegExp][] = [
    ["advisory", /runs month to month, and either party can end it by email/i],
    ["advisory", /end it by email before the next month starts/i],
    // 2026-12-14 (Tek-1009 P5): no monthly limit on questions or change reviews, answers the same business day.
    ["advisory", /Questions and change reviews have no monthly limit, and each review covers one named deployment/i],
    // 2026-12-14 (Tek-1010): three working hours, 09:00 to 17:00 Finnish time on business days.
    ["advisory", /answers by email or a shared document to your questions within three working hours/i],
    ["advisory", /Working hours are 09:00 to 17:00 Finnish time on business days, and a question that needs a measurement or a longer read gets a first answer within those three hours with the date of the full answer/i],
    ["implementation", /seven and a half hours/i],
    ["implementation", /agreed as a stated number of business days from the agreed written kickoff/i],
    ["agent-operations", /Within five business days/i],
    ["agent-operations", /ten agreed test scenarios/i],
    ["mcp-server-design", /submission to one agreed MCP registry/i],
    ["mcp-server-design", /accepted, pending or rejected/i],
    ["mcp-server-design", /are not promised/i],
  ];
  for (const [id, re] of want) {
    const s = SERVICES.services.find((x) => x.id === id);
    assert.ok(s, id + " is in the catalogue");
    assert.match(s.deliverable, re, id + " deliverable keeps " + re.source);
  }
  // M4/M8: the registry step is a submission with a recorded status,
  // never a promise that a registry accepts the listing.
  assert.doesNotMatch(JSON.stringify(SERVICES), /publication in MCP registries/i);
  const notes = JSON.stringify(SERVICES.engagement.notes);
  assert.match(notes, /Existing production passwords are not requested/i);
  assert.match(notes, /delegated access agreed in writing in advance/i);
});

// Astra audit 2026-09-28, 3rd round: S00-00 D11 (VAT), V08-N01 (agent-readiness note),
// S00-4.1/P1 (advisory first-month opt-out), V08-N02/V08-4 (implementation "or a direct
// test") and the P2/P4/P6 engagement notes. This file imports the catalogue from source, before any deploy,
// so the wording each decision adds is caught here instead of only by a live read.
test("M9: pricing_note and engagement.notes carry the VAT split and the P2/P4/P6 wording", async () => {
  assert.match(SERVICES.pricing_note, /25,5% for Finnish customers/, "D11: the same three-way VAT split as /services");
  assert.match(SERVICES.pricing_note, /reverse charge for business customers in another EU member state with a valid VAT ID/);
  assert.match(SERVICES.pricing_note, /no Finnish VAT for customers outside the EU, because the place of supply is outside Finland/);
  // 2026-12-14 (round 34 P1): the purchase window lost its serial comma, "with the audit or its report, or after the report".
  assert.match(SERVICES.pricing_note, /The add-on can be bought together with the audit or its report, or after the report and before implementation starts/, "P4");
  const notes = JSON.stringify(SERVICES.engagement.notes);
  assert.match(notes, /how many questions or review pages the work covers/i, "P2");
  assert.match(notes, /Ongoing advisory has no monthly limit on questions or change reviews/i, "Tek-1009 P5");
  assert.doesNotMatch(JSON.stringify(SERVICES), /four (written change )?reviews|unused reviews expire/i, "Tek-1009 P5: no review cap");
  assert.match(notes, /correction add-on covers the complete fix list from an audit, whatever the number of corrections/i, "K2");
  assert.doesNotMatch(notes, /how many fixes/i, "K2: the day-rate sentence must not cover audit fixes");
  assert.doesNotMatch(notes, /Read access is enough/i, "K2: the audit needs no access");
  assert.match(notes, /Dates in the written scope move by the business days spent waiting/i, "P4");
  assert.match(notes, /access counts as arranged when the account named in writing for that access works/i, "P4");
  assert.match(notes, /A fix that fails its re-check is redone at no charge/i, "P4");
  assert.match(notes, /The work is done when the checks named in the written plan pass/i, "P6");
  assert.match(notes, /payment does not depend on an outside scanner.s result/i, "P6");
});

test("M9b: the payment sentence is an entry of its own and the completion note names MCP server design", async () => {
  const notes: readonly string[] = SERVICES.engagement.notes;
  assert.ok(notes.includes("Payment does not depend on an outside scanner's result."), "V3: payment sentence stands alone");
  const completion = notes.filter((n) => /the work is done when the checks named in the written plan pass/i.test(n));
  assert.equal(completion.length, 1, "V3: one completion note");
  assert.match(completion[0]!, /MCP server design/, "V3: completion is scoped to MCP server design");
  assert.doesNotMatch(completion[0]!, /Payment does not depend/, "V3: the two sentences are separate entries");
});

test("M9c: the operator carries the postal address, every scan a date, the add-on its if_access_missing", async () => {
  assert.equal(CONTACT.operator.postal_address, "c/o turva.dev, P.O. Box 999, 42011 YRITYSLOKERO, Finland", "V2");
  // Tek-827: get_contact points an agent that asks for the imprint to the legal page.
  assert.equal(CONTACT.operator.legal_page, "https://turva.dev/legal", "Tek-827");
  for (const scan of SECURITY_EVIDENCE.scans) {
    assert.match((scan as { measured_at?: string }).measured_at ?? "", /^\d{4}-\d{2}-\d{2}$/, "V4: " + scan.provider);
  }
  for (const scan of SECURITY_EVIDENCE.scans.filter((s) => s.provider.startsWith("Internet.nl"))) {
    assert.equal((scan as { measured_at?: string }).measured_at, SECURITY_EVIDENCE.measured_at, "V4: " + scan.provider);
  }
  const addon = SERVICES.bundled_implementation[0] as { if_access_missing?: string };
  assert.equal(addon.if_access_missing, "The add-on is not sold and the report still carries the correction instructions.", "V5");
});

test("M10: advisory keeps the first-month opt-out and implementation the direct-test alternative", async () => {
  const advisory = SERVICES.services.find((s) => s.id === "advisory")!;
  assert.match(advisory.deliverable, /If you are not satisfied with the first month, you can end the retainer by email sent at any time during the first month, up to the day before the second month starts/, "S00-4.1/P1");
  assert.match(advisory.deliverable, /the second and third months are not charged/);
  // The already-approved minimum and the renewal terms are unchanged by the addition.
  assert.equal(advisory.minimum_commitment, "3 months");
  assert.match(advisory.deliverable, /runs month to month, and either party can end it by email/i);
  const implementation = SERVICES.services.find((s) => s.id === "implementation")!;
  // 2026-12-07 (Tek-965 P1, QA3-01): implementation days can be bought without an audit, so the baseline is the audit's or the client's own.
  assert.match(implementation.deliverable, /verifiable in the next scan against the audit baseline or your own measured baseline, or by a direct test/, "V08-N02/V08-4");
});

// Tek-784: active security testing is a quoted add-on, so it is in neither the priced services nor the fixed-price
// bundled list, it carries no number, and it names the audit as the service it needs.
test("M10b: active security testing is a quoted add-on to the audit and not a service or a fixed-price add-on", async () => {
  assert.equal(SERVICES.quoted_add_ons.length, 1);
  const a = SERVICES.quoted_add_ons[0]!;
  assert.equal(a.id, "active-security-testing");
  assert.equal(a.price, "on request", "a quoted add-on never carries a number");
  assert.equal(a.requires, "audit");
  assert.equal(a.sold_separately, false);
  const serviceIds: string[] = SERVICES.services.map((s) => s.id);
  const bundledIds: string[] = SERVICES.bundled_implementation.map((b) => b.id);
  assert.ok(serviceIds.includes(a.requires), "the service it requires exists");
  assert.ok(!serviceIds.includes(a.id), "it is not a service an agent buys on its own");
  assert.ok(!bundledIds.includes(a.id), "it is not a fixed-price add-on");
  assert.match(SERVICES.pricing_note, /quoted_add_ons/, "the pricing note points at the list");
});

test("M11: the agent-readiness note describes the url as the scanner start page, not the reading", async () => {
  // V08-N01: the note used to say the live link "carries the current reading", which
  // implies the link itself shows the score. It opens the scanner's start page instead,
  // matching the homepage's own wording about the same isitagentready.com link.
  assert.match(AGENT_READINESS.note, /opens the scanner.s start page/i);
  assert.match(AGENT_READINESS.note, /does not show the recorded reading itself/i);
  assert.doesNotMatch(AGENT_READINESS.note, /carry the current reading/i);
});

// Tek-886: the legal page and the sample report are mirrored as data. The private workspace runner holds the drift gate against the
// worker.ts source; these cases hold the shape, so a missing key or an empty section fails before the gate is read.
test("M11c: contract_terms holds the twelve subsections and the updates section as non-empty paragraph arrays", async () => {
  const keys = ["applies_to", "scope", "business_days", "deliverables", "payment", "cancellation_and_refunds", "delay", "continuity", "confidentiality", "liability", "intellectual_property", "governing_law", "updates"];
  const ct: Record<string, unknown> = SERVICES.contract_terms;
  assert.deepEqual(Object.keys(ct), ["url", ...keys]);
  assert.equal(ct.url, "https://turva.dev/legal");
  for (const k of keys) {
    const v = ct[k] as string[];
    assert.ok(Array.isArray(v) && v.length > 0 && v.every((p) => typeof p === "string" && p.length > 0), k);
  }
  assert.equal((ct.cancellation_and_refunds as string[]).length, 5, "the cancellation subsection keeps its five paragraphs");
  assert.match((ct.payment as string[]).join(" "), /Payment does not depend on an outside scanner's result/);
  assert.match((ct.liability as string[]).join(" "), /Liability is limited to the fee for the engagement/);
});

test("M11b: sample_report names the sample page, its sections and the nine example findings", async () => {
  const r = SERVICES.sample_report;
  assert.equal(r.url, "https://turva.dev/samples/audit-report");
  assert.equal(SERVICES.services.find((s) => s.id === "audit")!.sample_url, r.url, "the audit service links the same sample");
  assert.equal(r.title, "A sample website and API audit");
  assert.equal(r.fictional, true);
  assert.equal(r.example_findings.length, 9);
  r.example_findings.forEach((f, i) => assert.match(f, new RegExp("^F" + (i + 1) + "\\. ")));
  assert.ok((r.sections as readonly string[]).includes("The findings in detail"));
  assert.equal(new Set(r.sections).size, r.sections.length, "no section is listed twice");
});

test("M12: privacy holds every section of the legal page's Privacy part and the updates section as paragraph arrays, with the links reduced to text and nothing named as left out", async () => {
  // Tek-908: the two sections AI tools in security work and Where the work runs are in, in the page's order, and not_included is gone.
  const keys = ["overview", "roles", "server_logs", "international_transfers", "email", "client_material", "public_site_briefs", "outreach_records", "ai_tools", "ai_tools_in_security_work", "where_the_work_runs", "providers", "data_rights", "cookies", "updates"];
  const p: Record<string, unknown> = CONTACT.privacy;
  assert.deepEqual(Object.keys(p), ["url", ...keys]);
  assert.equal(p.url, "https://turva.dev/legal");
  for (const k of keys) {
    const v = p[k] as string[];
    assert.ok(Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string" && x.length > 0), k);
    assert.ok(v.every((x) => !/\]\(/.test(x)), k + " carries no markdown link");
  }
  assert.equal("not_included" in p, false, "nothing is named as left out any more");
  assert.equal((p.ai_tools_in_security_work as string[]).length, 6);
  assert.equal((p.where_the_work_runs as string[]).length, 6);
  assert.match((p.ai_tools_in_security_work as string[])[0]!, /^The testing in security work runs with DeepSeek V4\.1 Flash, an open-weight model from DeepSeek published under the MIT License\. It runs through Melious AI GmbH in Saarbr/);
  assert.match((p.where_the_work_runs as string[])[0]!, /^Work agreed with a client runs in a virtual machine kept apart from the rest of turva\.dev's workstation/);
});

// 2026-11-22 outside read (P1 and P6): the audit's two-target limit is stated beside its price, and the /legal Updates section,
// which gives the date the terms apply from, is mirrored next to the terms and the privacy sections it dates.
test("M13: the audit service states the two-target limit and the terms and privacy carry the effective date", async () => {
  const audit = SERVICES.services.find((s) => s.id === "audit")!;
  assert.match(audit.summary, /up to two targets named in the written scope, at one fixed price/);
  assert.equal(audit.price, 4300, "the price is unchanged");
  const sections: (readonly string[])[] = [SERVICES.contract_terms.updates, CONTACT.privacy.updates];
  for (const section of sections) {
    const text = section.join("\n");
    assert.match(text, /The terms apply to engagements started on or after the Terms date below/);
    // 2026-12-04 (workspace audit E4, Tek-950): the readability release changed the terms and privacy text, so both dates moved to 2026-12-04.
    // 2026-12-13 (Tek-1001 P1): the retention paragraph counts the audit's re-scan with the retest, so the Terms date moved to 2026-12-13.
    // 2026-12-22 (Tek-1058): the terms state how the text of the public pages may be used, so the Terms date moved again.
    assert.match(text, /\*\*Terms last updated:\*\* 2026-12-22/);
    // 2026-12-10 (Tek-989): the AI tools and Providers paragraphs of the privacy section dropped the Amazon Bedrock route, so the Privacy date moved.
    // 2026-12-13 (Tek-1001 P1): the changed closing sentences sit in the Client material paragraph of the privacy section, so the Privacy date moved too.
    // 2026-12-14 (round 34, Tek-1004): the lawful-basis sentence of the privacy section was reworded when its serial comma went, so the Privacy date moved.
    // 2026-12-20 (Codex no-slop content fixes): the server-log sentence names the query string, so the Privacy date moved again.
    // 2026-12-22 (Tek-1059): the privacy sections name the repository host, the removal of earlier versions and the Claude app, so the Privacy date moved.
    // 2026-12-23 (Tek-1066): the Team plan paragraph says that three more of Anthropic's retention rules apply to that plan, so the Privacy date moved.
    // 2026-12-25 (Tek-1081): the server-log section says that search words go to Cloudflare AI Search.
    // 2026-12-27 (Tek-1095): the AI tools section says that Claude fills in the report of an MCP server security test by default.
    // 2026-12-30 (outside read of 2026-12-28): the paragraph on the virtual machine names the disk images among the routes out of it.
    // 2026-12-30 (outside read of 2026-12-30): the Client material section says where the copies that can outlast the thirty days are described.
    // 2026-12-31 (Tek-1120): the Outreach records section says that a deleted repository can be restored for 90 days.
    // 2026-12-31 (Tek-1122): the same section says how long Anthropic keeps the sessions of the Claude app.
    // 2026-12-31 (Tek-1125): the restore point of an overlapping engagement is removed within thirty days of that engagement closing.
    // 2027-01-01 (Tek-1059): the server-log section says that the old private repository is deleted.
    assert.match(text, /\*\*Privacy last updated:\*\* 2027-01-01/);
  }
});

// Audit round 38, P3 (2026-12-27, Tek-1095): the server card at the address the accepted proposal reserves, the endpoint URL plus /server-card.
// Its specification (ext-server-card, docs/discovery.md, read 2026-12-27) requires the four CORS headers and asks for the media type, the
// hour in Cache-Control, an ETag, a 304 and a rate limit. The workspace check compares the bytes with the copy turva.dev signs.
const CARD_PATH = "/mcp/server-card";
const cardCors = (h: Headers) => ["origin", "methods", "headers"].map((k) => h.get("access-control-allow-" + k)).concat(h.get("access-control-expose-headers"));
const CARD_CORS = ["*", "GET", "Content-Type, If-None-Match", "ETag"];
const CARD_TEXT = JSON.stringify(SERVER_CARD, null, 2);

test("M14: the server card is served beside the endpoint under its own media type, and a client may keep it for an hour", async () => {
  const r = await call(CARD_PATH, { headers: { Accept: "application/mcp-server-card+json" } });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "application/mcp-server-card+json");
  assert.equal(r.headers.get("cache-control"), "public, max-age=3600");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(cardCors(r.headers), CARD_CORS);
  assert.equal(await r.text(), CARD_TEXT);
  const head = await call(CARD_PATH, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("etag"), r.headers.get("etag"));
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  // The other discovery documents keep the policy they have always had.
  assert.deepEqual(cardCors((await call("/")).headers), ["*", "GET, OPTIONS", "Content-Type", null]);
});

test("M15: the card describes the server that answers and leaves tools, resources and prompts to it", async () => {
  const card = JSON.parse(CARD_TEXT);
  for (const key of ["tools", "resources", "prompts"]) assert.equal(key in card, false, key);
  assert.match(card.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/, "reverse DNS with one slash");
  assert.ok(card.description.length >= 1 && card.description.length <= 100, `${card.description.length} characters`);
  assert.deepEqual(card.remotes, [{ type: "streamable-http", url: "https://mcp.turva.dev/mcp" }]);
  const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
  const answer = await worker.fetch(new Request(card.remotes[0].url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2026-07-28", "Mcp-Method": "server/discover" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover", params: { _meta: META } }),
  }), noLimiter, ctx);
  const text = await answer.text();
  const { result } = JSON.parse(/^data: (.*)$/m.exec(text)?.[1] ?? text);
  const live = result._meta["io.modelcontextprotocol/serverInfo"];
  assert.deepEqual(card.serverInfo, { name: live.name, title: live.title, version: live.version, description: live.description });
  assert.deepEqual([card.title, card.version, card.websiteUrl], [live.title, live.version, live.websiteUrl]);
  assert.deepEqual(card.capabilities, result.capabilities);
});

test("M16: a client that holds the card gets a 304 without a body, and any other tag gets the card", async () => {
  const tag = (await call(CARD_PATH)).headers.get("etag")!;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(CARD_TEXT)));
  assert.equal(tag, `W/"${Buffer.from(digest.subarray(0, 16)).toString("hex")}"`, "the tag turva.dev gives the same bytes");
  for (const held of [tag, tag.slice(2), `"other", ${tag}`, "*"]) {
    for (const method of ["GET", "HEAD"]) {
      const r = await call(CARD_PATH, { method, headers: { "If-None-Match": held } });
      assert.equal(r.status, 304, `${method} ${held}`);
      assert.equal((await r.arrayBuffer()).byteLength, 0, held);
      assert.equal(r.headers.get("etag"), tag);
      assert.equal(r.headers.get("cache-control"), "public, max-age=3600");
      assert.deepEqual(cardCors(r.headers), CARD_CORS);
    }
  }
  for (const held of ['"other"', "W/", tag.slice(3, -1)]) {
    const r = await call(CARD_PATH, { headers: { "If-None-Match": held } });
    assert.equal(r.status, 200, held);
    assert.equal(await r.text(), CARD_TEXT, held);
  }
});

test("M17: the card answers a preflight and refuses the other methods under its own CORS policy, and so does the rate limit", async () => {
  const pre = await call(CARD_PATH, { method: "OPTIONS", headers: { Origin: "https://example.com", "Access-Control-Request-Method": "GET", "Access-Control-Request-Headers": "if-none-match" } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("allow"), "GET, HEAD, OPTIONS");
  assert.equal(pre.headers.get("access-control-max-age"), "86400");
  assert.deepEqual(cardCors(pre.headers), CARD_CORS);
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const r = await call(CARD_PATH, { method });
    assert.equal(r.status, 405, method);
    assert.equal(r.headers.get("allow"), "GET, HEAD, OPTIONS", method);
    assert.equal(r.headers.get("cache-control"), "no-store", method);
    assert.deepEqual(cardCors(r.headers), CARD_CORS, method);
  }
  const limited = await call(CARD_PATH, { env: limiter(false) });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("cache-control"), "no-store");
  assert.deepEqual(cardCors(limited.headers), CARD_CORS);
  assert.equal((await call(CARD_PATH, { env: limiter(true) })).status, 200);
  assert.equal((await call(CARD_PATH + "/")).status, 404, "one address, no second spelling");
});

// A first version of the card exported its text. Node ran every test on it, and workerd refused the module: "Incorrect type for map
// entry 'SERVER_CARD': the provided value is not of type 'function or ExportedHandler'". A deploy would have failed the same way.
test("M18: the main module exports only objects and functions, because workerd loads no other", () => {
  const wrong = Object.entries(mainModule).filter(([, value]) => typeof value !== "function" && (typeof value !== "object" || value === null));
  assert.deepEqual(wrong.map(([name]) => name), []);
  assert.ok(Object.keys(mainModule).length > 10, "the exports were read");
});
