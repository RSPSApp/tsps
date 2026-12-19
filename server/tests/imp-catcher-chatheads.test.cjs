// Run after `yarn build`: node --test tests/imp-catcher-chatheads.test.cjs
// Imp Catcher's lines had no chathead-animations.json rows, so every head kept the default
// 589. Recordings 232/03202 and 240/911350 (normal worlds) send, for example, chatquiz3 (556)
// on Mizgog's Purchase Amulet refusal (03202 t5002, 911350 t3890) and chathap1 (567) on
// "Give me a quest what?" (911350 t3754). Real engine: every plugin loaded, a real Player,
// the real NPC spawn and native npc_option / dialogue_continue packets.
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
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");

const AT = [3104, 3163, 2]; // beside his Wizards' Tower table spawn (3103,3163,2)
const NPC_HEAD = (231 << 16) | 2;
const PLAYER_HEAD = (217 << 16) | 2;
let core, mizgog, next = 9700;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(AT[0], AT[1]);
  PM.emitServerStartup({});
  mizgog = [...core.World.getNpcs()].find((npc) => npc && npc.getId() === 5005)
    ?? PM.spawnNpc({ id: 5005, x: 3103, y: 3163, z: 2, wanderRadius: 0 });
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("mizgoghead" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(AT[0], AT[1], AT[2])); p.needsPlacement = false;
  const heads = {};
  const sender = p.getPacketSender();
  const sendInterfaceAnimation = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation, ...rest) => { heads[uid] = animation; return sendInterfaceAnimation(uid, animation, ...rest); };
  const c = new ClientConnection(channel); c.player = p;
  t.after(() => { core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); p.getDialogueManager().reset(); p.setRegistered(false); });
  return { p, c, heads };
}

const impCatcher = () => getRegisteredQuests().find((quest) => quest.key === "imp_catcher");

async function click(f, action) {
  const definition = mizgog.getCurrentDefinition(f.p);
  const clickType = definition.getActions().indexOf(action) + 1;
  assert.ok(clickType > 0, `Wizard Mizgog offers ${action}`);
  await send(f, { type: "npc_option", index: mizgog.getIndex(), clickType });
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  for (let i = 0; i < 4; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    core.TaskManager.process();
    f.c.processTurnPackets();
  }
}

async function resume(f) {
  const group = f.p.getPacketSender().getChatboxGroupId();
  await send(f, { type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 });
}
const answer = (f, option) => send(f, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: option });
const line = (f) => f.p.getDialogueManager().getCurrent()?.getText?.();

test("Purchase Amulet without beads: Mizgog's refusal plays chatquiz3 (556)", async (t) => {
  const f = actor(t);
  impCatcher().setStage(f.p, 2);
  await click(f, "Purchase Amulet");
  assert.match(line(f), /^You don't seem to have one of each coloured bead on you/);
  assert.equal(f.heads[NPC_HEAD], 556);
});

test("the opening quest banter plays its captured player and wizard heads", async (t) => {
  const f = actor(t);
  await click(f, "Talk-to");
  assert.equal(line(f), "Give me a quest!");
  assert.equal(f.heads[PLAYER_HEAD], 588);
  await resume(f);
  assert.equal(line(f), "Give me a quest what?");
  assert.equal(f.heads[NPC_HEAD], 567);
  await resume(f); // the three-way menu
  await answer(f, 2); // "Give me a quest or else!"
  assert.equal(line(f), "Give me a quest or else!");
  assert.equal(f.heads[PLAYER_HEAD], 614);
  await resume(f);
  assert.equal(line(f), "Or else what? You'll attack me?");
  assert.equal(f.heads[NPC_HEAD], 567);
  await resume(f);
  assert.equal(line(f), "Hahaha!");
  assert.equal(f.heads[NPC_HEAD], 605);
});

test("after the quest, the spare-amulet question plays chatquiz2 and his reply chatneu2", async (t) => {
  const f = actor(t);
  impCatcher().setStage(f.p, 2);
  await click(f, "Talk-to");
  await answer(f, 3); // "Have you got another one of those fancy schmancy amulets?"
  assert.equal(line(f), "Have you got another one of those fancy schmancy amulets?");
  assert.equal(f.heads[PLAYER_HEAD], 555);
  await resume(f);
  assert.equal(line(f), "I have a few spare. I'd like one of each coloured bead again in return, though! Black, white, yellow and red.");
  assert.equal(f.heads[NPC_HEAD], 589);
});
