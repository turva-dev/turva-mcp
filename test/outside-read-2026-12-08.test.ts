import { test } from "node:test";
import assert from "node:assert/strict";
import { SERVICES } from "../src/index.ts";

// ChatGPT outside read 2026-12-08, finding U52 (verified): the get_services deliverables of three
// services left out parts of the delivery that /services promises. The patterns below name each
// part in the words /services uses, so a later edit that drops one fails here before a deploy.
const want: [string, string, RegExp][] = [
  ["mcp-server-security-test", "answer within five business days in one appendix", /answered within five business days in one appendix/i],
  ["mcp-server-security-test", "report on the delivery date set in the scope", /report on the delivery date set in the scope/i],
  ["agent-operations", "findings table", /findings table/i],
  ["agent-operations", "findings table fields", /evidence, an owner, a proposed correction and an acceptance check for each finding/i],
  ["agent-operations", "deadline per change when control implementation is included", /If control implementation is included, we agree a deadline for each change before work starts/i],
  ["mcp-server-design", "test results", /\btest results\b/i],
  ["mcp-server-design", "operating guide", /operating guide covering dependencies, credentials, limits, deployment, rollback and the person responsible after handover/i],
];

test("U52: get_services deliverables carry what /services promises for three services", () => {
  for (const [id, label, re] of want) {
    const s = SERVICES.services.find((x) => x.id === id);
    assert.ok(s, id + " is in the catalogue");
    assert.match(s.deliverable, re, id + " deliverable names the " + label);
  }
});
