// Run after `yarn build`: node --test tests/deadman-charms-drops-off.test.cjs
//
// The ordinary world with DeadmanMode off (the default): charms do nothing, no monster drops a charm, a Deadman emblem
// or an Ancient Warriors' weapon, gathering is not tripled or noted, and the chest is not there, even for a character
// whose profile says "deadman" and with every roll forced to hit. The Deadman counterpart is
// tests/deadman-charms-drops.test.cjs.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Effects = require("../dist/game/content/combat/EquipmentEffects");

const CHARMS = [30676, 30679, 30682, 30685];
const realRandom = Math.random;
let core, next = 9600, generated;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.pluginConfigCache = {};
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.emitServerStartup({});
  PM.createApi("DeadmanOffTest").onCustomEvent("npc-drops:generated", (event) => { generated?.push(...event.drops); });
});
after(() => { Math.random = realRandom; PM.emitServerShutdown({}); });

function character(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`ordcharm${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3200, 3700, 0));
  player.setProfile("deadman");
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

test("a Wilderness kill of a level 624 monster drops no charm, emblem or Ancient Warriors' weapon, however the dice fall", (t) => {
  const p = character(t);
  const npc = new core.NPC(core.NpcIdentifiers.GENERAL_GRAARDOR, new core.Location(3200, 3700, 0));
  npc.setHitpoints(1000);
  generated = [];
  Math.random = () => 0;
  PM.emitNpcDeath({ npc, npcId: npc.getId(), killer: p, location: npc.getLocation(), damagers: [p], remains: null });
  Math.random = realRandom;
  const ids = generated.map((drop) => drop.itemId);
  assert.deepEqual(ids.filter((id) => CHARMS.includes(id) || id === 12751 || [22622, 22613, 22610, 22647, 22636, 22634].includes(id)), []);
});

test("charms in the inventory change nothing, and nothing is registered for them", (t) => {
  const p = character(t);
  for (const [slot, id] of CHARMS.entries()) p.getInventory().setItem(slot, new core.Item(id, 1));
  p.getCombat().setTarget(new core.NPC(core.NpcIdentifiers.GENERAL_GRAARDOR, new core.Location(3200, 3700, 0)));
  assert.equal(Effects.applyMeleeAttackAccuracyModifiers(p, 100), 100);
  assert.equal(Effects.applyRunEnergyDrainModifiers(p, 7), 7);
  assert.equal(Effects.applyPrayerDrainRateModifiers(p, 12), 12);
  const thrall = { player: p, maxHit: 3 };
  PM.emitCustomEvent("magic:thrall-max-hit", thrall);
  assert.equal(thrall.maxHit, 3);
});

test("a gathered log is not tripled or noted", (t) => {
  const p = character(t);
  p.getInventory().setItem(0, new core.Item(30682, 1));
  p.getInventory().setItem(1, new core.Item(30679, 1));
  const request = { player: p, itemId: core.ItemIdentifiers.LOGS, amount: 1, stored: 0, skill: core.Skill.WOODCUTTING, xp: 25 };
  PM.emitCustomEvent("storage:gather", request);
  assert.equal(request.stored, 0);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.LOGS), 0);
});

test("there is no Deadman's chest to loot", (t) => {
  const p = character(t);
  const handled = PM.emitObjectInteraction({
    player: p, objectId: 60248, clickType: 1, handled: false, location: { x: 3052, y: 3671, z: 0 },
    object: { getId: () => 60248, getLocation: () => new core.Location(3052, 3671, 0), getDefinition: () => ({ getName: () => "Deadman's chest", getInteractions: () => ["Loot"] }) },
  });
  assert.equal(handled, false);
});

test("a Farming harvest and a chinchompa catch are not tripled or noted", (t) => {
  const p = character(t);
  p.getInventory().setItem(0, new core.Item(30682, 1));
  p.getInventory().setItem(1, new core.Item(30679, 1));
  const harvest = { player: p, crop: "SNAPE_GRASS", patch: null, itemId: 231, amount: 1, experience: 10, stored: 0 };
  PM.emitCustomEvent("farming:pick", harvest);
  assert.deepEqual([harvest.itemId, harvest.amount, harvest.experience], [231, 1, 10]);
  const catchRequest = { player: p, npcId: 5079, rewards: [[10033, 1]], xp: 198, catches: 1 };
  PM.emitCustomEvent("hunter:rewards", catchRequest);
  assert.deepEqual([catchRequest.xp, catchRequest.rewards[0][1]], [198, 1]);
});

test("an open reagent pouch is no room for a harvest it never takes", () => {
  const core = PM.getCoreApi();
  const id = (name) => { for (let i = 20000; i < 40000; i++) if (core.CacheDefinitions.getItem(i)?.name === name) return i; };
  const pouch = id("Open reagent pouch");
  const inventory = { getValidItems: () => [new core.Item(pouch)], contains: (item) => item === pouch };
  const player = { getInventory: () => inventory, getAttribute: () => undefined, getEquipment: () => ({ getValidItems: () => [] }), getProfile: () => "main" };
  const ask = (containers) => { const r = { player, itemId: core.ItemIds.LIMPWURT_ROOT, skill: core.Skill.FARMING, room: false, containers }; PM.emitCustomEvent("storage:room", r); return r.room; };
  assert.equal(ask(undefined), true);
  assert.equal(ask(false), false);
});
