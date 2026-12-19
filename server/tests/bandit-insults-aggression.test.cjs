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

function scene(t, { at = [3170, 2980, 0], npcAt = [3172, 2980, 0], combatLevel = 126 } = {}) {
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
  const id = [...Array(20000).keys()].find((each) => core.CacheDefinitions.getNpc(each)?.name === "Bandit");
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
