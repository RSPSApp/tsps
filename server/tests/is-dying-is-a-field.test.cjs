"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

/**
 * `isDying` on a player or NPC is a field, unset until the first death: from then on it is true or false, and calling it,
 * `?.()` included, throws. The methods are isDyingReturn() (player) and isDyingFunction() (NPC).
 */
test("no plugin calls isDying as a function", () => {
  const root = path.join(__dirname, "..", "plugins");
  const calls = fs.readdirSync(root, { recursive: true })
    .filter((file) => file.endsWith(".js") && !file.includes("node_modules"))
    .filter((file) => /\.isDying\s*(\?\.)?\(/.test(fs.readFileSync(path.join(root, file), "utf8")));
  assert.deepEqual(calls, []);
});
