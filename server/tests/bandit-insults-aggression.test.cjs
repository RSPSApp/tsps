// Run after `yarn build`: node --test tests/bandit-insults-aggression.test.cjs
// The Desert Bandit Camp's bandits are aggressive to a player wearing a Saradomin or Zamorak item, and shout
// once as they engage (Wiki: Bandit (Bandit Camp)). Real Player, real bandit NPC, real aggression pass and
// the camp's registered area; no client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NpcAggression } = require("../dist/game/entity/impl/npc/NpcAggression");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const itemId = (name) => [...Array(40000).keys()].find((id) => core.ItemDefinition.forId(id)?.getName?.() === name);

function scene(t, { at = [3170, 2980, 0], npcAt = [3172, 2980, 0], combatLevel = 126, id = 690 } = {}) {
  const player = new Player(null);
  player.setUsername("bandit-aggression");
  const sender = new Proxy({ getVarbit: () => 0, getVarp: () => 0 }, { get: (object, key) => object[key] ?? (() => sender) });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true, processPackets: () => {} });
  player.setLocation(new core.Location(...at));
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.autoRetaliateReturn = () => false;
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setCurrentLevel(skill, combatLevel === 126 ? 99 : 1);
    player.getSkillManager().setMaxLevel(skill, combatLevel === 126 ? 99 : 1);
  }
  const npc = core.NPC.create(id, new core.Location(...npcAt));
  npc.setSpawnPosition(new core.Location(...npcAt));
  npc.isRegistered = () => true;
  npc.setNeedsPlacement(false);
  const shouts = [];
  npc.forceChat = (line) => shouts.push(line);
  t.after(() => { core.World.unregisterNpcPosition(npc); core.World.unregisterPlayerPosition(player); });
  const settle = () => { for (let i = 0; i < 2; i++) AreaManager.process(player); };
  return { player, npc, shouts, settle, hunt: () => NpcAggression.runAggression(player, [npc]) };
}

test("a bandit hunts and shouts at a player wearing a Saradomin item, once", (t) => {
  const s = scene(t);
  s.player.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(itemId("Holy symbol")));
  s.settle();
  s.hunt();
  assert.equal(s.npc.getCombat().getTarget(), s.player, "aggressive on approach, without a first blow");
  assert.deepEqual(s.shouts, ["Time to die, Saradominist filth!"]);
  s.hunt();
  assert.equal(s.shouts.length, 1, "once per bandit and player");
});

test("a bandit hunts and shouts at a Zamorak item, even for a low combat level", (t) => {
  const s = scene(t, { combatLevel: 3 });
  s.player.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(itemId("Unholy symbol")));
  s.settle();
  s.hunt();
  assert.equal(s.npc.getCombat().getTarget(), s.player);
  assert.deepEqual(s.shouts, ["Prepare to suffer, Zamorakian scum!"]);
});

test("without a god item, or outside the camp, a bandit stays passive", (t) => {
  const plain = scene(t);
  plain.settle();
  plain.hunt();
  assert.equal(plain.npc.getCombat().getTarget(), null, "no god item");
  assert.deepEqual(plain.shouts, []);
  const away = scene(t, { at: [3300, 2975, 0], npcAt: [3302, 2975, 0] });
  away.player.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(itemId("Holy symbol")));
  away.settle();
  away.hunt();
  assert.equal(away.npc.getCombat().getTarget(), null, "east of the camp, other bandits don't care");
  assert.deepEqual(away.shouts, []);
});

test("a god-item player far from a bandit's spawn is not hunted (the aggression range still applies); one at its spawn is", (t) => {
  const far = scene(t, { at: [3170, 2980, 0], npcAt: [3172, 2980, 0] });
  far.npc.setSpawnPosition(new core.Location(3152, 2980, 0)); // 20 tiles from the player
  far.player.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(itemId("Holy symbol")));
  far.settle();
  far.hunt();
  assert.equal(far.npc.getCombat().getTarget(), null, "spawn out of aggression range: no hunt");
  assert.deepEqual(far.shouts, []);
  const near = scene(t, { combatLevel: 3 });
  near.player.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(itemId("Unholy symbol")));
  near.settle();
  near.hunt();
  assert.equal(near.npc.getCombat().getTarget(), near.player, "next to its spawn, any combat level is hunted");
});

// The plugins only read a blow's figures; the camp's rule needs none of them.
const HIT = { getTotalDamage: () => 0, isAccurate: () => false, getCombatType: () => null, getHits: () => [], getHandleAfterHitEffects: () => false };

test("a blow at one bandit sets the standing ones nearby on the player, each shouting once; the sitting ones stay out", (t) => {
  const s = scene(t, { combatLevel: 3 });
  const attacked = scene(t, { npcAt: [3169, 2980, 0] });
  const sitting = scene(t, { npcAt: [3171, 2981, 0], id: 694 });
  const hunt = () => NpcAggression.runAggression(s.player, [s.npc, sitting.npc]);
  s.settle();
  hunt();
  assert.ok(s.npc.getCombat().getTarget() == null, "no fight yet");
  PM.emitCombatHitResolved({ attacker: s.player, target: attacked.npc, hit: HIT });
  assert.deepEqual(attacked.shouts, [], "the one attacked says nothing");
  // rsprox 227/01757: the blow lands on tick 20256, the others join on 20258; a second blow does not put it off.
  const now = core.World.getProcessCycle();
  const clock = t.mock.method(core.World, "getProcessCycle", () => now + 1);
  PM.emitCombatHitResolved({ attacker: s.player, target: attacked.npc, hit: HIT });
  hunt();
  assert.ok(s.npc.getCombat().getTarget() == null, "not on the next tick");
  clock.mock.mockImplementation(() => now + 2);
  hunt();
  assert.ok(s.npc.getCombat().getTarget() === s.player, "joins in");
  assert.deepEqual(s.shouts, ["You picked the wrong place to start trouble!"]);
  hunt();
  assert.equal(s.shouts.length, 1, "it has the player already");
  assert.ok(sitting.npc.getCombat().getTarget() == null);
  assert.deepEqual(sitting.shouts, []);
});

// rsprox 227/01757 and 227/01845: they join a fight, and first shout at a god item, from up to 5 tiles.
test("a standing bandit joins a fight, or hunts a god item, from 5 tiles and not from 6", (t) => {
  for (const id of [690, 695]) {
    for (const [tiles, joins] of [[5, true], [6, false]]) {
      const offended = scene(t, { npcAt: [3170 + tiles, 2980, 0], id });
      offended.player.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(itemId("Holy symbol")));
      offended.settle();
      offended.hunt();
      assert.equal(offended.npc.getCombat().getTarget() === offended.player, joins, `${id}, god item, ${tiles} tiles`);
      const fighting = scene(t, { npcAt: [3170 + tiles, 2980, 0], id });
      const attacked = scene(t, { npcAt: [3169, 2980, 0] });
      fighting.settle();
      PM.emitCombatHitResolved({ attacker: fighting.player, target: attacked.npc, hit: HIT });
      const clock = t.mock.method(core.World, "getProcessCycle", ((now) => () => now + 2)(core.World.getProcessCycle()));
      fighting.hunt();
      clock.mock.restore();
      assert.equal(fighting.npc.getCombat().getTarget() === fighting.player, joins, `${id}, fight, ${tiles} tiles`);
    }
  }
});

test("with no god item and no blow struck, a bandit 5 tiles away leaves every player alone", (t) => {
  for (const combatLevel of [3, 126]) {
    const s = scene(t, { npcAt: [3175, 2980, 0], combatLevel });
    s.settle();
    s.hunt();
    assert.ok(s.npc.getCombat().getTarget() == null, `combat ${combatLevel}`);
    assert.deepEqual(s.shouts, []);
  }
});

test("bandits do not join in long after the last blow, nor for a bandit elsewhere", (t) => {
  const later = scene(t);
  later.settle();
  PM.emitCombatHitResolved({ attacker: later.player, target: later.npc, hit: HIT });
  const now = core.World.getProcessCycle();
  const clock = t.mock.method(core.World, "getProcessCycle", () => now + 16);
  later.hunt();
  assert.ok(later.npc.getCombat().getTarget() == null);
  clock.mock.mockImplementation(() => now + 15);
  later.hunt();
  assert.ok(later.npc.getCombat().getTarget() === later.player, "still in time");
  const elsewhere = scene(t);
  const other = scene(t, { npcAt: [3302, 2975, 0] });
  elsewhere.settle();
  PM.emitCombatHitResolved({ attacker: elsewhere.player, target: other.npc, hit: HIT });
  clock.mock.mockImplementation(() => now + 17);
  elsewhere.hunt();
  assert.ok(elsewhere.npc.getCombat().getTarget() == null);
});
