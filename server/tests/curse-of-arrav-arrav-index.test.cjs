// Run after `yarn build`: node --test tests/curse-of-arrav-arrav-index.test.cjs
//
// The dialogue index must not map Arrav's fort NPC 12105 to Elias White's talk.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const index = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/definitions/npc-dialogue-index.json"), "utf8"));

test("Arrav's fort NPC 12105 is not listed under Elias White", () => {
  // 12105 is coa_arrav_fort (Arrav 14129 at coa 32), not Elias White (12610).
  assert.equal(index["12105"], undefined, `12105 must not carry Elias White's pages: ${JSON.stringify(index["12105"])}`);
});
