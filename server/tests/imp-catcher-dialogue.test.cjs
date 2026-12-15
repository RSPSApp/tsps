// Run after `yarn build`: node --test tests/imp-catcher-dialogue.test.cjs
// Wizard Grayzag's ordinary transcript (npc 5006, "Wizard Grayzag") opens on his own
// Imp Catcher quest-state guards. The 25th Anniversary dialogue handler also answers that
// page's "not done either event" guard, and its branch is empty, so while the Imp Catcher
// guards went unanswered the first *true* answer was the empty branch: Talk-to closed at
// once and showed nothing. Real engine: every plugin loaded, a real Player, the real NPC
// spawn and native npc_option / dialogue_continue packets.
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
const Progress = require("../plugins/world/seasonal/Progress.BirthdayAnniversary");

const AT = [3110, 3162, 2]; // the tile beside his Wizards' Tower spawn (3110,3161,2)
const REFUSAL = "Not now, I'm trying to concentrate on a very difficult spell!";
let core, grayzag, next = 9600;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(AT[0], AT[1]);
  PM.emitServerStartup({});
  // The map spawn, else the same cache id at its spawn tile: the dialogue path is identical.
  grayzag = [...core.World.getNpcs()].find((npc) => npc && npc.getId() === 5006)
    ?? PM.spawnNpc({ id: 5006, x: 3110, y: 3161, z: 2, wanderRadius: 0 });
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("grayzagtalk" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(AT[0], AT[1], AT[2])); p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  t.after(() => { core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); p.getDialogueManager().reset(); p.setRegistered(false); });
  return { p, c };
}

const impCatcher = () => getRegisteredQuests().find((quest) => quest.key === "imp_catcher");

/** The native Talk-to option packet, then the walk and its turns. */
async function talk(f) {
  const definition = grayzag.getCurrentDefinition(f.p);
  const clickType = definition.getActions().indexOf("Talk-to") + 1;
  assert.ok(clickType > 0, "Wizard Grayzag offers Talk-to");
  await send(f, { type: "npc_option", index: grayzag.getIndex(), clickType });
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
  const widgetId = (group << 16) | ([231, 217].includes(group) ? 5 : 0);
  await send(f, { type: "dialogue_continue", widgetId, childIndex: -1 });
}
const current = (f) => f.p.getDialogueManager().getCurrent();
const line = (f) => current(f)?.getText?.();

test("a fresh player hears Grayzag's refusal instead of an empty conversation", async (t) => {
  const f = actor(t);
  await talk(f);
  assert.equal(line(f), REFUSAL);
  // The transcript's "neither event" branch is empty by design: continuing ends the chat.
  await resume(f);
  assert.equal(current(f), undefined);
  assert.equal(f.p.getDialogueManager().isActive(), false);
});

test("a player who finished Imp Catcher hears his three bead lines, then the talk ends", async (t) => {
  const f = actor(t);
  impCatcher().setStage(f.p, 2);
  await talk(f);
  assert.equal(line(f), "So you think finding those beads makes you clever, do you?");
  await resume(f);
  assert.equal(line(f), "Well yes, actually.");
  await resume(f);
  assert.equal(line(f), "Well you'd better just watch your back, because when you least expect it I'll be there. You shouldn't go sticking your nose into other people's affairs, meddler.");
  await resume(f);
  assert.equal(current(f), undefined);
});

test("while Imp Catcher is in progress the taunt ends when no anniversary event is done", async (t) => {
  const f = actor(t);
  impCatcher().setStage(f.p, 1);
  await talk(f);
  assert.match(line(f), /^You're a fool, .*do you really think you'll find four imps out of thousands\? Good luck\. Ha!$/i);
  await resume(f);
  assert.equal(current(f), undefined);
  assert.equal(impCatcher().getStage(f.p), 1, "listening does not advance the quest");
});

test("while Imp Catcher is in progress the taunt continues into the 25th Anniversary lines", async (t) => {
  const f = actor(t);
  impCatcher().setStage(f.p, 1);
  Progress.markComplete(PM, f.p);
  await talk(f);
  assert.match(line(f), /^You're a fool, .*do you really think you'll find four imps out of thousands\? Good luck\. Ha!$/i);
  await resume(f);
  assert.equal(line(f), "You seemed like a completely different person when you were complimenting Gary on his ritual that opened the Realm of Memories.");
  await resume(f);
  assert.equal(line(f), "My son's a smart kid who's becoming a great wizard, while you're a do-gooder who fetches & carries stuff for smarter people. I know which of you two earned my respect.");
  await resume(f);
  assert.equal(current(f), undefined);
  assert.equal(impCatcher().getStage(f.p), 1, "listening does not advance the quest");
});

test("after the 25th Anniversary event his quest line carries on into the event line", async (t) => {
  const f = actor(t);
  Progress.markComplete(PM, f.p);
  assert.equal(Progress.complete(f.p), true);
  await talk(f);
  assert.equal(line(f), REFUSAL);
  await resume(f);
  assert.equal(line(f), "You seemed like a completely different person when you were complimenting Gary on his ritual that opened the Realm of Memories.");
  await resume(f);
  assert.equal(line(f), "My son's a smart kid who's becoming a great wizard, while you're a do-gooder who fetches & carries stuff for smarter people. I know which of you two earned my respect.");
  await resume(f);
  assert.equal(current(f), undefined);
});

test("a completed player who also finished the 25th Anniversary event hears both quest and event lines", async (t) => {
  const f = actor(t);
  impCatcher().setStage(f.p, 2);
  Progress.markComplete(PM, f.p);
  await talk(f);
  assert.equal(line(f), "So you think finding those beads makes you clever, do you?");
  await resume(f);
  assert.equal(line(f), "Well yes, actually.");
  await resume(f);
  assert.equal(line(f), "Well you'd better just watch your back, because when you least expect it I'll be there. You shouldn't go sticking your nose into other people's affairs, meddler.");
  await resume(f);
  assert.equal(line(f), "You seemed like a completely different person when you were complimenting Gary on his ritual that opened the Realm of Memories.");
  await resume(f);
  assert.equal(line(f), "My son's a smart kid who's becoming a great wizard, while you're a do-gooder who fetches & carries stuff for smarter people. I know which of you two earned my respect.");
  await resume(f);
  assert.equal(current(f), undefined);
});

test("closing the chat and clicking again reopens the same conversation", async (t) => {
  const f = actor(t);
  await talk(f);
  assert.equal(line(f), REFUSAL);
  f.p.getDialogueManager().reset();
  f.p.getPacketSender().sendInterfaceRemoval();
  assert.equal(f.p.getDialogueManager().isActive(), false);
  await talk(f);
  assert.equal(line(f), REFUSAL, "a second Talk-to is answered");
  await resume(f);
  assert.equal(current(f), undefined);
});

test("the guards stay scoped to his id and are unanswered elsewhere", (t) => {
  const f = actor(t);
  const ask = (text, npcId = core.NpcIdentifiers.WIZARD_GRAYZAG) => PM.emitNpcDialogueCondition({
    player: f.p, npc: null, npcId, definition: core.NpcDefinition.forId(npcId), pages: [], text,
  });
  assert.equal(ask("If the player has not started Imp Catcher:"), true);
  assert.equal(ask("If the player has completed Imp Catcher:"), false);
  assert.equal(ask("If the player has started Imp Catcher:"), false);
  impCatcher().setStage(f.p, 1);
  assert.equal(ask("If the player has not started Imp Catcher:"), false);
  assert.equal(ask("If the player has started Imp Catcher:"), true);
  assert.equal(ask("If the player has completed Imp Catcher:"), false);
  impCatcher().setStage(f.p, 2);
  assert.equal(ask("If the player has completed Imp Catcher:"), true);
  assert.equal(ask("If the player has started Imp Catcher:"), false, "completed is not started");
  assert.equal(ask("If the player has not started Imp Catcher:"), false);
  // Only Grayzag's id answers them: the same wording is not this quest's to answer
  // for another NPC, and the 25th Anniversary conversation keeps its own answers.
  assert.equal(ask("If the player has completed Imp Catcher:", core.NpcIdentifiers.DONIE), null);
  assert.equal(ask("If Imp Catcher has been completed:"), null, "a different wording is not ours");
});
