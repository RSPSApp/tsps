// Run after `yarn build`: node --test tests/rat-pits-entry-lobby.test.cjs
//
// Rat Pits section 1: pit data, the two remaining entrance gates (Ardougne ladder and
// Keldagrim stairs), the Challenge player option, eligibility and challenge/tactic flow.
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
const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const Common = require("../plugins/minigames/ratpits/Common.RatPits");
const RatPits = require("../plugins/minigames/RatPits.plugin");

let core;
let index = 8700;
let catIndex = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  Common.init(PM.createApi("RatPitsTest"));
});
after(() => PM.emitServerShutdown({}));

function actor(t, name, { x, y, z = 0, stage = 7, coins = 1000, cat = 5591, ironman } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++);
  p.setUsername(name);
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(x, y, z));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => {
    messages.push(String(message));
    return p.getPacketSender();
  });
  if (coins > 0) p.getInventory().adds(core.ItemIdentifiers.COINS, coins);
  QuestRuntime.questNamed("Ratcatchers").setStage(p, stage);
  if (ironman) p.setAttribute("ironman:mode", ironman);
  let follower = null;
  if (cat != null) {
    follower = core.NPC.create(cat, p.getLocation().clone().add(1, 0));
    follower.setPet(true);
    follower.setOwner(p);
    core.World.getNpcs().add(follower);
    p.setAttribute("pets:current", follower);
  }
  t.after(() => {
    if (follower) {
      core.World.getNpcs().remove(follower);
      core.World.getRemoveNPCQueue().length = 0;
      core.World.getAddNPCQueue().length = 0;
    }
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    if (p.getArea()) p.getArea().leave(p, true);
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
  });
  return { p, c, messages };
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

async function continueDialogue(f) {
  const group = f.p.getPacketSender().getChatboxGroupId();
  await send(f, { type: "dialogue_continue", widgetId: group << 16, childIndex: -1 });
}

async function choose(f, oneBased) {
  await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: oneBased });
}

function climb(p, id, x, y, sourceY = y + 1) {
  p.setLocation(new core.Location(x, sourceY, 0));
  const object = new GameObject(id, new core.Location(x, y, 0), 10, 0, null);
  const request = { player: p, object, objectId: id, clickType: 1, handled: false };
  PM.emitCustomEvent("ladders:climb", request);
  return request.handled;
}

/** Emits the player option through PluginManager, as PlayerOptionPacketListener does after the walk. */
function option(player, target) {
  return PM.emitPlayerOption({ player, target, option: Common.CHALLENGE_OPTION_SLOT, handled: false });
}

test("pit definitions carry the Wiki cat types, owners, kill targets, bet range and grid bounds", () => {
  assert.deepEqual(Common.PITS.map((pit) => [pit.key, pit.ownerNpcId, pit.targetKills, pit.requiredStages]), [
    ["ardougne", 4589, 5, ["kitten", "hellkitten"]],
    ["varrock", 4588, 7, ["cat", "hellcat"]],
    ["keldagrim", 4592, 9, ["overgrown", "overgrown_hellcat"]],
    ["port_sarim", 4590, 11, ["wily", "wily_hellcat"]],
  ]);
  assert.deepEqual([Common.MIN_BET, Common.MAX_BET, Common.BET_STEP], [100, 20000, 100]);
  assert.deepEqual(Common.PITS.map((pit) => pit.unlockQuestStage), [7, 14, 17, 17]);
  // Cache interfaces 279, 280, 281 and their component names.
  const ids = Common.cacheIds();
  assert.deepEqual([ids.betting, ids.confirm, ids.scores], [279, 280, 281]);
  assert.equal(ids.bettingComponents.accept, (279 << 16) | 10);
  assert.equal(ids.bettingComponents.betInc, (279 << 16) | 19);
  assert.equal(ids.confirmComponents.amount, (280 << 16) | 5);
  assert.equal(ids.scoresComponents.creditsLayer, (281 << 16) | 9);
});

test("Ardougne's ladder and Keldagrim's stairs turn players away until Ratcatchers opens them", (t) => {
  const ladder = core.ObjectIdentifiers.LADDER_135; // 10322 at 2561,3320
  for (const stage of [0, 4, 6]) {
    const f = actor(t, `ratpits-ardy-${stage}`, { x: 2561, y: 3321, stage });
    assert.equal(climb(f.p, ladder, 2561, 3320), true, `stage ${stage}: Ardougne ladder refused`);
    assert.equal(f.p.getDialogueManager().isActive(), true, `stage ${stage}: Jimmy's line plays`);
  }
  for (const stage of [7, 15, 22]) {
    const f = actor(t, `ratpits-ardy-open-${stage}`, { x: 2561, y: 3321, stage });
    assert.equal(climb(f.p, ladder, 2561, 3320), false, `stage ${stage}: Ardougne ladder opens`);
  }
  assert.equal(climb(actor(t, "ratpits-ardy-other", { x: 3100, y: 3300, stage: 0 }).p, ladder, 3100, 3330), false,
    "another ladder of the same loc is not guarded");

  const stairs = core.ObjectIdentifiers.STAIRS_43; // 10288 at 2914,10188
  for (const stage of [0, 16]) {
    const f = actor(t, `ratpits-keld-${stage}`, { x: 2914, y: 10187, stage });
    assert.equal(climb(f.p, stairs, 2914, 10188, 10187), true, `stage ${stage}: Keldagrim stairs refused`);
    assert.equal(f.p.getDialogueManager().isActive(), true, `stage ${stage}: The Beast's warning plays`);
  }
  for (const stage of [17, 22]) {
    const f = actor(t, `ratpits-keld-open-${stage}`, { x: 2914, y: 10187, stage });
    assert.equal(climb(f.p, stairs, 2914, 10188, 10187), false, `stage ${stage}: Keldagrim stairs open`);
  }
});

test("the Challenge player option is given inside a pit and cleared on leaving", (t) => {
  const f = actor(t, "ratpits-option", { x: 2650, y: 9640 });
  const sent = [];
  t.mock.method(f.p.getPacketSender(), "sendPlayerOption", (slot, text, priority) => {
    sent.push([slot, text, priority]);
    return f.p.getPacketSender();
  });
  AreaManager.process(f.p);
  assert.deepEqual(sent.at(-1), [4, "Challenge", false]);
  f.p.moveTo(new core.Location(2600, 9600, 0));
  AreaManager.process(f.p);
  assert.deepEqual(sent.at(-1), [4, "", false]);
});

test("challenge refusals cover wrong cat, lazy cat, Ironman, quest stage, coins and another pit", (t) => {
  const varrock = { x: 2905, y: 5085, stage: 14, cat: 1619 };
  const cases = [
    ["lazy", { ...varrock, cat: 1626 }],
    ["wrong-cat", { x: 2905, y: 5085, stage: 14, cat: 5591 }],
    ["ironman", { ...varrock, ironman: "ironman" }],
    ["stage", { ...varrock, stage: 13 }],
    ["coins", { ...varrock, coins: 0 }],
  ];
  for (const [label, setup] of cases) {
    const a = actor(t, `ratpits-refuse-${label}`, setup);
    const b = actor(t, `ratpits-refuse-target-${label}`, { ...varrock, coins: 1000 });
    a.messages.length = 0;
    assert.equal(option(a.p, b.p), true, `${label}: consumed`);
    assert.equal(core.MultiChatboxPrompt.getPending(b.p), null, `${label}: no challenge prompt`);
    assert.equal(a.messages.length > 0, true, `${label}: refusal shown`);
  }
  const a = actor(t, "ratpits-crosspit-a", { ...varrock });
  const b = actor(t, "ratpits-crosspit-b", { x: 2650, y: 9640, stage: 7, cat: 5591 });
  assert.equal(option(a.p, b.p), true);
  assert.equal(core.MultiChatboxPrompt.getPending(b.p), null);
  assert.deepEqual(a.messages, [Common.MESSAGES.samePitOnly]);
});

test("a challenge without catspeak goes to the target prompt and accepts with no tactics", async (t) => {
  const a = actor(t, "ratpits-plain-a", { x: 2980, y: 9640, stage: 17, cat: 5584 });
  const b = actor(t, "ratpits-plain-b", { x: 2978, y: 9640, stage: 17, cat: 5584 });
  const sessions = [];
  const off = RatPits._test.Challenge.onAccepted((session) => { sessions.push(session); return true; });
  t.after(off);
  option(a.p, b.p);
  const prompt = core.MultiChatboxPrompt.getPending(b.p);
  assert.ok(prompt, "target gets the accept/decline prompt");
  assert.deepEqual(prompt.options, [Common.MESSAGES.accept, Common.MESSAGES.decline]);
  await choose(b, 1);
  assert.equal(sessions.length, 1);
  const [session] = sessions;
  assert.equal(session.pit.key, "port_sarim");
  assert.deepEqual(session.players, [a.p, b.p]);
  assert.equal(session.strategies.get(a.p), Common.STRATEGIES.none);
  assert.equal(session.strategies.get(b.p), Common.STRATEGIES.none);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);

  // Decline cancels and notifies the challenger.
  const c = actor(t, "ratpits-decline-c", { x: 2981, y: 9640, stage: 17, cat: 5584 });
  a.messages.length = 0;
  option(a.p, c.p);
  await choose(c, 2);
  assert.equal(sessions.length, 1);
  assert.equal(a.messages.at(-1), Common.MESSAGES.declined(Common.displayName(c.p)));
});

test("catspeak amulet uses the transcript tactic dialogue in order on both players", async (t) => {
  const a = actor(t, "ratpits-cat-a", { x: 2650, y: 9640, stage: 7, cat: 5591 });
  const b = actor(t, "ratpits-cat-b", { x: 2652, y: 9640, stage: 7, cat: 5591 });
  for (const f of [a, b]) f.p.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.CATSPEAK_AMULET));
  const sessions = [];
  const off = RatPits._test.Challenge.onAccepted((session) => { sessions.push(session); return true; });
  t.after(off);

  option(a.p, b.p);
  let current = a.p.getDialogueManager().getCurrent();
  assert.ok(current instanceof core.PlayerDialogue);
  assert.equal(current.getText(), "Hey cat, are you up for some competitive rat hunting?");
  await continueDialogue(a);
  current = a.p.getDialogueManager().getCurrent();
  assert.ok(current instanceof core.NpcDialogue);
  assert.equal(current.getText(), "Got any last minute advice?");
  assert.equal(current.getNpcId(), 5591);
  await continueDialogue(a);
  current = a.p.getDialogueManager().getCurrent();
  assert.ok(current instanceof core.OptionDialogue);
  assert.deepEqual(current.getOptions(), [
    "Just take care of yourself cat.",
    "Stay in for as long as you can.",
    "No guts, no glory!",
    "Go berserk!",
  ]);
  await choose(a, 4);
  current = a.p.getDialogueManager().getCurrent();
  assert.ok(current instanceof core.PlayerDialogue);
  assert.equal(current.getText(), "Go berserk!");
  await continueDialogue(a);
  const prompt = core.MultiChatboxPrompt.getPending(b.p);
  assert.ok(prompt);

  await choose(b, 1);
  current = b.p.getDialogueManager().getCurrent();
  assert.ok(current instanceof core.PlayerDialogue);
  assert.equal(current.getText(), "Hey cat, are you up for some competitive rat hunting?");
  await continueDialogue(b);
  await continueDialogue(b);
  await choose(b, 2);
  current = b.p.getDialogueManager().getCurrent();
  assert.ok(current instanceof core.PlayerDialogue);
  assert.equal(current.getText(), "Stay in for as long as you can.");
  await continueDialogue(b);

  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].strategies.get(a.p).key, "berserk");
  assert.equal(sessions[0].strategies.get(b.p).key, "steady");
});

test("Dragon Slayer II lets a player give tactics without the amulet", async (t) => {
  const a = actor(t, "ratpits-ds2-a", { x: 2905, y: 5085, stage: 14, cat: 1619 });
  const b = actor(t, "ratpits-ds2-b", { x: 2908, y: 5085, stage: 14, cat: 1619 });
  const ds2 = QuestRuntime.questNamed("Dragon Slayer II");
  ds2.setStage(a.p, ds2.completionValue);
  const sessions = [];
  const off = RatPits._test.Challenge.onAccepted((session) => { sessions.push(session); return true; });
  t.after(off);
  option(a.p, b.p);
  assert.ok(a.p.getDialogueManager().getCurrent() instanceof core.PlayerDialogue);
  await continueDialogue(a);
  await continueDialogue(a);
  await choose(a, 3);
  await continueDialogue(a);
  await choose(b, 1);
  // b has no amulet or DS2: accepts straight away with no tactic dialogue.
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].strategies.get(a.p).key, "aggressive");
  assert.equal(sessions[0].strategies.get(b.p).key, "none");
});

test("Pets answers the Rat Pits cat query with the following cat's stage", (t) => {
  const f = actor(t, "ratpits-petquery", { x: 2650, y: 9640, cat: 5584 });
  const result = { player: f.p, cat: null };
  PM.emitCustomEvent("pets:rat-pits-cat", result);
  assert.equal(result.cat.stage, "wily");
  assert.equal(result.cat.npc, f.p.getAttribute("pets:current"));
});
