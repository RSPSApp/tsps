// Run after `yarn build`: node --test tests/uncredited-kill-quest.test.cjs
// A ring of recoil's, Vengeance's or poison's damage gives nobody the kill, so there is no death event. A quest
// still hears that its NPC died (Wiki, Biohazard: "Rings of recoil work against the mourner ... and the key will
// still drop."), while drops and kill counts do not.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Location } = require("../dist/game/model/Location");
const { World } = require("../dist/game/World");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const { HitMask } = require("../dist/game/content/combat/hit/HitMask");

// The Grand Tree: the foreman killed at stage 80 leaves the lumber order and moves the quest to 90.
const STAGE_RELEASED = 80;
const STAGE_LUMBER_ORDER = 90;

let core;
let quest;
const kills = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  core = PluginManager.getCoreApi();
  require("../plugins/quests/Quests.plugin").register(PluginManager.createApi("Quests"));
  // Stands for drops, Slayer and kill counts.
  PluginManager.createApi("KillCounter").onNpcDeath((event) => kills.push(event));
  quest = require("../plugins/quests/QuestRuntime").questNamed("The Grand Tree");
});

let next = 9500;
function foremanFight(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername("forester" + player.getIndex()); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new Location(3222, 3218, 0));
  const npc = new NPC(core.NpcIdentifiers.FOREMAN, new Location(3223, 3218, 0));
  npc.setRegistered(true);
  t.after(() => { player.setRegistered(false); npc.setRegistered(false); });
  quest.setStage(player, STAGE_RELEASED);
  kills.length = 0;
  return { player, npc };
}

function ticks(npc, count = 20) {
  for (let i = 0; i < count; i++) {
    World.processCycle++;
    npc.getCombat().getHitQueue().process(World.getProcessCycle());
    TaskManager.process();
  }
}

function recoil(player, npc) {
  npc.setHitpoints(1);
  CombatFactory.handleRecoil(player, npc, 100);
  ticks(npc);
}

function poison(npc) {
  npc.setHitpoints(1);
  npc.getCombat().getHitQueue().addPendingDamage([new HitDamage(6, HitMask.GREEN)]);
  ticks(npc);
}

const orders = (player) => player.getInventory().getAmount(core.ItemIdentifiers.LUMBER_ORDER);

test("a ring of recoil's kill takes the quest's step, and is nobody's kill", (t) => {
  const { player, npc } = foremanFight(t);
  recoil(player, npc);
  assert.equal(npc.getHitpoints(), 0);
  assert.equal(quest.getStage(player), STAGE_LUMBER_ORDER);
  assert.equal(orders(player), 1);
  assert.equal(kills.length, 0);
});

test("poison finishing the player's own quest NPC takes the step", (t) => {
  const { player, npc } = foremanFight(t);
  npc.setOwner(player);
  poison(npc);
  assert.equal(quest.getStage(player), STAGE_LUMBER_ORDER);
  assert.equal(kills.length, 0);
});

test("poison on an NPC no player fought or owns is nobody's", (t) => {
  const { player, npc } = foremanFight(t);
  poison(npc);
  assert.equal(npc.getHitpoints(), 0);
  assert.equal(quest.getStage(player), STAGE_RELEASED);
});

test("a death nothing of a player's dealt stays silent", (t) => {
  const { player, npc } = foremanFight(t);
  npc.setOwner(player);
  npc.setHitpoints(1);
  npc.getCombat().getHitQueue().addPendingDamage([new HitDamage(5, HitMask.RED)]);
  ticks(npc);
  assert.equal(npc.getHitpoints(), 0);
  assert.equal(quest.getStage(player), STAGE_RELEASED);
});

test("Biohazard's mourner still leaves one key to a ring of recoil", (t) => {
  const { player } = foremanFight(t);
  const mourner = new NPC(core.NpcIdentifiers.MOURNER_14, new Location(3223, 3218, 0));
  mourner.setRegistered(true);
  t.after(() => mourner.setRegistered(false));
  require("../plugins/quests/QuestRuntime").questNamed("Biohazard").setStage(player, 6);
  mourner.getCombat().setTarget(player);
  recoil(player, mourner);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.KEY_2), 1);
});

test("a kill with a killer takes the step once", (t) => {
  const { player, npc } = foremanFight(t);
  npc.getCombat().addDamage(player, 10);
  poison(npc);
  assert.equal(quest.getStage(player), STAGE_LUMBER_ORDER);
  assert.equal(orders(player), 1);
  assert.equal(kills.length, 1);
});
