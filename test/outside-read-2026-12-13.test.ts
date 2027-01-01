import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CONTACT, SERVICES, parsePageIndex } from "../src/index.ts";

// ChatGPT deep read 2026-12-13, wave 2. Each test names the finding it pins and fails without the change.

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

// U/n47: get_contact how_to_start[0] said the first email "is enough to start an audit", which a reader can take as
// the order. The site pairs the first email with the ordering rule, so the tool names the same rule in the same words.
test("U/n47: how_to_start names the ordering rule and stays limited to the audit", () => {
  const first = CONTACT.how_to_start[0]!;
  assert.match(first, /confirms the written scope/, "the order is the reply that confirms the written scope");
  assert.doesNotMatch(first, /enough to start/i, "the first message is not called enough to order");
  assert.match(first, /audit/i, "the sentence stays limited to the audit (Tek-980 P2)");
  const rule = SERVICES.contract_terms.scope.find((n) => /Your email reply that confirms the written scope is the order/.test(n));
  assert.ok(rule, "the contract terms keep the ordering rule the contact text points to");
});

// S/n23 and U/n49: a titled link is not counted only when no other link is on the same line. The parser is unchanged;
// the description in src/index.ts and the README line say what the parser does.
test("S/n23, U/n49: a line with two links counts one skipped link, a line with one titled link counts none", () => {
  const twoTitled = parsePageIndex('## S\n- [Page](/services.md "Title") and [Other](/tools.md "Title")');
  assert.equal(twoTitled.count, 0);
  assert.equal(twoTitled.skipped_links, 1, "two titled links on one line are counted once");
  const titledThenLink = parsePageIndex('## S\n- [Page](/services.md "Title"): [More](/tools.md)');
  assert.equal(titledThenLink.skipped_links, 1, "a titled link followed by another link on the line is counted");
  const oneTitled = parsePageIndex('## S\n- [Page](/services.md "Title")');
  assert.equal(oneTitled.count, 0);
  assert.equal(oneTitled.skipped_links, 0, "one titled link alone is not counted");
});

test("S/n23, U/n49: the description and the README carry the same-line condition", () => {
  const source = read("../src/index.ts");
  const match = /skipped_links: z\.number\(\)\.describe\("((?:[^"\\]|\\.)*)"\)/.exec(source);
  assert.ok(match, "the skipped_links description is in src/index.ts");
  const line = (read("../README.md") + "\n" + read("../docs/reference.md")).split(/\r?\n/).find((l) => l.startsWith("- `get_page_index` reads `/llms.txt`"));
  assert.ok(line, "the README get_page_index line exists");
  const sentence = "a link with a title after its address, no nested square brackets in its text and no other link on the same line";
  assert.ok(match![1]!.includes(sentence), "src/index.ts carries the condition");
  assert.ok(line!.includes(sentence), "README carries the same condition in the same words");
});

// U/n48: the sentence about delegated access covers the correction add-on and agreed implementation days, and the add-on
// states its own access conditions. The shared sentence points to them and keeps its per-task wording.
test("U/n48: the engagement note keeps the access sentence and points to the add-on's own conditions", () => {
  const notes = SERVICES.engagement.notes.join("\n");
  assert.match(notes, /Correction add-ons and implementation need delegated access agreed in writing in advance: deployment access or DNS access when a fix requires it\./);
  assert.match(notes, /The €499 correction add-on lists its own access conditions in its service description\./);
  const addon = SERVICES.bundled_implementation.find((s) => s.id === "audit-fixes");
  assert.ok(addon, "the add-on exists");
  assert.match(addon!.summary, /an edge runtime in front of your origin, deployment access/, "the add-on really states the conditions the note points to");
});
