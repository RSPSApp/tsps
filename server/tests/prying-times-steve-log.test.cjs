// Run after `yarn build`: node --test tests/prying-times-steve-log.test.cjs
// Prying Times: Steve writes the delivery task into the captain's log with the log box, not after his
// last line. rsprox 235/03455 (normal world 367, flags 1) tick 512: the port_task_slot_0_id varbit (600),
// "You have accepted the Pandemonium pirate looty delivery port task." and the objectbox with the
// captain's log arrive together; "Now, get to it, sailor!" follows on the next continue.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, afterEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Location } = require("../dist/game/model/Location");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const portTasks = require("../plugins/skills/sailing/porttasks/Common.PortTasks");

const STEVE = 14967; // steve_beanie, the cache base the plugin spawns
const STEVE_TILE = [3050, 2966, 0];
const TASK_SLOT_VARBIT = 19574; // port_task_slot_0_id
const DELIVERY_TASK = 600;
const ACCEPTED = "You have accepted the <col=0090bc>Pandemonium pirate looty delivery</col> port task.";
const LAST_LINE = "Now, get to it, sailor! Heave to and ballast your grog!";

let core;
let index = 4100;
const cleanups = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  const api = PM.createApi("PryingTimesSteveLogTest");
  portTasks.init(api);
  // Prerequisite quests and the port-task board are other plugins; answer them as they would.
  api.onCustomEvent("quest:is-complete", (event) => {
    if (event.key === "pandemonium" || event.key === "the_knights_sword") event.complete = true;
  });
  api.onCustomEvent("sailing:has-port-task-slot", (event) => {
    event.available = portTasks.slots(event.player).some((slot, i) => !slot && i < portTasks.slotLimit(event.player));
  });
  require("../plugins/quests/quests/PryingTimes.Quest")(PM.createApi("PryingTimesSteveLogQuest"));
  require("../plugins/npcs/NpcDialogues.plugin").register(PM.createApi("PryingTimesSteveLogDialogue"));
});

afterEach(() => {
  while (cleanups.length) cleanups.pop()();
});

function actor() {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel), new Location(...STEVE_TILE));
  p.setIndex(index++); p.setRegistered(true); p.setUsername("pryinglog" + index);
  p.setAttribute("bot-skip-persistence", true);
  const skills = p.getSkillManager(), Skill = core.Skill;
  for (const [skill, level] of [[Skill.SMITHING, 30], [Skill.SAILING, 12], [Skill.ATTACK, 20], [Skill.STRENGTH, 20],
    [Skill.DEFENCE, 20], [Skill.HITPOINTS, 20]]) {
    skills.setMaxLevel(skill, level); skills.setCurrentLevel(skill, level);
  }
  p.getInventory().adds(ItemIdentifiers.CAPTAINS_LOG, 1);
  const connection = new ClientConnection(channel); connection.player = p;
  const npc = core.NPC.create(STEVE, new Location(STEVE_TILE[0] + 1, STEVE_TILE[1], 0));
  // One ordered log of what the player is sent: task-slot varbit, game messages, chatbox text.
  const log = [];
  const sender = p.getPacketSender();
  const sendVarbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value, ...rest) => {
    if (id === TASK_SLOT_VARBIT) log.push(["varbit", value]);
    return sendVarbit(id, value, ...rest);
  };
  const sendString = sender.sendString.bind(sender);
  sender.sendString = (text, ...rest) => { log.push(["text", String(text).replace(/<br>/g, " ")]); return sendString(text, ...rest); };
  const sendMessage = p.sendMessage.bind(p);
  p.sendMessage = (text, ...rest) => { log.push(["message", String(text)]); return sendMessage(text, ...rest); };
  cleanups.push(() => { p.closeInterruptibleInterfaces(); p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  const send = async (packet) => { await connection.dispatch([packet]); connection.processTurnPackets(); };
  const next = () => send({ type: "dialogue_continue", widgetId: (p.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
  async function choose(text) {
    for (let n = 0; !MultiChatboxPrompt.getPending(p) && n < 60; n++) {
      assert.ok(p.getDialogueManager().getCurrent(), `dialogue ended before ${text}: ${JSON.stringify(log.slice(-6))}`);
      await next();
    }
    const prompt = MultiChatboxPrompt.getPending(p);
    assert.ok(prompt?.options.includes(text), `${text}: ${JSON.stringify(prompt?.options)}`);
    await send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: prompt.options.indexOf(text) + 1 });
  }
  /** Continues until a chatbox text containing `text` is sent; returns the log index of that text. */
  async function until(text) {
    for (let n = 0; n < 60; n++) {
      const at = log.findIndex(([kind, value]) => kind === "text" && value.includes(text));
      if (at >= 0) return at;
      assert.ok(p.getDialogueManager().getCurrent(), `dialogue ended before "${text}": ${JSON.stringify(log.slice(-8))}`);
      await next();
    }
    assert.fail(`never reached "${text}"`);
  }
  async function finish() {
    for (let n = 0; p.getDialogueManager().getCurrent() && n < 60; n++) await next();
  }
  // As NPCOptionPacketListener dispatches it: the id the player sees (the transform, 14968).
  const talk = () => PM.emitNpcInteraction({ player: p, npc, definition: npc.getCurrentDefinition(p), npcId: npc.getContentId(p),
    action: "Talk-to", clickType: 1, handled: false });
  return { p, log, talk, choose, until, finish };
}

test("Steve writes the task with the log box: varbit and 'You have accepted...' before his last line, sent once", async () => {
  const f = actor();
  f.talk();
  await f.choose("Got any work that needs doing here?");
  await f.choose("Yes.");
  const box = await f.until("You hand your log to Steve and he updates it with");
  const varbit = f.log.findIndex(([kind, value]) => kind === "varbit" && value === DELIVERY_TASK);
  const accepted = f.log.findIndex(([kind, value]) => kind === "message" && value === ACCEPTED);
  assert.ok(varbit >= 0 && varbit < box, `task-slot varbit 600 is sent before the log box: ${JSON.stringify(f.log.slice(-6))}`);
  assert.ok(accepted > varbit && accepted < box, "the accepted message follows the varbit, before the box (tick 512 order)");
  assert.equal(f.log.some(([kind, value]) => kind === "text" && value.includes(LAST_LINE)), false, "Steve's last line comes after");
  assert.ok(portTasks.slots(f.p).some((slot) => slot?.id === DELIVERY_TASK), "task 600 is in a slot");
  await f.until(LAST_LINE);
  await f.finish();
  assert.equal(f.log.filter(([kind, value]) => kind === "message" && value.includes("You have accepted")).length, 1,
    "the transcript's later accepted step does not repeat the message");
  assert.equal(f.log.some(([kind, value]) => kind === "message" && value.includes("more port tasks")), false);
});

test("full task slots still get Steve's refusal, and no task or accepted message", async () => {
  const f = actor();
  // Sailing 12 holds two tasks: both taken.
  f.p.setAttribute(portTasks.SLOTS_ATTRIBUTE, [{ id: 1, taken: 0, delivered: 0 }, { id: 2, taken: 0, delivered: 0 }, null, null, null]);
  f.talk();
  await f.choose("Got any work that needs doing here?");
  await f.choose("Yes.");
  await f.until("It seems your log is already full!");
  await f.finish();
  assert.ok(f.log.some(([kind, value]) => kind === "message" && value.includes("he flicks through the pages")), "Steve's refusal");
  assert.equal(portTasks.slots(f.p).some((slot) => slot?.id === DELIVERY_TASK), false, "no task 600");
  assert.equal(f.log.some(([kind, value]) => kind === "message" && value.includes("You have accepted")), false);
  assert.equal(f.log.some(([kind, value]) => kind === "text" && value.includes("updates it with")), false);
});

test("talking to Steve again before he writes in the log writes it the same way (6GZSFd)", async () => {
  const f = actor();
  // Accepted earlier with a full log: the quest is started but nothing written yet.
  f.p.setAttribute(portTasks.SLOTS_ATTRIBUTE, [{ id: 1, taken: 0, delivered: 0 }, { id: 2, taken: 0, delivered: 0 }, null, null, null]);
  f.talk();
  await f.choose("Got any work that needs doing here?");
  await f.choose("Yes.");
  await f.finish();
  f.p.setAttribute(portTasks.SLOTS_ATTRIBUTE, [{ id: 1, taken: 0, delivered: 0 }, null, null, null, null]);
  f.talk();
  await f.choose("About that job you wanted doing...");
  const box = await f.until("You hand your log to Steve and he updates it with");
  const accepted = f.log.findIndex(([kind, value]) => kind === "message" && value === ACCEPTED);
  assert.ok(accepted >= 0 && accepted < box, "accepted before the log box");
  await f.finish();
  assert.equal(f.log.filter(([kind, value]) => kind === "message" && value.includes("You have accepted")).length, 1);
  assert.ok(portTasks.slots(f.p).some((slot) => slot?.id === DELIVERY_TASK));
});
