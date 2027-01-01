// Run after `yarn build`: node --test tests/pvp-pj-both-players.test.cjs
// Wiki (PJ timer): "when one player is attacked by another player, both players start a longer PJ timer". The one who
// attacks is held too, hit back or not, except where the player they attack stands in multi-combat, in Bounty Hunter
// and in Deadman (deadman-pj-timer.test.cjs). Three real Players, the native Attack click, real swings and hits.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pvp-pj-both");
// A PvP world is one global zone tag; pvpWorld() switches it on. Wrapped before the plugins take the function.
const WorldDefinition = require("../dist/game/definition/WorldDefinition");
const readTag = WorldDefinition.hasGlobalWorldTag;
let onPvpWorld = false;
WorldDefinition.hasGlobalWorldTag = (tag) => (onPvpWorld && tag === "pvp") || readTag(tag);
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { CombatFactory, CanAttackResponse } = require("../dist/game/content/combat/CombatFactory");
const { PlayerOptionPacketListener } = require("../dist/net/packet/impl/PlayerOptionPacketListener");
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");

const SINGLE = [3100, 3600];
/** The last single-way tile before the multi-combat ground east of it. */
const MULTI_EDGE = [3151, 3800];
const AGILITY_COURSE = [2998, 3953]; // singles-plus
const BOUNTY_HUNTER_ARENA = [3440, 4040];
const DRAYNOR = [3100, 3250];

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** The aggressor on `where`, their target east of them and a third player west, ticked together. */
function scene(t, [x, y]) {
  core.RegionManager.loadMapFiles(x, y);
  let cycle = core.World.getProcessCycle() + 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const player = (name, dx) => {
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const made = new Player(new PlayerSession(channel));
    made.setUsername(name);
    made.setAttribute("bot-skip-persistence", true);
    made.messages = [];
    made.sendMessage = (message) => made.messages.push(message);
    made.setLocation(new core.Location(x + dx, y, 0));
    assert.ok(core.World.getPlayers().add(made));
    made.setRegistered(true);
    made.setNeedsPlacement(false);
    for (const skill of core.Skill.values()) made.getSkillManager().setMaxLevels(skill, 99, false);
    for (const skill of core.Skill.values()) made.getSkillManager().setCurrentLevel(skill, 99, false);
    made.autoRetaliateReturn = () => false; // They hit back only when a test says so.
    core.AreaManager.process(made);
    return made;
  };
  const aggressor = player("pj-aggressor", 0), target = player("pj-target", 1), third = player("pj-third", -1);
  const players = [aggressor, target, third];
  const tick = (count = 1) => {
    for (; count > 0; count--) {
      cycle++;
      for (const who of players) {
        who.setHitpoints(99);
        const combat = who.getCombat(), movement = who.getMovementQueue();
        combat.getHitQueue().process(cycle);
        who.getTimers().process();
        movement.beginCycle();
        combat.preMovementProcess();
        movement.process();
        combat.postMovementProcess();
      }
    }
  };
  const until = (done, what, limit = 15) => {
    for (let i = 0; i < limit && !done(); i++) tick();
    assert.ok(done(), what);
  };
  const move = (who, dx) => { who.setLocation(new core.Location(x + dx, y, 0)); core.AreaManager.process(who); };
  t.after(() => {
    for (const who of players) { core.TaskManager.cancelTasks(who); who.getCombat().reset(); core.World.getPlayers().remove(who); who.setRegistered(false); }
  });
  const join = (name, dx) => { const made = player(name, dx); players.push(made); return made; };
  return { aggressor, target, third, join, tick, until, move, cycle: () => cycle };
}

/** The rest of the test is on a PvP world: what world.json's `pvp` zone without bounds adds. */
function pvpWorld(t) {
  const boundaries = WorldDefinition.WORLD_ZONE_BOUNDARIES.pvp;
  const everywhere = [0, 1, 2, 3].map((z) => new core.Boundary(0, 0x3fff, 0, 0x3fff, z));
  onPvpWorld = true;
  boundaries.push(...everywhere);
  t.after(() => {
    onPvpWorld = false;
    boundaries.splice(boundaries.indexOf(everywhere[0]), everywhere.length);
  });
}

const attack = (who, whom) => PlayerOptionPacketListener.executeClientOption(who, whom.getIndex(), 1);
const permission = (attacker, target) => CanAttackResponse[CombatFactory.canAttackPermission(attacker, target)];
// Characters are compared by identity only: a failing assert.equal would print the whole world.
const attackedBy = (who, by) => who.getCombat().getAttacker() === by;

/** The aggressor hits the target once and stops. */
function oneHitOn(s) {
  attack(s.aggressor, s.target);
  s.until(() => attackedBy(s.target, s.aggressor) && s.target.getCombat().ticksSinceAttackedByPlayer() === 0, "the hit lands");
  s.aggressor.getCombat().reset();
}
/** The same, and nobody hits back. */
function oneHit(s) {
  oneHitOn(s);
  assert.ok(s.aggressor.getCombat().getAttacker() == null, "setup: nobody has hit the aggressor");
}

test("a third player can't attack somebody whose target has not hit back", (t) => {
  const s = scene(t, SINGLE);
  assert.equal(permission(s.third, s.aggressor), "CAN_ATTACK", "setup: they may fight");
  attack(s.aggressor, s.target);
  s.until(() => attackedBy(s.target, s.aggressor), "the hit lands");
  s.third.messages.length = 0;
  attack(s.third, s.aggressor);
  s.tick(3);
  assert.ok(s.aggressor.getCombat().getAttacker() == null, "the third player's attack never lands");
  assert.ok(s.third.getCombat().getTarget() == null, "it stops");
  assert.ok(s.third.messages.includes("Someone else is already fighting pj-aggressor."), s.third.messages.join(" | "));
  assert.equal(permission(s.target, s.aggressor), "CAN_ATTACK", "their target may hit back");
});

/** The aggressor shoots the target from 7 tiles away; the arrow is still in the air. */
function arrowInTheAir(s) {
  [core.ItemIdentifiers.MAGIC_SHORTBOW, core.ItemIdentifiers.RUNE_ARROW].forEach((id, slot) => {
    s.aggressor.getInventory().setItem(slot, new core.Item(id, slot ? 100 : 1));
    EquipPacketListener.equip(s.aggressor, id, slot, core.Inventory.INTERFACE_ID);
  });
  s.move(s.target, 7);
  attack(s.aggressor, s.target);
  s.until(() => s.target.getCombat().getHitQueue().hasIncomingPlayerHit(), "the arrows are in the air");
  assert.ok(s.target.getCombat().getAttacker() == null, "setup: nothing has landed");
}
function skeleton(t, [x, y]) {
  const npc = core.NPC.create(core.NpcIdentifiers.SKELETON, new core.Location(x, y + 1, 0));
  npc.isRegistered = () => true;
  npc.setNeedsPlacement(false);
  npc.setHitpoints(50);
  core.AreaManager.process(npc);
  t.after(() => core.World.unregisterNpcPosition(npc));
  return npc;
}

test("the aggressor is held from the swing, before the first hit lands", (t) => {
  const s = scene(t, SINGLE);
  arrowInTheAir(s);
  assert.equal(permission(s.third, s.aggressor), "TARGET_IN_COMBAT");
});

test("the hold lasts 20 ticks in the Wilderness and 16 on a PvP world, and every hit starts it again", (t) => {
  const measure = (where, area) => {
    const s = scene(t, where);
    if (area) for (const who of [s.aggressor, s.target, s.third]) who.setArea(area);
    oneHit(s);
    s.tick(5);
    oneHit(s);
    const landed = s.cycle();
    s.until(() => permission(s.third, s.aggressor) === "CAN_ATTACK", "it runs out", 40);
    return s.cycle() - landed;
  };
  assert.equal(measure(SINGLE), 20);
  assert.equal(measure(AGILITY_COURSE), 20, "singles-plus");
  t.mock.restoreAll();
  pvpWorld(t);
  // The PvP areas are laid out as the plugins load, so this ground says itself that players may fight on it.
  class Open extends core.Area { canAttack() { return true; } }
  assert.equal(measure(DRAYNOR, new Open([])), 16);
});

test("somebody not hit back may turn on another player, and each player they attacked may answer", (t) => {
  const s = scene(t, SINGLE);
  oneHit(s);
  attack(s.aggressor, s.third);
  s.until(() => attackedBy(s.third, s.aggressor), "the second player is hit");
  assert.equal(permission(s.third, s.aggressor), "CAN_ATTACK");
  assert.equal(permission(s.target, s.aggressor), "CAN_ATTACK");
});

test("a target in multi-combat leaves the aggressor in single-way open until they hit back", (t) => {
  const s = scene(t, MULTI_EDGE);
  assert.deepEqual([s.aggressor, s.target, s.third].map(core.AreaManager.inMulti), [false, true, false], "setup: the edge");
  oneHit(s);
  assert.equal(permission(s.third, s.aggressor), "CAN_ATTACK");
  attack(s.target, s.aggressor);
  s.until(() => attackedBy(s.aggressor, s.target), "the target hits back");
  assert.equal(permission(s.third, s.aggressor), "TARGET_IN_COMBAT");
});

test("Bounty Hunter holds only the player who was attacked, on a PvP world too", (t) => {
  pvpWorld(t);
  const s = scene(t, BOUNTY_HUNTER_ARENA);
  s.tick(12); // past the immunity for entering the arena
  oneHit(s);
  assert.equal(permission(s.third, s.aggressor), "CAN_ATTACK");
  assert.equal(permission(s.third, s.target), "TARGET_IN_COMBAT");
});

test("an aggressive monster can't join in single-way combat; in singles-plus it still can", (t) => {
  for (const [where, expected] of [[SINGLE, "TARGET_IN_COMBAT"], [AGILITY_COURSE, "CAN_ATTACK"]]) {
    const s = scene(t, where);
    const npc = skeleton(t, where);
    assert.equal(permission(npc, s.aggressor), "CAN_ATTACK", "setup");
    oneHit(s);
    assert.equal(permission(npc, s.aggressor), expected);
    npc.setOwner(s.target);
    assert.equal(CanAttackResponse[CombatFactory.canAttackPermission(npc, s.aggressor, true)], "CAN_ATTACK", "the target's own thrall");
  }
});

test("a player's death ends the hold on them", (t) => {
  const s = scene(t, SINGLE);
  oneHit(s);
  s.aggressor.getCombat().setUnderAttack(null); // as PlayerDeath and the ends of games do
  assert.equal(permission(s.third, s.aggressor), "CAN_ATTACK");
});

test("a fight that comes from multi-combat into single-way goes on while the aggressor is held for another target", (t) => {
  const s = scene(t, MULTI_EDGE);
  s.move(s.target, 0);
  s.move(s.aggressor, -1);
  oneHit(s); // in single-way
  s.move(s.aggressor, 2);
  s.move(s.third, 1);
  attack(s.third, s.aggressor);
  s.until(() => attackedBy(s.aggressor, s.third), "the third player hits them in multi-combat");
  s.move(s.aggressor, -1);
  s.move(s.third, -2);
  assert.equal(permission(s.third, s.aggressor), "CAN_ATTACK");
  const npc = skeleton(t, [MULTI_EDGE[0] - 1, MULTI_EDGE[1]]);
  assert.equal(permission(npc, s.aggressor), "TARGET_IN_COMBAT", "a monster that was not fighting them");
  s.aggressor.getCombat().setUnderAttack(npc);
  assert.equal(permission(npc, s.aggressor), "CAN_ATTACK", "one that was");
});

/** The aggressor is held for the target; the third player and then a monster hit them in multi-combat, and all come into single-way. */
function hitByThirdThenMonster(t) {
  const s = scene(t, MULTI_EDGE);
  s.move(s.target, 0);
  s.move(s.aggressor, 2);
  s.move(s.third, 1);
  const roll = t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => false);
  attack(s.third, s.aggressor);
  s.until(() => attackedBy(s.aggressor, s.third), "the third player hits them in multi-combat");
  const hit = s.cycle();
  assert.equal(s.aggressor.getCombat().ticksSinceAttackBy(s.third), Infinity, "setup: a 0");
  roll.mock.restore();
  s.third.getCombat().reset();
  const npc = skeleton(t, [MULTI_EDGE[0] + 2, MULTI_EDGE[1]]);
  npc.getCombat().attack(s.aggressor);
  assert.equal(npc.getCombat().performNewAttack(true), true);
  s.until(() => attackedBy(s.aggressor, npc), "the monster hits them");
  npc.getCombat().reset();
  const monsterHit = s.cycle();
  s.move(s.aggressor, -1);
  s.move(s.third, -2);
  oneHitOn(s);
  return { ...s, hit, monsterHit, fourth: s.join("pj-fourth", -2) };
}

test("the last player to hit the aggressor goes on once a monster has hit them too; nobody else may", (t) => {
  const s = hitByThirdThenMonster(t);
  s.until(() => permission(s.third, s.aggressor) === "CAN_ATTACK", "the third player may go on");
  assert.equal(s.cycle() - s.monsterHit, 8, "once the monster's own timer has run out");
  assert.equal(permission(s.fourth, s.aggressor), "TARGET_IN_COMBAT", "somebody who had not hit them");
  while (s.cycle() - s.hit < 19) s.tick();
  assert.equal(permission(s.third, s.aggressor), "CAN_ATTACK");
  s.tick();
  assert.equal(permission(s.third, s.aggressor), "TARGET_IN_COMBAT", "20 ticks after their hit");
});

for (const [where, held] of [["", false], [", also while an agility obstacle holds it back", true]]) test(`a player's explosion or lightning bolt on the aggressor changes neither who goes on nor for how long${where}`, (t) => {
  const s = hitByThirdThenMonster(t);
  s.tick(8); // the monster's own timer
  const both = () => [s.third, s.fourth].map((who) => permission(who, s.aggressor));
  assert.deepEqual(both(), ["CAN_ATTACK", "TARGET_IN_COMBAT"], "setup");
  while (s.cycle() - s.hit < 18) s.tick();
  if (held) s.aggressor.getCombat().holdFullStall(true);
  const hitpoints = s.aggressor.getHitpoints();
  s.aggressor.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(5, core.HitMask.RED).setSource(s.fourth).markCreditsSource().markAttack()]);
  s.tick();
  assert.equal(s.aggressor.getHitpoints(), hitpoints - (held ? 0 : 5));
  assert.equal(s.aggressor.getCombat().ticksSinceAttackedByPlayer(), 0, "it counts as an attack on them");
  assert.deepEqual(both(), ["CAN_ATTACK", "TARGET_IN_COMBAT"]);
  s.tick();
  assert.deepEqual(both(), ["TARGET_IN_COMBAT", "TARGET_IN_COMBAT"], "20 ticks after the third player's own hit");
});

test("a player who left the world, or whose fight with the aggressor is over, is held off like anybody else", (t) => {
  const left = hitByThirdThenMonster(t);
  left.tick(8);
  assert.equal(permission(left.third, left.aggressor), "CAN_ATTACK", "setup");
  left.third.getCombat().forgetFights(); // as a logout does
  assert.equal(permission(left.third, left.aggressor), "TARGET_IN_COMBAT");
  t.mock.restoreAll();
  const over = hitByThirdThenMonster(t);
  over.aggressor.getCombat().setUnderAttack(null); // as PlayerDeath and the ends of games do
  over.tick(5);
  oneHitOn(over);
  assert.ok(over.cycle() - over.hit < 20, "setup: inside the timer from the third player's hit");
  assert.equal(permission(over.third, over.aggressor), "TARGET_IN_COMBAT");
});

test("a shot that lands after its target left multi-combat doesn't end the fight the aggressor is in", (t) => {
  const s = scene(t, [MULTI_EDGE[0] + 4, MULTI_EDGE[1]]);
  attack(s.third, s.aggressor);
  s.until(() => attackedBy(s.aggressor, s.third), "the third player hits them in multi-combat");
  s.third.getCombat().reset();
  arrowInTheAir(s);
  s.aggressor.getCombat().reset();
  s.move(s.target, -4);
  s.until(() => attackedBy(s.target, s.aggressor), "it lands in single-way");
  s.move(s.aggressor, -5);
  s.move(s.third, -6);
  assert.equal(permission(s.third, s.aggressor), "CAN_ATTACK");
});

for (const [name, where] of [["single-way", SINGLE], ["singles-plus", AGILITY_COURSE]]) {
  // Jagex, PJ Timer Beta & Chat Changes (1 December 2021): "if Player A should attack the NPC themselves in this time, the
  // PJ Timer will be removed".
  test(`attacking a monster ends the aggressor's hold, in ${name} combat`, (t) => {
    const s = scene(t, where), npc = skeleton(t, where);
    oneHit(s);
    s.aggressor.getCombat().attack(npc);
    assert.equal(permission(s.third, s.aggressor), "TARGET_IN_COMBAT", "not before the swing");
    s.until(() => npc.getCombat().getHitQueue().hasIncomingPlayerHit(), "they swing at the monster");
    assert.equal(permission(s.third, s.aggressor), "CAN_ATTACK");
    s.aggressor.getCombat().reset();
    oneHit(s);
    assert.equal(permission(s.third, s.aggressor), "TARGET_IN_COMBAT", "another swing at a player holds them again");
  });
}

test("an arrow that lands after the aggressor turned to a monster doesn't start the hold again", (t) => {
  const s = scene(t, SINGLE), npc = skeleton(t, SINGLE);
  arrowInTheAir(s);
  s.aggressor.getCombat().attack(npc);
  assert.equal(s.aggressor.getCombat().performNewAttack(true), true);
  assert.ok(s.target.getCombat().getAttacker() == null, "setup: it is still in the air");
  s.aggressor.getCombat().reset();
  s.until(() => attackedBy(s.target, s.aggressor), "it lands");
  assert.equal(permission(s.third, s.aggressor), "CAN_ATTACK");
});

// Ours: no source covers a cannon, whose shots are not the owner's own swings.
test("a shot of the aggressor's cannon at a monster ends their hold, somebody else's doesn't", (t) => {
  const Firing = require("../plugins/items/dwarfcannon/Firing.DwarfCannon");
  const s = scene(t, SINGLE), npc = skeleton(t, SINGLE);
  delete npc.isRegistered; // the cannon looks through the world's own list
  core.World.getNpcs().add(npc, true);
  t.after(() => core.World.getNpcs().remove(npc));
  /** A standing cannon two tiles south of the monster, turned and fired until it shoots. */
  const shoot = (player) => {
    const centre = new core.Location(SINGLE[0], SINGLE[1] - 2, 0);
    const cannon = { owner: player.getUsername(), player, kind: "plain", sw: centre.transform(-1, -1), centre, stage: 4,
      steel: 5, granite: 0, direction: 0, firing: true, firedAt: s.cycle() - 2, age: 0 };
    s.until(() => { Firing.tick(cannon); return cannon.steel < 5; }, "the cannon shoots");
    assert.ok(npc.getCombat().getHitQueue().hasIncomingPlayerHit(), "setup: at the monster");
    npc.getCombat().getHitQueue().clear();
  };
  oneHit(s);
  shoot(s.third);
  assert.equal(permission(s.third, s.aggressor), "TARGET_IN_COMBAT");
  shoot(s.aggressor);
  assert.equal(permission(s.third, s.aggressor), "CAN_ATTACK");
  s.tick(5);
  oneHit(s);
  assert.equal(permission(s.third, s.aggressor), "TARGET_IN_COMBAT", "another swing at a player holds them again");
});

test("hurting a monster with dynamite(p) ends the aggressor's hold", (t) => {
  const s = scene(t, SINGLE), npc = skeleton(t, SINGLE);
  npc.setHitpoints(npc.getMaxHitpoints());
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => true);
  const { TINDERBOX, DYNAMITE_P_ } = core.ItemIdentifiers;
  [TINDERBOX, DYNAMITE_P_].forEach((id, slot) => s.aggressor.getInventory().setItem(slot, new core.Item(id, 1)));
  oneHit(s);
  const used = { player: s.aggressor, target: npc, definition: npc.getCurrentDefinition(s.aggressor), npcId: npc.getId(),
    targetIndex: npc.getIndex(), interfaceId: core.Inventory.INTERFACE_ID, item: s.aggressor.getInventory().get(1), itemId: DYNAMITE_P_, slot: 1, handled: false };
  assert.equal(PM.emitItemOnNpc(used), true);
  assert.equal(permission(s.third, s.aggressor), "TARGET_IN_COMBAT", "not before the blast");
  s.until(() => { core.TaskManager.process(); return attackedBy(npc, s.aggressor); }, "the blast hurts it");
  assert.equal(permission(s.third, s.aggressor), "CAN_ATTACK");
});
