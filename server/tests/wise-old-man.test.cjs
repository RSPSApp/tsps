// The Wise Old Man's item tasks: gates, delivery in batches, banknotes, rewards.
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
  core.RegionManager.loadMapFiles(3088, 3254);
  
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
  player.setUsername(`wom${next}`);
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


const DONE = "complete-a-task-for-the-wise-old-man";
const done = (f) => require("../plugins/modes/leaguetasks/Common.LeagueTasks").completedIds(f.player).includes(DONE);
const WOM = 2108;

function man(t, f) {
  const at = f.player.getLocation();
  const npc = core.NPC.create(WOM, new core.Location(at.getX() + 1, at.getY(), at.getZ()));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

/** Talks until the menu shows `text`, picks it, and plays on to the end. */
async function choose(f, npc, text) {
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  for (let i = 0; i < 30; i++) {
    const options = core.MultiChatboxPrompt.getPending(f.player)?.options;
    if (options) {
      const at = options.indexOf(text);
      const more = options.indexOf("More...");
      if (at < 0 && more < 0) return false;
      await send(f, { type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: (at < 0 ? more : at) + 1 }, 1);
      if (at >= 0) break;
    } else if (f.player.getDialogueManager().getCurrent()) {
      const group = f.player.getPacketSender().getChatboxGroupId();
      await send(f, { type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 }, 1);
    }
  }
  return true;
}

const plugin = () => require("../plugins/npcs/wiseoldman/Tasks.WiseOldMan");
const give = (player, tier) => { const reward = plugin().rollReward(player, tier); reward.grant(); return reward.lines; };

test("asking for a job gives a task and the L4 task needs a delivery", async (t) => {
  const f = character(t, [3088, 3254, 0]);
  const npc = man(t, f);
  const chains = [], manager = f.player.getDialogueManager(), start = manager.startDialogues.bind(manager);
  t.mock.method(manager, "startDialogues", (chain, owner) => { chains.push([...chain.getDialogues().values()]); return start(chain, owner); });
  assert.ok(await choose(f, npc, "Is there anything I can do for you?"));
  const job = chains.find((entries) => entries.length >= 3 && entries[0] instanceof core.PlayerDialogue);
  assert.ok(job, "the player's line opens the job");
  chains.length = 0;
  assert.ok(await choose(f, npc, "What did you ask me to do?"));
  const repeat = chains.find((entries) => entries[0] instanceof core.PlayerDialogue);
  assert.ok(repeat && !String(repeat[1].text).startsWith("Greetings"), "the request answers, no second greeting");
  const state = plugin().parse(f.player);
  assert.ok(state && state.count >= 3 && state.count <= 15, String(f.player.getAttribute("wise-old-man:task")));
  assert.equal(done(f), false, "asking is no completion");
  // Pinned to a notable item, so the banknote step runs every time.
  const task = plugin().data.tasks.find((each) => each.key === "Bronze bar"), count = state.count;
  f.player.setAttribute("wise-old-man:task", `${task.key}|${count}|0`);
  // Banknotes are refused, the real items in two batches finish it.
  const noted = core.ItemDefinition.forId(task.items[0]).getNoteId();
  {
    f.player.getInventory().adds(noted, count);
    await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
    assert.equal(f.player.getInventory().getAmount(noted), count);
    assert.equal(done(f), false);
    f.player.getInventory().delete(noted, count);
  }
  f.player.getInventory().adds(task.items[0], 1);
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  assert.equal(plugin().parse(f.player).given, 1, "a partial batch counts");
  assert.equal(done(f), false);
  f.player.getInventory().adds(task.items[0], count - 1);
  f.player.getPacketSender().sendInterfaceRemoval();
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: 1 });
  assert.equal(plugin().parse(f.player), null, "the task is finished");
  assert.equal(f.player.getInventory().getAmount(task.items[0]), 0);
  assert.equal(done(f), true);
});

test("every task's items exist and each reward kind pays out", async (t) => {
  const f = character(t, [3088, 3254, 0]);
  for (const task of plugin().data.tasks) for (const id of task.items) assert.ok(core.ItemDefinition.forId(id)?.getName(), `${task.key} ${id}`);
  f.player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 10, false).setMaxLevels(core.Skill.PRAYER, 10, false);
  const seen = new Set();
  const before = () => f.player.getInventory().getFreeSlots();
  for (let i = 0; i < 400; i++) {
    f.player.getInventory().resetItems();
    const lines = give(f.player, i % 2 ? "hard" : "easy");
    seen.add(lines.find(([who]) => who === "npc")[1]);
    assert.ok(before() < 28 || /blessing/.test(lines[0][1]), "a non-prayer reward lands in the inventory");
  }
  assert.equal(seen.size, 6, [...seen].join("|"));
});

test("no task above the player's level, no essence before Rune Mysteries, and a full stack keeps the task", async (t) => {
  const f = character(t, [3088, 3254, 0]);
  // League logins complete Misthalin's quests, Rune Mysteries among them: put it back.
  const mysteries = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((quest) => quest.key === "rune_mysteries");
  mysteries.setStage(f.player, 0);
  const keys = () => plugin().data.tasks.filter((task) => plugin().eligible(f.player, task)).map((task) => task.key);
  assert.ok(keys().includes("Cooked shrimps"));
  assert.ok(keys().includes("Bronze spear"), "goblins drop it, so no Smithing gate");
  for (const key of ["Cooked anchovies", "Iron warhammer", "Rune essence"]) assert.ok(!keys().includes(key), key);
  for (const task of plugin().data.tasks) assert.ok(!/\[[^\]#]*\/[^\]]*\]/.test(`${task.line}${task.hint}`), task.key);
  f.player.getInventory().adds(I().COINS, 2147483600);
  t.mock.method(Math, "random", () => 0.999);
  assert.equal(plugin().rollReward(f.player, "hard").fits(), false);
});
