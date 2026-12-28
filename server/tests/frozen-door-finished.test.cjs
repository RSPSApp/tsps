// Run after `yarn build`: node --test tests/frozen-door-finished.test.cjs
//
// The Frozen Door finished without using the frozen key on it (a League quest pack, `::quest`) opens the door
// all the same. Every plugin loaded, the real map, real Players and the real click entry
// (ObjectActionPacketListener.executeAction); only the network is stubbed.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Location } = require("../dist/game/model/Location");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const runtime = require("../plugins/quests/QuestRuntime");

const KEY = 26356;
const ASHUELOT = 11288;
const STORY_VARBIT = 13182;
const COMPLETE = 10;
const UNLOCKED = "nex:frozen-door-unlocked";
const STUCK = "You try to open the door, but it doesn't seem to budge.";
const BESIDE_DOOR = [2884, 5280, 2];
const PRISON_SIDE = [2856, 5227, 0];

let core;
let quest;
let index = 9600;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  RegionManager.init();
  for (const [x, y] of [BESIDE_DOOR, PRISON_SIDE, [2862, 5219], [2904, 5203]]) RegionManager.loadMapFiles(x, y);
  ObjectDefinition.init();
  PM.emitServerStartup({});
  quest = runtime.questNamed("The Frozen Door");
});
after(() => PM.emitServerShutdown({}));

/** A player beside the Frozen Door on the God Wars side, at `stage` of the miniquest, and what they are told. */
function atDoor(t, stage) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new Location(...BESIDE_DOOR));
  player.setIndex(index++);
  player.setUsername("frozendoor" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  quest.setStage(player, stage);
  const messages = [];
  t.mock.method(player.getPacketSender(), "sendMessage", (message) => { messages.push(message); return player.getPacketSender(); });
  t.after(() => { player.setRegistered(false); TaskManager.cancelTasks(player.getIndex()); });
  return { player, messages };
}

const tile = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const said = (player) => player.getDialogueManager().getCurrent()?.getText?.();

/** One server tick as the player sees it. */
function turn(player) {
  TaskManager.process();
  const movement = player.getMovementQueue();
  movement.beginCycle();
  movement.processEntityPursuit();
  if (movement.hasPendingWork()) movement.process();
  TaskManager.processWalkTo(player.getIndex());
  player.needsPlacement = false;
}

/** Closes what is open, clicks the loc's first option through the real click entry and waits for `done`. */
function click(player, id, x, y, done, cap = 40) {
  player.getPacketSender().sendInterfaceRemoval(); // a completion scroll or a statement box
  player.getDialogueManager().reset();
  new ObjectActionPacketListener().executeAction(player, id, x, y, 1);
  for (let i = 0; i < cap && !done(); i++) turn(player);
}

const clickFrozenDoor = (player) => click(player, 42840, 2884, 5279, () => tile(player)[2] === 0 || said(player) !== undefined);

/** Through the door without a key, past Ashuelot in the entry room and up to the outer prison door's question. */
function reachesThePrison(player) {
  clickFrozenDoor(player);
  assert.deepEqual(tile(player), PRISON_SIDE, "through the Frozen Door");
  assert.equal(player.getAttribute(UNLOCKED) === true, false, "nothing new is saved");
  const outerDoor = (done) => click(player, 42933, 2862, 5219, done);
  outerDoor(() => said(player) !== undefined);
  assert.equal(said(player), "I can't let you go in there.");
  player.getDialogueManager().reset();
  const npc = core.NPC.create(ASHUELOT, new Location(2857, 5227, 0));
  assert.equal(PM.emitNpcInteraction({ player, npc, npcId: ASHUELOT, npcIndex: 2, clickType: 1, location: { x: 2857, y: 5227, z: 0 }, handled: false, definition: core.NpcDefinition.forId(ASHUELOT) }), true);
  let last;
  for (let i = 0; i < 100 && player.getDialogueManager().getCurrent(); i++) {
    last = said(player) ?? last;
    player.getDialogueManager().advance();
  }
  assert.equal(last, "Good luck.");
  for (let i = 0; i < 3; i++) turn(player);
  assert.equal(player.getPacketSender().getVarbit(STORY_VARBIT), 1, "she has gone on to the safe room");
  outerDoor(() => MultiChatboxPrompt.getPending(player) != null);
  assert.ok(MultiChatboxPrompt.getPending(player), "the outer prison door asks, as for anyone she has spoken to");
}

test("a League quest pack that finishes the miniquest opens the Frozen Door with no key (Desert II)", (t) => {
  const { player, messages } = atDoor(t, 0);
  require("../plugins/modes/league/Unlocks.LeagueMode")._test.completeQuests(player, "Desert II");
  assert.equal(quest.getStage(player), COMPLETE);
  reachesThePrison(player);
  assert.equal(messages.includes(STUCK), false);
});

test("::quest that finishes the miniquest opens the Frozen Door with no key; a spare key is kept", (t) => {
  const { player, messages } = atDoor(t, 1);
  require("../plugins/quests/QuestCommand.plugin")._test.questCommand({ player, parts: ["quest", "the", "frozen", "door", "complete"] });
  assert.equal(quest.getStage(player), COMPLETE);
  player.getInventory().adds(KEY, 1);
  reachesThePrison(player);
  assert.equal(player.getInventory().getAmount(KEY), 1);
  assert.equal(messages.some((text) => /disintegrates/.test(text)), false);
});

test("part way through the miniquest the Frozen Door stays shut without a key", (t) => {
  for (const stage of [0, 1, 2, 3]) {
    const { player } = atDoor(t, stage);
    clickFrozenDoor(player);
    assert.equal(said(player), STUCK, `stage ${stage}`);
    assert.deepEqual(tile(player), BESIDE_DOOR, `stage ${stage}`);
  }
});

test("part way through, the key opens the Frozen Door for good and is used up once", (t) => {
  const { player, messages } = atDoor(t, 2);
  player.getInventory().adds(KEY, 2);
  clickFrozenDoor(player);
  assert.deepEqual(tile(player), PRISON_SIDE);
  assert.equal(player.getAttribute(UNLOCKED), true);
  player.moveTo(new Location(...BESIDE_DOOR));
  turn(player);
  clickFrozenDoor(player);
  assert.deepEqual(tile(player), PRISON_SIDE, "unsealed for good");
  assert.equal(player.getInventory().getAmount(KEY), 1);
  assert.equal(messages.filter((text) => /disintegrates/.test(text)).length, 1);
});

test("the prison's two doors and the Frozen Door let a player walk out at any stage", (t) => {
  for (const stage of [0, 1, 2, 3, COMPLETE]) {
    const { player, messages } = atDoor(t, stage);
    player.moveTo(new Location(2904, 5203, 0));
    turn(player);
    click(player, 42934, 2899, 5203, () => player.getLocation().getX() < 2899, 60);
    assert.ok(player.getLocation().getX() < 2899, `stage ${stage}: out of the safe room`);
    click(player, 42933, 2862, 5219, () => player.getLocation().getX() < 2862 || said(player) !== undefined, 90);
    assert.ok(player.getLocation().getX() < 2862, `stage ${stage}: out through the outer prison door (${tile(player)} ${said(player)})`);
    click(player, 42931, 2855, 5228, () => tile(player)[2] === 2, 40);
    assert.equal(tile(player)[2], 2, `stage ${stage}: back in the God Wars Dungeon`);
    assert.equal(messages.includes("I can't reach that!"), false);
  }
});
