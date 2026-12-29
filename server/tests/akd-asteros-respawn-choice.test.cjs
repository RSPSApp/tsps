// Run after `yarn build`: node --test tests/akd-asteros-respawn-choice.test.cjs
// A Kingdom Divided: Asteros' respawn point changes when the confirming line is shown, not merely
// when his conversation is opened.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "a_kingdom_divided";
const RESPAWN = "quest.a_kingdom_divided.respawn";
const ASTEROS = 11138, ASTEROS_TILE = [1611, 3678, 0], PLAYER_TILE = [1610, 3678, 0];

before(() => h.setup([[1611, 3678]], { definitions: true }));
after(() => h.teardown());

test("opening Asteros' talk leaves the respawn point alone; choosing yes and its line changes it", async (t) => {
  const f = h.actor(t, { stage: 150, at: PLAYER_TILE });
  const asteros = h.spawn(f, ASTEROS, ASTEROS_TILE);
  await h.talk(f, asteros);
  assert.notEqual(f.player.getAttribute(RESPAWN), "kourend", "unchanged by opening the talk");
  for (let i = 0; i < 30 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
  await h.choose(f, "Yes please.");
  for (let i = 0; i < 20 && h.shown(f) && !h.shown(f).text.includes("you will respawn at Kourend Castle"); i++) await h.continueLine(f);
  assert.equal(f.player.getAttribute(RESPAWN), "kourend");
});
