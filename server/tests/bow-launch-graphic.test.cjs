// Run after `yarn build`: node --test tests/bow-launch-graphic.test.cjs
//
// The spotanim slot of a player's launch graphic, with real shots through the World's tick.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

let core, api;
before(async () => { ({ core, api } = await World.start([[3222, 3218]])); });
after(() => World.stop());

/** What the archer shows on the first shot with `gear`, as [slot, id]: the last graphic put in each slot. */
function firstShot(t, gear, special = false) {
  const it = World.player(t, [3222, 3218]);
  World.wear(it, ...gear);
  const npc = api.spawnNpc({ id: core.NpcIdentifiers.HILL_GIANT, x: 3225, y: 3218, z: 0, wanderRadius: 0 });
  t.after(() => api.removeNpc(npc));
  const sent = [];
  for (const [name, slotOf] of [["performGraphic", () => 0], ["performGraphicInSlot", (slot) => slot]]) {
    const play = it[name].bind(it);
    it[name] = (...args) => {
      const graphic = args.at(-1);
      const slot = slotOf(args[0]);
      if (graphic && !(name === "performGraphicInSlot" && slot === 0)) sent.push([slot, graphic.getId()]);
      return play(...args);
    };
  }
  if (special) World.armSpecial(it);
  it.getCombat().attack(npc);
  World.until(() => sent.length > 0, 10);
  return [...new Map(sent)];
}

test("arrows and thrown weapons launch in slot 1, so a spell's impact on that tick stays (rsprox 242/920082 t5030, 243/922314 t512)", (t) => {
  assert.deepEqual(firstShot(t, ["MAGIC_SHORTBOW", "RUNE_ARROW"]), [[1, 24]]);
  assert.deepEqual(firstShot(t, ["ADAMANT_DART"]), [[1, 236]]);
});

test("an ogre bow's arrow is in slot 0 (rsprox 243/923857 t81)", (t) => {
  assert.deepEqual(firstShot(t, ["OGRE_BOW", "OGRE_ARROW"]), [[0, 243]]);
});

test("a special's own launch takes the shot's place in slot 1", (t) => {
  assert.deepEqual(firstShot(t, ["DRAGON_THROWNAXE"], true), [[1, 1317]]);
});