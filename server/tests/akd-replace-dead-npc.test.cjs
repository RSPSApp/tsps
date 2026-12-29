// Run after `yarn build`: node --test tests/akd-replace-dead-npc.test.cjs
// A Kingdom Divided: a story NPC that is already dead or dying is replaced instead of being kept
// by ensureNpc (the settlement assassin drawn out again by Martin).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "a_kingdom_divided";
const BY_MARTIN = [1541, 3893, 0], MARTIN = 10890, MARTIN_TILE = [1542, 3894, 0], ASSASSIN = 10940;

before(() => h.setup([[1541, 3893]], { definitions: true }));
after(() => h.teardown());

const assassins = (f) => [...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === ASSASSIN && npc.getOwner?.() === f.player);

test("a dying assassin is replaced when Martin draws him out again", async (t) => {
  const f = h.actor(t, { stage: 56, at: BY_MARTIN });
  const martin = h.spawn(f, MARTIN, MARTIN_TILE);
  await h.talk(f, martin);
  const first = assassins(f)[0];
  assert.ok(first, "the first assassin was spawned");
  first.setHitpoints(0);
  assert.equal(first.isDyingFunction(), true);
  f.player.getDialogueManager().reset();
  await h.talk(f, martin);
  assert.ok(assassins(f).some((npc) => npc !== first && npc.isDyingFunction() !== true),
    "a fresh living assassin replaces the dying one");
});
