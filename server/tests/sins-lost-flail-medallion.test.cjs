// Run after `yarn build`: node --test tests/sins-lost-flail-medallion.test.cjs
//
// Replacing a lost Ivandis flail or Drakan's medallion while Sins of the Father is under way, by Talk-to and
// menu packets. Wiki: Vertida "can sell you Ivandis flails through dialogue for 20,000gp each" until he dies at
// the end of Sins, and Kael gives out medallions for free after A Taste of Hope. Sins' own page lists both
// options with nothing under them, so A Taste of Hope's talk answers them. rsprox 226/1637 (after A Taste of
// Hope) shows the player saying the flail option, the price and the item box.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ActionDialogue } = require("../dist/game/model/dialogues/entries/impl/ActionDialogue");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const STAGE = require("../plugins/quests/quests/Stages.SinsOfTheFather");

const HOME = [3222, 3218];
const CONTINUE_CHILD = { 231: 5, 217: 5, 193: 0, 229: 2 };
const TASTE_COMPLETE = 166;
const PRICE = 20000;
const FLAIL_ASK = "I need another flail.";
const MEDALLION_ASK = "Do you have another Drakan's Medallion?";
const BUY_PROMPT = "Buy an Ivandis Flail for 20,000 coins?";
const NO_ROOM = "You don't have enough inventory space.";
const HAS_ONE = "You already have one.";
const HANDED = "Kael hands you another Drakan's medallion.";
// Hideout spawns and their graveyard namesakes.
const VERTIDA = [8220, 9547];
const KAEL = [8230, 9543];
/** The menus above the flail option, where Vertida's talk has one. */
const VERTIDA_PATH = { [STAGE.LOGS_GIVEN]: ["Here you go."] };
const FLAIL_STAGES = [44, 46, 48, 50, 52, 56, 58, 70, 80, 88, STAGE.LOGS_GIVEN, STAGE.VERTIDA_LOGS, STAGE.CRAFTING, STAGE.FLAIL];
const MEDALLION_STAGES = [44, 46, 48, 50, 52, 56, 58, 70, 80, 88, 90, 100, 112];

let core;
let I;
let next = 9400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const questOf = (key) => {
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === key);
  assert.ok(quest, `control: ${key} is registered`);
  return quest;
};

function actor(t, stage, coins = 0) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("lostqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  const sendMessage = p.sendMessage.bind(p);
  t.mock.method(p, "sendMessage", (text) => { messages.push(String(text)); return sendMessage(text); });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  questOf("taste_of_hope").setStage(p, TASTE_COMPLETE);
  questOf("sins_of_the_father").setStage(p, stage);
  // Carrying a lockpick stands in for eight logs where Vertida's talk depends on them.
  const inv = p.getInventory();
  if (coins > 0) inv.add(new core.Item(I.COINS, coins), true);
  if (stage === STAGE.LOGS_GIVEN) for (let i = 0; i < 8; i++) inv.add(new core.Item(I.BLISTERWOOD_LOGS), true);
  return { p, c, inv, messages };
}

function ticks(f, count) {
  for (let i = 0; i < count; i++) {
    f.p.needsPlacement = false;
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    core.TaskManager.process();
  }
  f.p.needsPlacement = false;
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

/** Plays the open conversation, answering each menu from `answers`; with `stopAt`, leaves that menu open. */
async function playChat(f, answers, stopAt) {
  const queue = [...answers];
  const shown = [];
  for (let i = 0; i < 120; i++) {
    const menu = core.MultiChatboxPrompt.getPending(f.p);
    if (menu) {
      if (stopAt && queue.length === 0) return shown;
      const choice = menu.options.findIndex((option) => option.startsWith(queue[0] ?? "\0"));
      assert.ok(choice >= 0, `"${queue[0]}" is on the menu: ${JSON.stringify(menu.options)}, after ${JSON.stringify(shown)}`);
      queue.shift();
      await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: choice + 1 });
      ticks(f, 1);
      continue;
    }
    const manager = f.p.getDialogueManager();
    if (!manager.isActive()) {
      ticks(f, 2);
      if (!manager.isActive() && !core.MultiChatboxPrompt.getPending(f.p)) break;
      continue;
    }
    const current = manager.getCurrent();
    if (typeof current?.getText === "function") shown.push(String(current.getText()).replace(/<br>/g, " "));
    const group = f.p.getPacketSender().getChatboxGroupId();
    if (!(current instanceof ActionDialogue) && group in CONTINUE_CHILD) {
      await send(f, { type: "dialogue_continue", widgetId: (group << 16) | CONTINUE_CHILD[group], childIndex: -1 });
    }
    ticks(f, 1);
  }
  assert.deepEqual(queue, [], `every expected menu came up, after ${JSON.stringify(shown)}`);
  return shown;
}

async function talk(t, f, npcId, answers, stopAt = false) {
  const npc = core.NPC.create(npcId, new core.Location(HOME[0] + 1, HOME[1], 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  const actions = npc.getCurrentDefinition(f.p).getActions();
  const index = actions.findIndex((action) => action === "Talk-to");
  assert.ok(index >= 0, `control: ${npcId} has Talk-to: ${JSON.stringify(actions)}`);
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType: index + 1 });
  ticks(f, 3);
  return playChat(f, answers, stopAt);
}

const flails = (f) => f.inv.getAmount(I.IVANDIS_FLAIL);
const coins = (f) => f.inv.getAmount(I.COINS);
const medallions = (f) => f.inv.getAmount(I.DRAKANS_MEDALLION);
const vertidaPath = (stage) => [...(VERTIDA_PATH[stage] ?? []), ...(stage === STAGE.VERTIDA_LOGS || stage === STAGE.CRAFTING
  ? ["What do I need to do again?"] : []), FLAIL_ASK];
const fill = (f) => { while (f.inv.getFreeSlots() > 0) f.inv.add(new core.Item(I.RAKE), false); f.inv.refreshItems(); };

for (const stage of FLAIL_STAGES) {
  for (const npc of VERTIDA) {
    test(`stage ${stage}, Vertida ${npc}: a lost flail is sold again for 20,000 coins`, async (t) => {
      const f = actor(t, stage, PRICE + 500);
      const shown = await talk(t, f, npc, [...vertidaPath(stage), "Yes."]);
      assert.deepEqual([coins(f), flails(f)], [500, 1], JSON.stringify(shown));
      assert.ok(shown.some((line) => line === FLAIL_ASK), JSON.stringify(shown));
      assert.ok(shown.some((line) => line.includes("Vertida gives you an Ivandis Flail.")), JSON.stringify(shown));
      assert.equal(questOf("sins_of_the_father").getStage(f.p), stage === STAGE.LOGS_GIVEN ? STAGE.CRAFTING : stage,
        "the quest moves only by its own lines");
    });
  }
}

for (const stage of MEDALLION_STAGES) {
  for (const npc of KAEL) {
    test(`stage ${stage}, Kael ${npc}: a lost medallion is handed out again for free`, async (t) => {
      const f = actor(t, stage, 100);
      const shown = await talk(t, f, npc, [MEDALLION_ASK]);
      assert.deepEqual([coins(f), medallions(f)], [100, 1], JSON.stringify(shown));
      assert.ok(shown.some((line) => line.includes("Of course.")), JSON.stringify(shown));
      assert.ok(f.messages.includes(HANDED), JSON.stringify(f.messages));
      assert.equal(questOf("sins_of_the_father").getStage(f.p), stage);
    });
  }
}

test("too few coins: Vertida says to come back, and nothing changes hands", async (t) => {
  const f = actor(t, 56, PRICE - 1);
  const shown = await talk(t, f, 8220, [FLAIL_ASK, "Yes."]);
  assert.deepEqual([coins(f), flails(f)], [PRICE - 1, 0]);
  assert.ok(shown.some((line) => line.includes("I'll be here when you do.")), JSON.stringify(shown));
  assert.equal(shown.some((line) => line.includes("Here you go.")), false, JSON.stringify(shown));
});

test("a full bag keeps its coins and gets no flail or medallion", async (t) => {
  const f = actor(t, 56, PRICE + 500);
  fill(f);
  const shown = await talk(t, f, 8220, [FLAIL_ASK, "Yes."]);
  assert.ok(shown.some((line) => line.includes("I'm afraid you don't have enough room for it.")), JSON.stringify(shown));
  assert.equal(shown.some((line) => line.includes("Here you go.")), false, JSON.stringify(shown));
  await talk(t, f, 8230, [MEDALLION_ASK]);
  assert.deepEqual([coins(f), flails(f), medallions(f)], [PRICE + 500, 0, 0]);
  assert.equal(f.messages.filter((line) => line === NO_ROOM).length, 1, JSON.stringify(f.messages));
});

test("a carried medallion is not doubled; a carried flail can be bought again, at the price", async (t) => {
  const f = actor(t, 56, PRICE);
  f.inv.add(new core.Item(I.DRAKANS_MEDALLION), true);
  f.inv.add(new core.Item(I.IVANDIS_FLAIL), true);
  await talk(t, f, 8230, [MEDALLION_ASK]);
  assert.equal(medallions(f), 1);
  assert.ok(f.messages.includes(HAS_ONE), JSON.stringify(f.messages));
  await talk(t, f, 8220, [FLAIL_ASK, "Yes."]);
  assert.deepEqual([coins(f), flails(f)], [0, 2]);
});

// Before this fix the choice after an abandoned price question was swallowed, during and after Sins.
for (const [stage, flailOption, medallionOption] of [
  [56, FLAIL_ASK, MEDALLION_ASK],
  [0, "I need another flail", "Do you have another Drakan's medallion?"],
]) {
  test(`Sins stage ${stage}: after closing the price question, Kael still answers and nothing was bought`, async (t) => {
    const f = actor(t, stage, PRICE);
    await talk(t, f, 8220, [flailOption], true);
    assert.equal(core.MultiChatboxPrompt.getPending(f.p)?.options[0], "Yes.", "control: the price question is open");
    await send(f, { type: "interface_close" });
    ticks(f, 2);
    await talk(t, f, 8230, [medallionOption]);
    assert.equal(medallions(f), 1, JSON.stringify(f.messages));
    assert.deepEqual([coins(f), flails(f)], [PRICE, 0]);
  });
}
