// Run after `yarn build`: node --test tests/god-wars-chamber-door.test.cjs
// The generals and bodyguards fight only who is in their chamber (bosses/godwars/Common.GodWars.js).
// Every plugin is loaded and World.process runs the ticks in the real chambers; the players click Attack and the doors.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const world = require("./helpers/boss-world.cjs");
const Common = require("../plugins/bosses/godwars/Common.GodWars");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

/** Where each general stands: within sight of the door. */
const SPAWNS = { armadyl: [2832, 5302, 2], bandos: [2866, 5354, 2], saradomin: [2902, 5265, 0], zamorak: [2924, 5326, 2] };
/** Hitpoints nothing in a chamber takes in one tick. */
const HARDY = 250;
let core, api;
before(async () => {
  ({ core, api } = await world.start(Object.values(Common.data.factions).map(({ door }) => door.tile)));
  new NpcDefinitionLoader().load();
});
after(() => world.stop());

/** The chamber's general and bodyguards, hardy and never respawning; the general first. */
function guards(t, key) {
  const faction = Common.factionByKey(key), [x, y, z] = SPAWNS[key];
  const npcs = [faction.general, ...faction.bodyguards].map((id) => {
    const npc = api.spawnNpc({ id, x, y, z, wanderRadius: 0 });
    npc.__skipDefaultRespawn = true;
    npc.setHitpoints(100000);
    return npc;
  });
  t.after(() => {
    for (const npc of npcs) { npc.setHitpoints(0); core.World.getNpcs().remove(npc); }
    world.tick(2);
  });
  return { faction, npcs };
}

/** A player there who leaves the dungeon at the end. */
function visitor(t, tile, ...gear) {
  const it = world.player(t, tile);
  if (gear.length > 0) world.wear(it, ...gear);
  core.World.markActiveRegionsDirty();
  t.after(() => { it.moveTo(new core.Location(3222, 3218, 0)); world.tick(2); });
  return it;
}

const on = (npcs, player) => npcs.filter((npc) => npc.getCombat().getTarget() === player).length;
const inside = (faction, player) => Common.factionForRoom(player.getLocation()) === faction;
const attack = (it, npc) => world.send(it, { type: "npc_option", index: npc.getIndex(), clickType: 2 });
const clickDoor = (it, { id, tile: [x, y] }) => world.send(it, { type: "object_option", id, x, y, clickType: 1 });

/** Leaves by the door, with another click if something has stopped the walk to it. */
async function leave(it, faction, each) {
  for (let clicks = 0; clicks < 6 && inside(faction, it); clicks++) {
    await clickDoor(it, faction.door);
    world.until(() => { each(); return !inside(faction, it); }, 10);
  }
  assert.ok(!inside(faction, it), "left by the door");
}

for (const key of Object.keys(SPAWNS)) {
  test(`${key}: a player is fought in the chamber and not outside it`, (t) => {
    const { faction, npcs } = guards(t, key);
    const it = visitor(t, faction.door.outside);
    for (let i = 0; i < 20; i++) {
      world.tick(1, () => it.setHitpoints(HARDY));
      assert.equal(on(npcs, it), 0, `outside, tick ${i}`);
    }
    it.moveTo(new core.Location(...faction.door.inside));
    world.tick(3, () => it.setHitpoints(HARDY));
    assert.equal(on(npcs, it), 4, "inside");
  });

  test(`${key}: only the player in the chamber is fought`, async (t) => {
    const { faction, npcs } = guards(t, key);
    const outside = visitor(t, faction.door.outside);
    world.tick(5, () => outside.setHitpoints(HARDY));
    const it = visitor(t, faction.door.inside, "MAGIC_SHORTBOW", "RUNE_ARROW");
    world.tick(1);
    await attack(it, npcs[0]);
    for (let i = 0; i < 60; i++) {
      world.tick(1, () => { it.setHitpoints(HARDY); outside.setHitpoints(HARDY); });
      assert.equal(on(npcs, outside), 0, `tick ${i}`);
    }
    assert.equal(on(npcs, it), 4);
  });
}

test("armadyl: the door's own tile counts as the chamber", (t) => {
  const { faction, npcs } = guards(t, "armadyl");
  const it = visitor(t, faction.door.tile);
  world.tick(3, () => it.setHitpoints(HARDY));
  assert.ok(on(npcs, it) > 0);
});

test("armadyl: only whoever is still in the chamber is fought", async (t) => {
  const { faction, npcs } = guards(t, "armadyl");
  const stays = visitor(t, [2828, 5302, 2]);
  const it = visitor(t, faction.door.inside, "MAGIC_SHORTBOW", "RUNE_ARROW");
  const heal = () => { it.setHitpoints(HARDY); stays.setHitpoints(HARDY); };
  for (let wait = 12; wait < 20; wait++) {
    it.moveTo(new core.Location(...faction.door.inside));
    world.tick(2, heal);
    await attack(it, npcs[0]);
    world.tick(wait, heal);
    await leave(it, faction, heal);
    assert.ok(world.until(() => { heal(); return npcs[0].getCombat().getTarget() === stays; }, 15), `on the one who stays, after ${wait} ticks`);
    world.tick(10, () => { heal(); assert.equal(on(npcs.slice(0, 1), it), 0, `after ${wait} ticks`); });
  }
});

for (const key of ["armadyl", "bandos"]) {
  test(`${key}: a player who has left by the door is no longer fought`, async (t) => {
    const { faction, npcs } = guards(t, key);
    const it = visitor(t, faction.door.inside, "MAGIC_SHORTBOW", "RUNE_ARROW");
    const heal = () => it.setHitpoints(HARDY);
    for (let wait = 12; wait < 24; wait++) {
      it.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(core.ItemIdentifiers.RUNE_ARROW, 1000));
      it.moveTo(new core.Location(...faction.door.inside));
      world.tick(2, heal);
      await attack(it, npcs[0]);
      world.tick(wait, heal);
      await leave(it, faction, heal);
      world.tick(6, heal);
      world.tick(10, (i) => { heal(); assert.equal(on(npcs, it), 0, `left after ${wait} ticks, tick ${i}`); });
    }
  });
}
