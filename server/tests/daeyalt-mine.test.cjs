// The Daeyalt essence mine: the stairs, the moving rock, mining it, and Noranna's conversion.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");

let core;
let next = 2400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3631, 3339);
  core.RegionManager.loadMapFiles(3674, 9765);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const I = () => core.ItemIdentifiers;
const ticks = async (f, count) => {
  for (let i = 0; i < count; i++) {
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getMovementQueue().process();
    core.TaskManager.process();
    f.player.needsPlacement = false;
  }
};

function character(t, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`daeyalt${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(...at));
  const connection = new ClientConnection(channel);
  connection.player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:type", 4);
  player.setAttribute("league:areas", [1, 5]);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  const messages = [];
  t.mock.method(player.getPacketSender(), "sendMessage", (message) => { messages.push(message); return player.getPacketSender(); });
  t.after(() => { core.TaskManager.cancelTasks(player.getIndex()); player.setRegistered(false); });
  return { player, connection, messages };
}

async function send(f, packet, count = 4) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
  await ticks(f, count);
}

const disguise = (f) => ["top", "legs", "shoes"].forEach((piece) => {
  const id = { top: 24676, legs: 24678, shoes: 24680 }[piece];
  const slot = { top: core.Equipment.BODY_SLOT, legs: core.Equipment.LEG_SLOT, shoes: core.Equipment.FEET_SLOT }[piece];
  f.player.getEquipment().setItem(slot, new core.Item(id, 1));
});

const done = (f) => {
  const Common = require("../plugins/modes/leaguetasks/Common.LeagueTasks");
  return Common.completedIds(f.player).includes("convert-2-000-daeyalt-shards-into-essence");
};

function noranna(t, f) {
  const at = f.player.getLocation();
  const npc = core.NPC.create(9676, new core.Location(at.getX() + 1, at.getY(), at.getZ()));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

test("the stairs need Sins of the Father, then lead down and back up", async (t) => {
  const f = character(t, [3633, 3340, 0]);
  let done = false;
  t.mock.method(PM, "emitCustomEvent", new Proxy(PM.emitCustomEvent, {
    apply(real, _self, [name, payload]) {
      const result = real.call(PM, name, payload);
      if (name === "quest:is-complete" && payload.key === "sins_of_the_father") payload.complete = done;
      return result;
    },
  }));
  const climb = (objectId, x, y, action) => send(f, { type: "object_option", id: objectId, x, y, action }, 8);
  await climb(39092, 3631, 3339, "Climb-down");
  assert.equal(f.player.getLocation().getY() < 4000, true);
  assert.match(f.messages.join(" "), /Sins of the Father/);
  done = true;
  await climb(39092, 3631, 3339, "Climb-down");
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], [3696, 9764, 2], f.messages.join(" "));
  await climb(39093, 3696, 9765, "Climb-up");
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], [3633, 3340, 0]);
});

test("the active rock is mined for shards, and moves to another spot", async (t) => {
  const f = character(t, [3674, 9764, 2]);
  const Rock = require("../plugins/skills/mining/DaeyaltEssence.Mining");
  const spot = Rock._test.state().active;
  f.player.moveTo(new core.Location(spot.x + 3, spot.y + 1, 2));
  f.player.needsPlacement = false;
  f.player.getSkillManager().setCurrentLevel(core.Skill.MINING, 70, false).setMaxLevels(core.Skill.MINING, 70, false);
  f.player.getInventory().add(new core.Item(I().DRAGON_PICKAXE), true);
  t.mock.method(Math, "random", () => 0.9);
  await send(f, { type: "object_option", id: 39095, x: spot.x, y: spot.y, action: "Mine" }, 8);
  const held = f.player.getInventory().getAmount(I().DAEYALT_SHARD);
  assert.ok(held >= 2, `shards mined: ${held} ${f.messages} ${f.player.getLocation()} ${JSON.stringify(spot)} ${f.player.getDialogueManager().isActive()} ${core.MapObjects.get(39095, new core.Location(spot.x, spot.y, 2), null)?.getDefinition().getName()}`);
  Rock._test.move();
  assert.notEqual(Rock._test.state().active, spot);
  await ticks(f, 2);
  const stopped = f.player.getInventory().getAmount(I().DAEYALT_SHARD);
  await ticks(f, 8);
  assert.equal(f.player.getInventory().getAmount(I().DAEYALT_SHARD), stopped, "the miner stops when the rock moves");
});

test("Noranna converts shards into banked essence; 2,000 at once completes the task, 1,999 does not", async (t) => {
  for (const [amount, expected] of [[1999, false], [2000, true]]) {
    const f = character(t, [3692, 9763, 2]);
    disguise(f);
    const npc = noranna(t, f);
    f.player.getInventory().adds(I().DAEYALT_SHARD, amount);
    await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 3 });
    assert.ok(f.player.getEnteredAmountAction(), f.messages.join(" "));
    f.player.getEnteredAmountAction().execute(5000);
    assert.equal(f.player.getInventory().getAmount(I().DAEYALT_SHARD), 0);
    const banked = f.player.getBank(core.Bank.getTabForItem(f.player, I().DAEYALT_ESSENCE)).getAmount(I().DAEYALT_ESSENCE);
    assert.equal(banked, amount);
    assert.equal(done(f), expected, `${amount}`);
  }
});

test("an Ultimate Ironman gets unnoted essence, only as many as fit", async (t) => {
  t.mock.method(PM, "emitCustomEvent", new Proxy(PM.emitCustomEvent, {
    apply(real, _self, [name, payload]) {
      const result = real.call(PM, name, payload);
      if (name === "ironman:mode") payload.mode = "ultimate";
      return result;
    },
  }));
  const f = character(t, [3692, 9763, 2]);
  disguise(f);
  f.player.getInventory().resetItems();
  f.player.getInventory().adds(I().DAEYALT_SHARD, 10);
  for (let i = 0; i < 20; i++) f.player.getInventory().adds(I().COAL, 1);
  const npc = noranna(t, f);
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 3 });
  f.player.getEnteredAmountAction().execute(10);
  const inv = f.player.getInventory(), unnoted = inv.getAmount(I().DAEYALT_ESSENCE);
  assert.equal(unnoted, 7, `the 7 free slots only: ${unnoted}`);
  assert.equal(inv.getAmount(I().DAEYALT_SHARD), 10 - unnoted);
});

test("Noranna refuses a player with no vyre disguise", async (t) => {
  const f = character(t, [3692, 9763, 2]);
  const npc = noranna(t, f);
  f.player.getInventory().adds(I().DAEYALT_SHARD, 10);
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 3 });
  assert.ok(!f.player.getEnteredAmountAction());
  assert.equal(f.player.getInventory().getAmount(I().DAEYALT_SHARD), 10);
});

test("Talk-to: the first talk is the introduction, then her menu asks how many to convert", async (t) => {
  const f = character(t, [3692, 9763, 2]);
  disguise(f);
  const npc = noranna(t, f);
  f.player.getInventory().adds(I().DAEYALT_SHARD, 10);
  const varbits = [], lines = [];
  t.mock.method(f.player.getPacketSender(), "sendVarbit", (id, value) => { varbits.push([id, value]); return f.player.getPacketSender(); });
  t.mock.method(f.player.getPacketSender(), "sendString", (text) => { lines.push(String(text)); return f.player.getPacketSender(); });
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  assert.match(lines.join(" "), /You new here/);
  for (let i = 0; i < 8 && f.player.getDialogueManager().isActive(); i++) {
    const group = f.player.getPacketSender().getChatboxGroupId();
    await send(f, { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 }, 1);
  }
  assert.ok(!lines.some((line) => line.includes("[")), `no blank is left: ${lines.join(" | ")}`);
  assert.ok(varbits.some(([id, value]) => id === 10448 && value === 1), "her Convert-shards option");
  f.player.getPacketSender().sendInterfaceRemoval();
  lines.length = 0;
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  assert.match(lines.join(" "), /Need something/);
  for (let i = 0; i < 12 && !f.player.getEnteredAmountAction(); i++) {
    const group = f.player.getPacketSender().getChatboxGroupId();
    const menu = core.MultiChatboxPrompt.getPending(f.player)?.options;
    await send(f, menu
      ? { type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: 1 }
      : { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 }, 1);
  }
  assert.ok(f.player.getEnteredAmountAction(), lines.join(" | "));
});
