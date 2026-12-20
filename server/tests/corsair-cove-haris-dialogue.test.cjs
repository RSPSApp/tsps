// Run after `yarn build`: node --test tests/corsair-cove-haris-dialogue.test.cjs
// Haris's "Can I go in?" through the real transcript engine and dialogue packets: varbit 6076 arrives with
// "Amazing! ..." (rsprox 234/00795 tick 82), not before, so closing the chat earlier grants nothing.
const assert = require("node:assert/strict");
const { test, before, afterEach } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { Location } = require("../dist/game/model/Location");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const Area = require("../plugins/areas/CorsairCoveResourceArea.plugin");

let core, QuestRuntime;
let index = 3400;
const cleanups = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  ObjectDefinition.init();
  core = PM.getCoreApi();
  require("../plugins/npcs/NpcDialogues.plugin").register(PM.createApi("HarisDialogue"));
  require("../plugins/quests/Quests.plugin").register(PM.createApi("HarisQuests"));
  QuestRuntime = require("../plugins/quests/QuestRuntime");
  Area.register(PM.createApi("HarisArea"));
});

afterEach(() => {
  while (cleanups.length) cleanups.pop()();
});

function actor() {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel), new Location(2480, 2874, 0));
  p.setIndex(index++); p.setRegistered(true); p.setUsername("haris" + index);
  const connection = new ClientConnection(channel); connection.player = p;
  const npc = core.NPC.create(CacheDefinitions.getNpcId("corscurs_resource_guard"), new Location(2480, 2875, 0));
  const log = [];
  const sender = p.getPacketSender();
  const wrap = (name, record) => {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { record(...args); return original(...args); };
  };
  const varbit = CacheDefinitions.getVarbitId("corsair_cove_resource_entry");
  wrap("sendVarbit", (id, value) => { if (id === varbit) log.push(`varbit ${value}`); });
  wrap("sendString", (text) => { if (typeof text === "string" && text.length > 20) log.push(text.replace(/<br>/g, " ")); });
  cleanups.push(() => { p.closeInterruptibleInterfaces(); p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  const send = async (packet) => { await connection.dispatch([packet]); connection.processTurnPackets(); };
  const next = () => send({ type: "dialogue_continue", widgetId: (p.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
  async function choose(text) {
    for (let n = 0; !MultiChatboxPrompt.getPending(p) && n < 60; n++) await next();
    const prompt = MultiChatboxPrompt.getPending(p);
    assert.ok(prompt?.options.includes(text), `${text}: ${JSON.stringify(prompt?.options)}`);
    await send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: prompt.options.indexOf(text) + 1 });
  }
  const talk = () => PM.emitNpcInteraction({ player: p, npc, npcId: npc.getId(), action: "Talk-to", clickType: 1, handled: false });
  const ds1 = () => QuestRuntime.questNamed("Dragon Slayer I").complete(p, { experience: false, scroll: false });
  return { p, log, next, choose, talk, ds1 };
}

const permitted = (p) => p.getAttribute(Area._test.PERMISSION_ATTRIBUTE) === true;
const at = (log, pattern) => log.findIndex((entry) => pattern.test(entry));

test("with Dragon Slayer I: the Elvarg story, then varbit 6076 as Amazing! ... shows", async () => {
  const a = actor();
  a.ds1();
  a.talk();
  await a.choose("Can I go in?");
  for (let n = 0; n < 12 && a.p.getDialogueManager().getCurrent(); n++) await a.next();
  assert.ok(permitted(a.p));
  const elvarg = at(a.log, /cut her head off/);
  const granted = at(a.log, /^varbit 1$/);
  const amazing = at(a.log, /^Amazing! A story well worth telling!/);
  assert.ok(elvarg >= 0 && granted > elvarg && amazing > granted, a.log.join("\n"));
});

test("closing the chat before Amazing! ... grants nothing", async () => {
  const a = actor();
  a.ds1();
  a.talk();
  await a.choose("Can I go in?");
  for (let n = 0; n < 3 && !a.log.some((line) => /cut her head off/.test(line)); n++) await a.next();
  assert.ok(a.log.some((line) => /cut her head off/.test(line)), a.log.join("\n"));
  a.p.closeInterruptibleInterfaces();
  a.p.getDialogueManager().reset?.();
  assert.equal(permitted(a.p), false);
  assert.equal(at(a.log, /^varbit 1$/), -1, a.log.join("\n"));
});

test("without Dragon Slayer I: the goblin story and no permission", async () => {
  const a = actor();
  a.talk();
  await a.choose("Can I go in?");
  for (let n = 0; n < 12 && a.p.getDialogueManager().getCurrent(); n++) await a.next();
  assert.ok(a.log.some((line) => /goblin mail/.test(line)), a.log.join("\n"));
  assert.equal(permitted(a.p), false);
});
