import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { tagDeletes } from "../test-support/tag-deletes.ts";

// This test fails on a source that the scan sees deleting tags in one pass, because CodeQL opens an alert for that after the push. What it
// reads, and what it leaves to CodeQL, is in test-support/tag-deletes.ts. turva-worker holds the same scan, and its test tries more spellings.

test("the scan finds no single-pass tag delete in the tests, the helpers and the server source", () => {
  const files: string[] = [];
  const found: string[] = [];
  const repeated: string[] = [];
  for (const dir of ["../test/", "../test-support/", "../src/"]) {
    for (const name of readdirSync(new URL(dir, import.meta.url))) {
      if (!/^[^.].*\.m?ts$/.test(name)) continue;
      const file = dir.replaceAll("../", "") + name;
      files.push(file);
      for (const hit of tagDeletes(readFileSync(new URL(dir + name, import.meta.url), "utf8"))) (hit.repeated ? repeated : found).push(file + ":" + hit.line);
    }
  }
  for (const file of ["test/protocol.test.ts", "test-support/tag-deletes.ts", "src/index.ts"]) assert.ok(files.includes(file), file + " is read");
  assert.ok(repeated.length >= 1, "the scan still reads a real call");
  assert.deepEqual(found, [], "repeat the delete until the text no longer changes");
});

test("the scan tells a single pass from a loop that runs until nothing changes", () => {
  // The call is put together here, so that this file does not hold one itself. The expression is a short form of the one in alert 3 of this repository.
  const strip = "text = text.replace(" + "/<\\/?(?:a|strong|i|span)(?=[\\s/>])[^>]*>/gi" + ', "");';
  assert.deepEqual(tagDeletes(strip), [{ line: 1, repeated: false }]);
  assert.deepEqual(tagDeletes("do { prev = text; " + strip + " } while (text !== prev);"), [{ line: 1, repeated: true }]);
  assert.deepEqual(tagDeletes(strip.replace('""', '" "')), []);
});
