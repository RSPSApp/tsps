// Ducklings: a duckling walks after the female duck it spawned beside (plugins/npcs/Ducklings.plugin.js), with real NPCs.
//
// Run after `yarn build`: node --test tests/ducklings.test.cjs
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const path = require("node:path");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { letGo, look, setCore } = require("../plugins/npcs/Ducklings.plugin")._test;
const core = PluginManager.getCoreApi();
const { NPC, World, Location, CacheDefinitions } = core;

/** Open ground north of Lumbridge. */
const X = 3220, Y = 3220;
const at = (dx, dy) => new Location(X + dx, Y + dy, 0);
const apart = (a, b) => Math.max(Math.abs(a.getLocation().getX() - b.getLocation().getX()),
  Math.abs(a.getLocation().getY() - b.getLocation().getY()));

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  setCore(core);
});

function npcAt(t, name, dx, dy) {
  const npc = new NPC(CacheDefinitions.getNpcId(name), at(dx, dy));
  assert.ok(World.getNpcs().add(npc, true), "registered");
  t.after(() => World.getNpcs().remove(npc));
  return npc;
}

for (const name of ["duckling", "duck_update_ducklings"]) {
  test(`${name} walks after its mother a tile a tick, never more than 2 behind, and stands beside her when she stops`, (t) => {
    const mother = npcAt(t, "duck_female", 0, 0), young = npcAt(t, name, 1, 0), other = npcAt(t, "duck_female", 4, 0);
    look([mother, young, other]);
    assert.ok(young.getFollowing() === mother, "the one that spawned nearest");
    for (const [dx, dy] of [[-5, 0], [-5, 3], [-2, 0]]) {
      core.PathFinder.calculateWalkRoute(mother, X + dx, Y + dy, true);
      for (let i = 0; i < 12; i++) {
        const before = young.getLocation().clone();
        mother.process();
        young.process();
        assert.ok(young.getLocation().getDistance(before) <= 1, "one tile a tick");
        assert.ok(apart(young, mother) <= 2, `${apart(young, mother)} tiles behind`);
      }
      assert.ok(mother.getLocation().equals(at(dx, dy)), "she got there");
      assert.equal(apart(young, mother), 1);
    }
  });
}

test("a duckling with no female by its spawn, or one being fought, follows nobody", (t) => {
  const far = npcAt(t, "duck_female", 7, 0), male = npcAt(t, "duck", 1, 1), young = npcAt(t, "duckling", 0, 0);
  look([far, male, young]);
  assert.ok(!young.getFollowing());

  const mother = npcAt(t, "duck_female", 0, 1);
  look([young]);
  assert.ok(young.getFollowing() === mother);
  young.getCombat().setTarget(male);
  letGo();
  assert.ok(young.getFollowing() === null, "let go in a fight");
  young.getCombat().setTarget(null);
  look([young]);
  assert.ok(young.getFollowing() === mother, "and taken up again after");
});

test("a duckling stays by a mother who rests far from its spawn", (t) => {
  const mother = npcAt(t, "duck_female", 0, 0), young = npcAt(t, "duckling", 1, 0);
  young.getMovementCoordinator().setRadius(5);
  look([young]);
  core.PathFinder.calculateWalkRoute(mother, X - 8, Y, true);
  for (let i = 0; i < 12; i++) { mother.process(); young.process(); }
  assert.ok(mother.getLocation().equals(at(-8, 0)), "she rests past its own radius");
  const beside = young.getLocation().clone();
  let cycle = World.getProcessCycle();
  t.mock.method(World, "getProcessCycle", () => cycle); // an NPC looks for its way home once a cycle
  for (let i = 0; i < 40; i++) {
    cycle++;
    letGo();
    mother.process();
    young.process();
    assert.ok(young.getLocation().equals(beside), `it stands still (tick ${i})`);
  }
});

test("a duckling that is let go has its own wander radius back: in a fight, at its mother's death and at its own", (t) => {
  const mother = npcAt(t, "duck_female", 0, 0), young = npcAt(t, "duckling", 1, 0), movement = young.getMovementCoordinator();
  movement.setRadius(2);
  const follow = () => {
    look([young]);
    assert.ok(young.getFollowing() === mother);
    assert.ok(movement.getRadius() > 2);
    letGo();
    assert.ok(young.getFollowing() === mother, "nothing lets it go");
  };

  follow();
  young.getCombat().setTarget(mother);
  letGo();
  assert.equal(movement.getRadius(), 2, "in a fight");
  young.getCombat().setTarget(null);

  follow();
  const hitpoints = mother.getHitpoints();
  mother.setHitpoints(0);
  young.process();
  assert.ok(young.getFollowing() === null, "the core ends the follow");
  letGo();
  assert.equal(movement.getRadius(), 2, "at her death");
  mother.setHitpoints(hitpoints);
  mother.setDying(false);

  follow();
  young.setDying(true);
  letGo();
  assert.equal(young.clone().getMovementCoordinator().getRadius(), 2, "the one that comes back after its own death");
});
