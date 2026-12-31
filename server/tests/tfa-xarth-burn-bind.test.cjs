// Run after `yarn build`: node --test tests/tfa-xarth-burn-bind.test.cjs
//
// Xarth's burn stacks and bind (#8585). Wiki (The Fractured Archive/Strategies, oldid 15437710): burn gives "8% more
// damage taken for each active burn stack with a maximum of 8", the blast "inflicting 3 stacks of burn"; Burn (oldid
// 15410099): each phase one magic attack "resets the duration and increases the stack by 1"; his AoE is the
// tormented demons' special, "binding all players in the arena". A real player in Xarth's room with every plugin loaded; his
// hits land through the player's own hit hook, and the walk is a real move packet.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");

const TFA = "../plugins/minigames/tfa";
const GUARDIAN_AT = [4127, 5574, 0];
let core, Parties, Raid, Shared, Xarth;

before(async () => {
  await h.setup([GUARDIAN_AT, [4184, 5535]]);
  new NpcDefinitionLoader().load();
  core = h.core;
  Parties = require(`${TFA}/Parties.FracturedArchive`);
  Raid = require(`${TFA}/RaidState.FracturedArchive`);
  Shared = require(`${TFA}/Shared.FracturedArchive`);
  Xarth = require(`${TFA}/Xarth.FracturedArchive`);
});
after(() => h.teardown());

function ticks(all, count) {
  for (let i = 0; i < count; i++) {
    for (const f of all) f.connection.processTurnPackets();
    core.World.process();
  }
}

function xarthRoom(t) {
  const f = h.actor(t, { at: GUARDIAN_AT, done: [] });
  const player = f.player;
  for (const skill of [core.Skill.HITPOINTS, core.Skill.PRAYER]) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
  player.setRegistered(true);
  Parties.create(player);
  const raid = Raid.begin(player);
  t.after(() => raid.dispose());
  raid.enter(player);
  ticks([f], 10);
  raid.challengeStarted();
  raid.section = 3;
  raid.path[1] = "east";
  raid.moveTo(player, "XARTH");
  ticks([f], 4);
  const room = raid.room;
  assert.ok(room?.boss, "the Xarth room is built");
  t.mock.method(room, "later", () => {});
  room.start();
  assert.ok(room.fighters().includes(player), "fighting in the room");
  return { f, player, room };
}

/** One of his magic attacks rolled at `raw`, landing on the player through the player's hit hook. */
function magicLands(player, boss, raw) {
  const original = core.CombatFactory.getHitDamage;
  core.CombatFactory.getHitDamage = () => new core.HitDamage(raw, core.HitMask.RED);
  let hit;
  try {
    hit = new core.PendingHit(boss, player, core.CombatFactory.MAGIC_COMBAT, { rollAccuracy: false });
  } finally {
    core.CombatFactory.getHitDamage = original;
  }
  return player.manipulateHit(hit).getTotalDamage();
}

test("burn: each magic attack adds a stack, 8% more damage a stack, at most 8; the blast adds 3; it runs out", (t) => {
  const { f, player, room } = xarthRoom(t);
  const landed = [];
  for (let i = 0; i < 10; i++) landed.push(magicLands(player, room.boss, 20));
  // 20 raised by 0..8 stacks: 20, 21.6, 23.2, 24.8, 26.4, 28, 29.6, 31.2, 32.8, each rounded down; then capped.
  assert.deepEqual(landed, [20, 21, 23, 24, 26, 28, 29, 31, 32, 32]);
  assert.equal(room.burnStacks(player), 8, "his magic stacks to 8");

  t.mock.method(Shared, "random", (min, max) => max);
  room.burns.clear();
  room.addBurn(player, 6);
  const hp = player.getHitpoints();
  room.hitOn([Shared.tileOf(player)], Xarth.DAMAGE.WAVE, Xarth.BURN.BLAST);
  assert.equal(hp - player.getHitpoints(), 66, "the blast's 45, raised by 6 stacks (66.6)");
  assert.equal(room.burnStacks(player), 8, "the blast takes them to 8, no further");

  player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  room.burns.clear();
  room.hitOn([Shared.tileOf(player)], Xarth.DAMAGE.WAVE, Xarth.BURN.BLAST);
  assert.equal(room.burnStacks(player), 3, "the blast inflicts 3");
  ticks([f], Xarth.BURN.TICKS);
  assert.equal(room.burnStacks(player), 0, "unrenewed, the burn runs out");
  assert.equal(magicLands(player, room.boss, 20), 20, "no stacks, no extra damage");
});

test("bind: his AoE holds every player in place until its fireballs leave", async (t) => {
  const { f, player, room } = xarthRoom(t);
  const start = Shared.loc({ x: 4186, y: 5530, z: 0 });
  player.moveTo(start);
  ticks([f], 2);
  for (const name of ["projectile", "graphicAt", "areaSound"]) t.mock.method(Shared, name, () => {});
  const bound = { animations: [], graphics: [] };
  t.mock.method(player, "performAnimation", (animation) => bound.animations.push(animation.getId()));
  t.mock.method(player, "performGraphic", (graphic) => bound.graphics.push(graphic.getId?.() ?? graphic.id));

  room.aoe();
  assert.ok(bound.animations.includes(Shared.named("seq", "xarth_attack_root_01")), "bound players play the root animation");
  assert.ok(bound.graphics.includes(Shared.named("spotanim", "vfx_xarth_aoe_stunanim_01")), "and take the AoE's stun graphic");
  await f.connection.dispatch([{ type: "move", worldX: 4186, worldY: 5528, modifierFlags: 0, run: false }]);
  ticks([f], 1);
  assert.equal(`${player.getLocation().getX()},${player.getLocation().getY()}`, "4186,5530", "bound: the walk goes nowhere");

  ticks([f], Xarth.BIND_TICKS);
  await f.connection.dispatch([{ type: "move", worldX: 4186, worldY: 5528, modifierFlags: 0, run: false }]);
  ticks([f], 3);
  assert.equal(`${player.getLocation().getX()},${player.getLocation().getY()}`, "4186,5528", "free once the fireballs leave");
});

test("the blast deals 45 and 3 stacks in the open, 25 and 2 behind the falling heap; an AoE fireball deals 20", (t) => {
  const { player, room } = xarthRoom(t);
  for (const name of ["projectile", "graphicAt", "areaSound", "sound"]) t.mock.method(Shared, name, () => {});
  t.mock.method(Shared, "random", (min, max) => max);
  // The room's delayed steps run at once, so the wave rolls out of the blast itself.
  room.later.mock.mockImplementation((ticks, action) => action());
  const taken = (tile, attack) => {
    player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    room.burns.clear();
    if (tile) player.setLocation(Shared.loc({ ...tile, z: 0 }));
    attack();
    return [99 - player.getHitpoints(), room.burnStacks(player)];
  };
  const south = room.heaps.find((heap) => heap.tile === Xarth.LAYOUT.rubble[0]);
  const { x, y } = south.tile;
  const behind = { x: x + 1, y: y - 2 };
  room.order = [south, ...room.heaps.filter((heap) => heap !== south)];
  assert.equal(Xarth.shelter(behind, south.tile), "full", "control: the heap hides this tile");
  const open = { x: x - 3, y: y - 2 };
  assert.equal(Xarth.shelter(open, south.tile), "none", "control: and not this one");
  assert.ok(Xarth.inWedge(open, south.tile), "which the wave reaches");

  assert.deepEqual(taken(behind, () => room.blast(0)), [25, 2]);
  assert.deepEqual(taken(open, () => room.blast(0)), [45, 3]);
  assert.deepEqual(taken(null, () => room.aoe()), [20, 0]);
});
