// Run after `yarn build`: node --test tests/barbarian-training-miniquest.test.cjs
// Barbarian Training in the quest list (cache quest table row 3451): its stage, count and journal come from the sections
// Otto teaches. Journals: rsprox 237/01149, 227/910394 and 224/01533.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const STATE = "barbarian-training";
const SECTIONS = { harpoon: 3757, fishingRod: 3758, firemaking: 3759, herblore: 3761, spear: 3762, hasta: 3763, pyreShips: 3764 };
const MINIQUEST = 9613;
const MINIQUESTS_DONE = 14162;
const AUTO_SMASH = 9614;
const LIST = (399 << 16) | 7;
const LINE = (119 << 16) | 11;
let core, Quests, quest, Training, Farming, Patches, completed;
let next = 8700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  Quests = require("../plugins/quests/QuestRuntime");
  Training = require("../plugins/npcs/BarbarianTraining.plugin")._test;
  Farming = require("../plugins/skills/farming/Services.Farming");
  Patches = require("../plugins/skills/farming/Patches.Farming");
  quest = Quests.questNamed("Barbarian Training");
  completed = [];
  PM.createApi("BarbarianTrainingMiniquestTest").onCustomEvent("quest:completed", (event) => {
    if (event.key === "barbarian_training") completed.push(event);
  });
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A saved character: the training's own record and Farming's, as they were saved before the miniquest had an entry. */
function character(t, sections = null, farming = null) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`training-${next}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(2500, 3488, 0));
  player.channel = channel;
  player.sent = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => (player.sent.push(String(text)), send(text, ...rest));
  if (sections) player.setAttribute(STATE, { ...sections });
  if (farming) Patches.farmFor(player).barbarian = { planting: 0, smashing: 0, autoSmash: false, ...farming };
  const packets = player.getPacketSender();
  player.strings = [];
  const string = packets.sendString.bind(packets);
  packets.sendString = (text, id, ...rest) => (player.strings.push([id, text]), string(text, id, ...rest));
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false, profile: player.getProfile?.() });
  PM.emitCustomEvent("player:bootstrap-complete", { player });
  player.sent.length = 0;
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player); });
  return player;
}

const varbit = (player, id) => player.getPacketSender().getVarbit(id);
/** "Read journal" on the list's row 187. */
function read(player) {
  player.strings.length = 0;
  Quests.openQuestJournal(player, 187);
  return player.strings.filter(([id]) => id >= LINE && id < LINE + 200).map(([, text]) => text);
}
const all = (value) => Object.fromEntries(Object.keys(SECTIONS).map((key) => [key, value]));

test("the list has it as the cache does: a miniquest of no points, complete at 10", () => {
  const { questMetadata } = require("../plugins/quests/QuestList.QuestRuntime");
  const row = questMetadata(quest, core.CacheDefinitions);
  assert.deepEqual([row.rowId, row.id[0], row.type[0], row.endstate[0], row.questpoints_override[0]], [3451, 187, 1, 10, 0]);
  assert.deepEqual([quest.varbitId, quest.completionValue, quest.questPoints], [MINIQUEST, 10, 0]);
});

test("an older character's real progress is its stage, with nothing saved for the entry itself", (t) => {
  const untouched = character(t);
  assert.deepEqual([quest.getStage(untouched), quest.isStarted(untouched), varbit(untouched, MINIQUESTS_DONE)], [0, false, 0]);
  const introduced = character(t, { introduced: true });
  assert.deepEqual([quest.getStage(introduced), quest.isStarted(introduced)], [1, true]);
  const partly = character(t, { fishingRod: 3, harpoon: 3, herblore: 1 }, { planting: 3 });
  assert.deepEqual([quest.getStage(partly), quest.isComplete(partly), varbit(partly, MINIQUEST), varbit(partly, MINIQUESTS_DONE)], [4, false, 4, 0]);
  const finished = character(t, all(3), { planting: 3, smashing: 3, autoSmash: true });
  assert.deepEqual([quest.getStage(finished), quest.isComplete(finished), varbit(finished, MINIQUEST), varbit(finished, MINIQUESTS_DONE)], [10, true, 10, 1]);
  assert.equal(finished.getAttribute("quest.barbarian_training.stage") ?? null, null);
  assert.equal(completed.length, 0, "a login completes nothing anew");
});

test("the last section told completes it on the spot: the count moves, with no line, points or scroll", (t) => {
  const player = character(t, all(3), { planting: 3, smashing: 2, autoSmash: true });
  assert.deepEqual([varbit(player, MINIQUEST), varbit(player, MINIQUESTS_DONE)], [9, 0]);
  const points = Number(player.getAttribute(Quests.QUEST_POINTS_ATTRIBUTE)) || 0;
  Farming.setBarbarianStage(player, "smashing", 3);
  assert.deepEqual([varbit(player, MINIQUEST), varbit(player, MINIQUESTS_DONE)], [10, 1]);
  assert.equal(completed.length, 1);
  assert.equal(completed[0].quest.name, "Barbarian Training");
  assert.deepEqual(player.sent, []);
  assert.notEqual(player.getInterfaceId(), 153);
  assert.equal(Number(player.getAttribute(Quests.QUEST_POINTS_ATTRIBUTE)) || 0, points);
  Farming.setBarbarianStage(player, "smashing", 3);
  assert.equal(completed.length, 1, "once");

  // The pyre ship last (243/970004), one of the training's own sections.
  const pyre = character(t, { ...all(3), pyreShips: 2 }, { planting: 3, smashing: 3 });
  Training.setStage(pyre, "pyreShips", 3);
  assert.deepEqual([varbit(pyre, MINIQUEST), varbit(pyre, MINIQUESTS_DONE), completed.length], [10, 1, 2]);
});

test("the journal reads as recorded at each step", (t) => {
  const player = character(t);
  assert.deepEqual(read(player), [], "not started: the overview, not a journal");
  assert.ok(player.strings.some(([id, text]) => id === ((782 << 16) | 5) && text === "<col=7f0000>Barbarian Training</col>"));

  // 237/01149, line for line.
  Object.assign(player.getAttribute(STATE), { fishingRod: 2, harpoon: 1, firemaking: 1 });
  Farming.setBarbarianStage(player, "planting", 1);
  assert.deepEqual(read(player), [
    "<col=000080>I've managed to catch a <col=800000>fish with the new rod<col=000080>! I should let <col=800000>Otto<col=000080>",
    "<col=000080>know about this.",
    "<col=800000>Otto<col=000080> has tasked me with learning how to <col=800000>fish with my hands<col=000080>.",
    "<col=800000>Otto<col=000080> has tasked me with learning how to <col=800000>light a fire with a bow<col=000080>.",
    "<col=800000>Otto<col=000080> has tasked me with learning how to <col=800000>plant a seed with my",
    "<col=800000>fists<col=000080>.",
  ]);
  Object.assign(player.getAttribute(STATE), { fishingRod: 3, harpoon: 3, firemaking: 3, herblore: 1, pyreShips: 1 });
  Farming.setBarbarianStage(player, "planting", 3);
  assert.deepEqual(read(player), [
    "<str>I managed to fish with my hands!",
    "<str>I managed to catch a fish with the new rod!",
    "<str>I managed to light a fire with a bow!",
    "<str>I managed to plant a seed with my fists!",
    "<col=800000>Otto<col=000080> has tasked me with learning how to make a <col=800000>new type of",
    "<col=800000>potion<col=000080>.",
    "<col=800000>Otto<col=000080> has tasked me with learning how to <col=800000>create pyre ships<col=000080>.",
  ]);

  // 227/910394: nothing asked for at the moment.
  const between = character(t, { harpoon: 3, fishingRod: 3, herblore: 3 }, { planting: 3 });
  assert.deepEqual(read(between), [
    "<str>I managed to fish with my hands!",
    "<str>I managed to catch a fish with the new rod!",
    "<str>I managed to create a new potion!",
    "<str>I managed to plant a seed with my fists!",
    "",
    "<col=800000>Otto <col=000080>still has more training for me. I should go and talk to him",
    "<col=000080>north west of <col=800000>Baxtorian Falls<col=000080>.",
  ]);

  const finished = character(t, all(3), { planting: 3, smashing: 3 });
  const lines = read(finished);
  assert.equal(lines.filter((line) => line.startsWith("<str>")).length, 9);
  assert.deepEqual(lines.slice(-2), ["", "<col=ff0000>MINIQUEST COMPLETE!"]);
});

test("completed or reset by hand, every section follows, and the parts it unlocks with them", (t) => {
  const { adminQuestRequest } = require("../plugins/quests/QuestCommand.plugin")._test;
  const player = character(t, { fishingRod: 3, harpoon: 1 }, { planting: 2 });
  const parts = () => {
    const request = { player, sections: ["fishing", "firemaking", "smithing"], complete: null };
    PM.emitCustomEvent("barbarian-training:sections-complete", request);
    return request.complete;
  };
  const stages = () => [...Object.values(SECTIONS), 9609, 9610].map((id) => varbit(player, id));
  assert.equal(parts(), false);
  const before = completed.length;
  assert.equal(quest.complete(player, { scroll: false, announce: false }), true);
  assert.deepEqual(stages(), Array(9).fill(3));
  assert.deepEqual([varbit(player, MINIQUEST), varbit(player, MINIQUESTS_DONE), varbit(player, AUTO_SMASH), parts()], [10, 1, 1, true]);
  assert.equal(completed.length, before + 1, "one completion, however many sections");
  assert.equal(quest.complete(player, { scroll: false, announce: false }), false);
  adminQuestRequest({ player, key: "barbarian_training", action: "reset" });
  assert.deepEqual(stages(), Array(9).fill(0));
  assert.deepEqual([varbit(player, MINIQUEST), varbit(player, MINIQUESTS_DONE), varbit(player, AUTO_SMASH), parts()], [0, 0, 0, false]);
  for (let stage = 0; stage <= 10; stage++) {
    quest.setStage(player, stage);
    assert.deepEqual([quest.getStage(player), varbit(player, MINIQUEST)], [stage, stage]);
  }
});

test("the Quest point cape's requirement is as it was: a miniquest neither opens it nor counts for it", (t) => {
  const player = character(t, all(3), { planting: 3, smashing: 3 });
  const request = { player, canUse: null };
  PM.emitCustomEvent("quest-cape:can-use", request);
  const row = require("../plugins/quests/QuestList.QuestRuntime").questMetadata(quest, core.CacheDefinitions);
  assert.equal(row.type[0], 1, "not a main quest, which is what the cape asks for");
  assert.notEqual(request.canUse, true);
});