// Run after `yarn build`: node --test tests/generals-battle-cries.test.cjs
// The four God Wars generals call out while nobody fights them, on the world's clock (npcs/data/npc-chatter.json, `clock`;
// rsprox 234/801 and 3282). Every plugin is loaded and World.process runs the ticks in the real chambers; the player clicks Attack.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const { factionByKey } = require("../plugins/bosses/godwars/Common.GodWars");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

/** Where each general stands in the world, the ticks between calls, and somebody in earshot. */
const GENERALS = {
  armadyl: { at: [2832, 5302, 2], every: 50, hearer: [2832, 5288, 2] },
  bandos: { at: [2872, 5358, 2], every: 15, hearer: [2858, 5358, 2] },
  saradomin: { at: [2897, 5269, 0], every: 50, hearer: [2911, 5269, 0] },
  zamorak: { at: [2925, 5322, 2], every: 50, hearer: [2925, 5336, 2] },
};
/** Hitpoints nothing in a chamber takes in one tick. */
const HARDY = 250;
let core, api;
before(async () => {
  ({ core, api } = await world.start(Object.values(GENERALS).map(({ at }) => at)));
  new NpcDefinitionLoader().load(); // their attack speed and hitpoints
});
after(() => world.stop());

/** The general of `key` in its chamber, and its calls as [the world's tick, text]. */
function general(t, key) {
  const [x, y, z] = GENERALS[key].at;
  const npc = api.spawnNpc({ id: factionByKey(key).general, x, y, z, wanderRadius: 0 });
  npc.__skipDefaultRespawn = true;
  npc.setHitpoints(100000);
  t.after(() => { npc.setHitpoints(0); core.World.getNpcs().remove(npc); world.tick(2); });
  const calls = [];
  const say = npc.forceChat;
  npc.forceChat = function (text) { calls.push([core.World.getProcessCycle(), text]); return say.call(this, text); };
  return { npc, calls };
}

/** Runs `ticks`; how many of them were on the clock. */
function run(ticks, every, each) {
  let clock = 0;
  world.tick(ticks, () => { each?.(); if ((core.World.getProcessCycle() + 1) % every === 0) clock++; });
  return clock;
}

for (const [key, { every, hearer }] of Object.entries(GENERALS)) {
  test(`${key}: the general calls out on every ${every}th tick of the world and on no other`, (t) => {
    const { calls } = general(t, key);
    world.player(t, hearer);
    core.World.markActiveRegionsDirty();
    world.tick(10); // found by the chatter
    calls.length = 0;
    const clock = run(3000, every);
    for (const [tick, text] of calls) assert.equal(tick % every, 0, `${text} on tick ${tick}`);
    const said = new Set(calls.map(([, text]) => text));
    if (key === "armadyl") {
      // Three in eight of 60: 22 with a deviation of 4.
      assert.ok(calls.length >= 7 && calls.length <= 38, `${calls.length} cries`);
      assert.deepEqual([...said].sort(), ["Kraaaw!", "Skreeeee!"]);
    } else {
      assert.equal(calls.length, clock);
      assert.ok(said.size > 5 && said.size <= 10, `${said.size} different calls`);
    }
  });
}

test("in a fight K'ril calls nothing, and after it he does again", async (t) => {
  const { npc, calls } = general(t, "zamorak");
  const it = world.player(t, factionByKey("zamorak").door.inside);
  world.wear(it, "MAGIC_SHORTBOW", "RUNE_ARROW");
  core.World.markActiveRegionsDirty();
  world.tick(1);
  await world.send(it, { type: "npc_option", index: npc.getIndex(), clickType: 2 });
  world.tick(5);
  calls.length = 0;
  assert.ok(run(500, 50, () => it.setHitpoints(HARDY)) >= 9);
  assert.ok(npc.getHitpoints() < 100000 && it.getCombat().getTarget() === npc, "they fought all along");
  assert.deepEqual(calls, []);
  it.getCombat().reset();
  world.tick(5, () => it.setHitpoints(HARDY)); // the fight is over
  it.moveTo(new core.Location(...GENERALS.zamorak.hearer));
  world.tick(60, () => it.setHitpoints(HARDY));
  calls.length = 0;
  run(500, 50, () => it.setHitpoints(HARDY)); // K'ril has poisoned them
  assert.equal(calls.length, 10);
});
