import assert from "node:assert/strict";
import { validRoster } from "./validation.ts";

const rows = [{ email: "user@example.com", ops_agent_id: "123" }];
assert.equal(validRoster(rows), true);
assert.equal(validRoster([]), false);
assert.equal(validRoster([...rows, rows[0]], 1), false);
assert.equal(validRoster([{ email: "user@example.com", ops_agent_id: "x" }], 1), false);
assert.equal(validRoster([{ email: "user@example.com", ops_agent_id: "123" }], 1), false);
console.log("FR roster validation passed");
