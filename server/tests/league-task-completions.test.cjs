// Run after `yarn build`: node --test tests/league-task-completions.test.cjs
// Demonic Pacts tasks that could not be completed, done through the content that does them:
// - "Pet Renu": Renu's Pet was unanswered ("Nothing interesting happens."). RSProx 237/1098 ticks 9659-9666: busy on the
//   arrival, the headpat (human_quetzal_headpat / npc_quetzal_headpat) and the task two ticks later, busy off at seven.
// - "Shoot 6 iron arrows": no producer counted shots. The core's ammunition payment reports `ranged:ammo-fired`.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { GameConstants } = require("../dist/game/GameConstants");

let core;
let next = 1900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A new Demonic Pacts character in Civitas illa Fortis, logged in through the real hooks, its tutorial done. */
function pactsCharacter(t, at = [1697, 3140, 0]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`ltc${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => (messages.push(String(text)), send(text, ...rest));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, messages };
}

function done(player, id) {
  const query = { player, ids: [] };
  PM.emitCustomEvent("league:completed-tasks", query);
  return query.ids.includes(id);
}

function tick(count = 1) {
  for (let i = 0; i < count; i++) core.TaskManager.process();
}

test("the two tasks are Demonic Pacts' and have a trigger", () => {
  const triggers = require("../plugins/modes/data/league-task-triggers.json")["6"];
  assert.deepEqual(triggers["pet-renu"], { kind: "deed", event: "quetzals:renu-petted", count: 1 });
  assert.deepEqual(triggers["shoot-6-iron-arrows"], { kind: "deed", event: "ranged:ammo-fired", items: ["Iron arrow"], sum: "amount", count: 6 });
});

test("Pet Renu: the headpat two ticks after the arrival completes the task; busy until the seventh", (t) => {
  const { player, messages } = pactsCharacter(t);
  const renuId = core.NpcIdentifiers.RENU_3; // quetzal_child_green, the form RSProx 237/1098 petted
  const definition = core.NpcDefinition.forId(renuId);
  const clickType = definition.getActions().findIndex((action) => action === "Pet") + 1;
  assert.ok(clickType > 0, "Renu offers Pet");
  const renu = new core.NPC(renuId, new core.Location(1696, 3141, 0));
  renu.setRegistered(true);
  t.after(() => renu.setRegistered(false));
  const animations = [];
  player.performAnimation = (animation) => animations.push(["player", animation.getId()]);
  renu.performAnimation = (animation) => animations.push(["renu", animation.getId()]);
  const busy = core.CacheDefinitions.getVarbitId("busy");
  const busyValues = [];
  const sendVarbit = player.getPacketSender().sendVarbit.bind(player.getPacketSender());
  player.getPacketSender().sendVarbit = (id, value) => (id === busy && busyValues.push(value), sendVarbit(id, value));

  assert.equal(PM.emitNpcInteraction({ player, npc: renu, definition, npcId: renuId, npcIndex: 1, clickType, handled: false }), true, "Pet is answered");
  assert.deepEqual(busyValues, [1], "busy on the arrival");
  assert.ok(!messages.includes("Nothing interesting happens."));
  tick();
  assert.equal(done(player, "pet-renu"), false, "nothing yet a tick later");
  assert.equal(player.getMovementQueue().isMovementBlocked(), true);
  tick();
  assert.equal(done(player, "pet-renu"), true, "Pet Renu on the headpat");
  assert.deepEqual(animations, [
    ["player", core.CacheDefinitions.getSeqId("human_quetzal_headpat")],
    ["renu", core.CacheDefinitions.getSeqId("npc_quetzal_headpat")],
  ]);
  tick(4);
  assert.deepEqual(busyValues, [1]);
  tick();
  assert.deepEqual(busyValues, [1, 0], "busy off seven ticks after the arrival");
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
});

test("Shoot 6 iron arrows: six iron arrows fired, kept or not; bronze ones do not count", (t) => {
  const { player } = pactsCharacter(t);
  const I = core.ItemIdentifiers;
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.SHORTBOW, 1));
  player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(I.BRONZE_ARROW, 100));
  const at = player.getLocation().clone();
  for (let shot = 0; shot < 6; shot++) core.CombatFactory.decrementAmmo(player, at, 1);
  assert.equal(done(player, "shoot-6-iron-arrows"), false, "bronze arrows are not iron arrows");
  player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(I.IRON_ARROW, 100));
  for (let shot = 0; shot < 5; shot++) core.CombatFactory.decrementAmmo(player, at, 1);
  assert.equal(done(player, "shoot-6-iron-arrows"), false, "five are not six");
  core.CombatFactory.decrementAmmo(player, at, 1);
  assert.equal(done(player, "shoot-6-iron-arrows"), true, "the sixth completes it");
});
