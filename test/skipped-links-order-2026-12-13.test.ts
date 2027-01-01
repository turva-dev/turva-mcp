import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePageIndex } from "../src/index.ts";

// The skipped_links text names the order of the rules the parser applies: a line that holds nested square brackets in
// its link text is counted even when its link also has a title after its address, and a titled link without nested
// brackets is not counted. The combined input is the case a reader of the older text could not decide.

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

test("skipped_links: nested brackets and a title on one line are counted, a title alone is not", () => {
  const combined = parsePageIndex("## S\n- [Nested[tag]](/example.md \"Title\")");
  assert.equal(combined.count, 0);
  assert.equal(combined.skipped_links, 1, "nested brackets win over the title");
  const nestedOnly = parsePageIndex("## S\n- [Nested[tag]](/example.md)");
  assert.equal(nestedOnly.skipped_links, 1);
  const titleOnly = parsePageIndex("## S\n- [Page](/services.md \"Title\")");
  assert.equal(titleOnly.count, 0);
  assert.equal(titleOnly.skipped_links, 0, "a title alone is not counted");
  const plain = parsePageIndex("## S\n- [Page](/services.md)");
  assert.equal(plain.count, 1);
  assert.equal(plain.skipped_links, 0);
});

test("skipped_links: the description in src/index.ts and the README name that order", () => {
  const source = read("../src/index.ts");
  const match = /skipped_links: z\.number\(\)\.describe\("((?:[^"\\]|\\.)*)"\)/.exec(source);
  assert.ok(match, "the skipped_links description is in src/index.ts");
  const readme = (read("../README.md") + "\n" + read("../docs/reference.md"));
  const line = readme.split(/\r?\n/).find((l) => l.startsWith("- `get_page_index` reads `/llms.txt`"));
  assert.ok(line, "the README get_page_index line exists");
  for (const [label, text] of [["src/index.ts", match![1]!], ["README", line!]] as const) {
    assert.match(text, /holds nested square brackets, even when its link has a title after its address/, label + ": nested brackets are counted with a title");
    assert.match(text, /a link with a title after its address, no nested square brackets in its text and no other link on the same line/, label + ": a title alone is not counted, and only when no other link is on the line");
  }
});
