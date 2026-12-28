// Run after `yarn build`: node --test tests/recorded-combat-waits.test.cjs
// How long after a monster's hit live refuses three things, on every tick up to the first allowed one: real
// Player and connection, the real plugins, cache and map, clicks as packets, one World.process() a tick. Stall thefts:
// rsprox 910449 t8841-8851. The Corporeal Beast's cave: rsprox 837 t257-273. Scurrius's food piles: rsprox 1839
// t802-813 and 2155 t2894-2902.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PLACES = {
  stall: { id: 11730, at: [2667, 3310, 0], tile: [2669, 3310, 0], option: "Steal-from", refusal: "You can't steal from the market stall during combat!", done: (f) => f.animations.some(({ id }) => id === h.core.CacheDefinitions.getSeqId("human_pickuptable")) },
  cave: { id: 678, at: [3201, 3679, 0], tile: [3204, 3680, 0], option: "Enter", refusal: "You cannot enter the cave whilst in combat.", done: (f) => f.player.getLocation().getX() < 3000 },
  pile: { id: 14205, at: [3298, 9876, 0], tile: [3298, 9875, 0], option: "Eat", refusal: "You cannot eat from the food pile while in combat.", done: (f) => f.messages.some((message) => message.text === "You already have full Hitpoints.") },
};
const RAT = 7223;

before(async () => { await h.setup(Object.values(PLACES).map(({ at }) => at)); });
after(() => h.teardown());

const turn = (f) => { f.connection.processTurnPackets(); h.core.World.process(); };

/** A player beside the place and a monster that never acts by itself. */
function setup(t, { tile }) {
  const { core } = h;
  const f = h.actor(t, { at: tile, done: [] });
  f.player.getSkillManager().setMaxLevel(core.Skill.THIEVING, 99);
  f.player.getSkillManager().setCurrentLevel(core.Skill.THIEVING, 99, false);
  f.player.setAutoRetaliate(false);
  for (let i = 0; i < 10 && f.player.busy(); i++) core.World.process();
  const monster = h.spawn(f, RAT, [tile[0], tile[1] + 6, tile[2]]);
  monster.getMovementQueue().setBlockMovement(true);
  turn(f);
  f.messages.length = 0;
  return { f, monster };
}

/** Clicks the place on the tick `after` ticks past a hit; whether it was refused. */
async function refusedAt(t, place, after, { killedAt = null } = {}) {
  const { f, monster } = setup(t, place);
  f.player.getCombat().setUnderAttack(monster);
  for (let tick = 1; tick < after; tick++) {
    if (tick === killedAt) monster.appendDeath();
    turn(f);
  }
  const { ObjectDefinition } = h.core;
  const clickType = ObjectDefinition.forId(place.id).getInteractions().indexOf(place.option) + 1;
  assert.ok(clickType > 0, `${place.option} on ${place.id}`);
  await f.connection.dispatch([{ type: "object_option", id: place.id, x: place.at[0], y: place.at[1], clickType }]);
  const cycle = h.core.World.getProcessCycle();
  turn(f);
  assert.equal(h.core.World.getProcessCycle(), cycle + 1);
  const refused = f.messages.some((message) => message.text === place.refusal);
  assert.equal(place.done(f), !refused, `+${after}: ${JSON.stringify(f.messages)}`);
  return refused;
}

for (const [name, last] of [["stall", 9], ["cave", 15], ["pile", 7]]) {
  test(`${name}: refused through ${last} ticks after a monster's last hit, allowed on the next`, async (t) => {
    for (let after = 1; after <= last; after++) assert.equal(await refusedAt(t, PLACES[name], after), true, `+${after}`);
    assert.equal(await refusedAt(t, PLACES[name], last + 1), false, `+${last + 1}`);
  });
}

test("a killed monster frees the stall at once, not the food pile", async (t) => {
  for (const after of [3, 5, 8, 9]) assert.equal(await refusedAt(t, PLACES.stall, after, { killedAt: 2 }), false, `stall +${after}`);
  assert.equal(await refusedAt(t, PLACES.pile, 7, { killedAt: 2 }), true, "pile +7");
  assert.equal(await refusedAt(t, PLACES.pile, 8, { killedAt: 2 }), false, "pile +8");
});
