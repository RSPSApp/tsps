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

function actor(t, name, { x, y, z = 0, stage = 7, coins = 1000, cat = 5591, ironman, bot = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(bot ? new core.BotPlayerSession() : new PlayerSession(channel));
  if (bot) p.setPlayerBot(true);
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

/** One real tick: world clock, tasks, queued packets, movement and route checks. */
function tick(f) {
  core.World.processCycle++;
  core.TaskManager.process();
  f.c.processTurnPackets();
  f.p.getMovementQueue().process();
  core.TaskManager.processWalkTo(f.p.getIndex());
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

test("a bot is not challenged: it has nobody to answer the prompt, and nothing is asked or marked", (t) => {
  const varrock = { x: 2905, y: 5085, stage: 14, cat: 1619 };
  const a = actor(t, "ratpits-bot-a", { ...varrock });
  const bot = actor(t, "ratpits-bot-target", { ...varrock, bot: true });
  assert.equal(bot.p.isPlayerBot(), true, "control: a real bot");
  a.messages.length = 0;
  assert.equal(option(a.p, bot.p), true);
  assert.equal(core.MultiChatboxPrompt.getPending(bot.p), null, "no challenge prompt on the bot");
  assert.equal(core.MultiChatboxPrompt.getPending(a.p), null, "no tactic question for the challenger");
  assert.deepEqual(a.messages, [Common.MESSAGES.opponentUnavailable]);
  assert.equal(RatPits._test.Challenge.invites?.size ?? 0, 0);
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

  // Decline cancels and notifies the challenger. (The first pair is now in the betting
  // session started by the plugin, so use a fresh pair.)
  const d = actor(t, "ratpits-decline-d", { x: 2981, y: 9640, stage: 17, cat: 5584 });
  const c = actor(t, "ratpits-decline-c", { x: 2983, y: 9640, stage: 17, cat: 5584 });
  d.messages.length = 0;
  option(d.p, c.p);
  await choose(c, 2);
  assert.equal(sessions.length, 1);
  assert.equal(d.messages.at(-1), Common.MESSAGES.declined(Common.displayName(c.p)));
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


test("closing the tactic dialogue is not left busy, and invites expire on their own timer", async (t) => {
  const a = actor(t, "ratpits-close-tactic-a", { x: 2650, y: 9640, stage: 7, cat: 5591 });
  const b = actor(t, "ratpits-close-tactic-b", { x: 2652, y: 9640, stage: 7, cat: 5591 });
  for (const f of [a, b]) f.p.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.CATSPEAK_AMULET));

  option(a.p, b.p);
  assert.ok(a.p.getDialogueManager().getCurrent() instanceof core.PlayerDialogue);
  assert.equal(RatPits._test.Challenge.isBusy(a.p), true);
  await send(a, { type: "interface_close" });
  assert.equal(RatPits._test.Challenge.isBusy(a.p), false, "closed tactic dialogue no longer holds busy");
  // A new challenge reopens the tactic dialogue rather than saying the player is busy.
  option(a.p, b.p);
  assert.ok(a.p.getDialogueManager().getCurrent() instanceof core.PlayerDialogue);
  await send(a, { type: "interface_close" });

  // Target side: accept an invite, close the tactic dialogue, and the invite expires on its task.
  const c = actor(t, "ratpits-close-target-c", { x: 2654, y: 9640, stage: 7, cat: 5591 });
  const d = actor(t, "ratpits-close-target-d", { x: 2656, y: 9640, stage: 7, cat: 5591 });
  d.p.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.CATSPEAK_AMULET));
  option(c.p, d.p);
  assert.ok(core.MultiChatboxPrompt.getPending(d.p));
  await choose(d, 1);
  assert.ok(d.p.getDialogueManager().getCurrent() instanceof core.PlayerDialogue);
  await send(d, { type: "interface_close" });
  for (let i = 0; i < RatPits._test.Challenge.INVITE_TICKS; i++) core.TaskManager.process();
  assert.equal(RatPits._test.Challenge.isBusy(d.p), false, "closed tactic dialogue and expired invite leave no busy state");

  // A no-amulet challenger creates the invite directly; the timer closes the target prompt and tells both.
  const e = actor(t, "ratpits-expire-e", { x: 2658, y: 9640, stage: 7, cat: 5591 });
  const f = actor(t, "ratpits-expire-f", { x: 2660, y: 9640, stage: 7, cat: 5591 });
  e.messages.length = 0;
  f.messages.length = 0;
  option(e.p, f.p);
  assert.ok(core.MultiChatboxPrompt.getPending(f.p), "invite prompt opens");
  for (let i = 0; i < RatPits._test.Challenge.INVITE_TICKS - 1; i++) core.TaskManager.process();
  assert.ok(core.MultiChatboxPrompt.getPending(f.p), "prompt remains before the expiry tick");
  core.TaskManager.process();
  assert.equal(core.MultiChatboxPrompt.getPending(f.p), null, "expiry closes the target prompt");
  assert.ok(e.messages.includes(Common.MESSAGES.challengeExpired));
  assert.ok(f.messages.includes(Common.MESSAGES.challengeExpired));
  assert.equal(RatPits._test.Challenge.isBusy(e.p), false);
  assert.equal(RatPits._test.Challenge.isBusy(f.p), false);
});

test("invite expiry and cancel close only the rat pits prompt, not another chatbox 219 prompt", async (t) => {
  const other = PM.createApi("RatPitsOtherPrompt");
  const g = actor(t, "ratpits-own-prompt-g", { x: 2662, y: 9640, stage: 7, cat: 5591 });
  const h = actor(t, "ratpits-own-prompt-h", { x: 2664, y: 9640, stage: 7, cat: 5591 });
  option(g.p, h.p);
  assert.equal(core.MultiChatboxPrompt.getPending(h.p)?.title, Common.MESSAGES.challengePrompt);
  // The target moves on to another plugin's multi-option prompt before the invite runs out.
  assert.equal(other.sendMultiChatboxPrompt(h.p, "Something else?", "Yes.", () => {}, "No.", () => {}), true);
  for (let i = 0; i < RatPits._test.Challenge.INVITE_TICKS; i++) core.TaskManager.process();
  assert.equal(RatPits._test.Challenge.pendingFor(h.p), null, "the invite expired");
  assert.equal(core.MultiChatboxPrompt.getPending(h.p)?.title, "Something else?", "expiry leaves the other prompt open");

  // The challenger leaving cancels the invite without closing the target's other prompt.
  const i = actor(t, "ratpits-own-prompt-i", { x: 2666, y: 9640, stage: 7, cat: 5591 });
  const j = actor(t, "ratpits-own-prompt-j", { x: 2668, y: 9640, stage: 7, cat: 5591 });
  option(i.p, j.p);
  assert.equal(core.MultiChatboxPrompt.getPending(j.p)?.title, Common.MESSAGES.challengePrompt);
  assert.equal(other.sendMultiChatboxPrompt(j.p, "Something else?", "Yes.", () => {}, "No.", () => {}), true);
  RatPits._test.Challenge.cancelFor(i.p);
  assert.equal(RatPits._test.Challenge.pendingFor(j.p), null, "the invite was cancelled");
  assert.equal(core.MultiChatboxPrompt.getPending(j.p)?.title, "Something else?", "cancel leaves the other prompt open");

  // With the invite prompt still showing, cancel still closes it.
  const k = actor(t, "ratpits-own-prompt-k", { x: 2640, y: 9644, stage: 7, cat: 5591 });
  const l = actor(t, "ratpits-own-prompt-l", { x: 2642, y: 9644, stage: 7, cat: 5591 });
  option(k.p, l.p);
  assert.ok(core.MultiChatboxPrompt.getPending(l.p));
  RatPits._test.Challenge.cancelFor(k.p);
  assert.equal(core.MultiChatboxPrompt.getPending(l.p), null, "cancel closes the invite prompt itself");
});

test("an invitation that runs out or is cancelled leaves All Settings open beside it", async (t) => {
  const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
  for (const ending of ["expiry", "cancel"]) {
    const a = actor(t, `ratpits-settings-${ending}-a`, { x: 2662, y: 9640, stage: 7, cat: 5591 });
    const b = actor(t, `ratpits-settings-${ending}-b`, { x: 2664, y: 9640, stage: 7, cat: 5591 });
    option(a.p, b.p);
    for (const packet of decodeClientPackets(Buffer.from("1700740020ffffffff", "hex"))) await send(b, packet);
    assert.equal(b.p.getInterfaceId(), 134);
    assert.ok(core.MultiChatboxPrompt.getPending(b.p), "the invitation is still up");
    if (ending === "cancel") RatPits._test.Challenge.cancelFor(a.p);
    else for (let i = 0; i < RatPits._test.Challenge.INVITE_TICKS; i++) core.TaskManager.process();
    assert.equal(core.MultiChatboxPrompt.getPending(b.p), null, "the invitation closes");
    assert.equal(b.p.getInterfaceId(), 134, "All Settings stays");
  }
});

test("an accepted session with no match listener tells both players, as the standalone section does", (t) => {
  const a = actor(t, "ratpits-unhandled-a", { x: 2650, y: 9640, stage: 7, cat: 5591 });
  const b = actor(t, "ratpits-unhandled-b", { x: 2652, y: 9640, stage: 7, cat: 5591 });
  const challenge = RatPits._test.Challenge;
  const saved = challenge._test.acceptedListeners.splice(0);
  try {
    challenge._test.notifyAccepted({ pit: Common.pitByKey("ardougne"), players: [a.p, b.p] });
  } finally {
    challenge._test.acceptedListeners.push(...saved);
  }
  assert.ok(a.messages.includes(Common.MESSAGES.challengeUnavailable));
  assert.ok(b.messages.includes(Common.MESSAGES.challengeUnavailable));
});

test("the real object_option climb lands in each pit once Ratcatchers opens it", async (t) => {
  core.RegionManager.init?.();
  const cases = [
    { name: "ardougne", id: core.ObjectIdentifiers.LADDER_135, x: 2561, y: 3320, z: 0, from: [2562, 3320, 0], stage: 7, dest: [2662, 9641, 0] },
    { name: "varrock", id: core.ObjectIdentifiers.MANHOLE_5, x: 3267, y: 3400, z: 0, from: [3268, 3400, 0], stage: 14, dest: [2894, 5097, 0] },
    { name: "port_sarim", id: core.ObjectIdentifiers.MANHOLE_5, x: 3018, y: 3232, z: 0, from: [3018, 3231, 0], stage: 17, dest: [2962, 9650, 0] },
  ];
  for (const entry of cases) {
    core.RegionManager.loadMapFiles(entry.x, entry.y);
    core.RegionManager.loadMapFiles(...entry.dest);
    const f = actor(t, `ratpits-climb-${entry.name}`, { x: entry.from[0], y: entry.from[1], z: entry.from[2], stage: entry.stage, cat: entry.name === "ardougne" ? 5591 : entry.name === "varrock" ? 1619 : 5584 });
    await send(f, { type: "object_option", id: entry.id, x: entry.x, y: entry.y, clickType: 1 });
    for (let i = 0; i < 5; i++) tick(f);
    const at = f.p.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], entry.dest, `${entry.name}: lands in its pit`);
    assert.equal(Common.playerPit(f.p)?.key, entry.name, `${entry.name}: inside the pit boundary`);
  }

  // Keldagrim: the stairs land on the plane-1 stair landing, then the internal Climb-down reaches the plane-0 pit.
  core.RegionManager.loadMapFiles(2914, 10188);
  core.RegionManager.loadMapFiles(1943, 4705);
  const k = actor(t, "ratpits-climb-keldagrim", { x: 2914, y: 10187, z: 0, stage: 17, cat: 5584 });
  await send(k, { type: "object_option", id: core.ObjectIdentifiers.STAIRS_43, x: 2914, y: 10188, clickType: 1 });
  for (let i = 0; i < 5; i++) tick(k);
  assert.deepEqual([k.p.getLocation().getX(), k.p.getLocation().getY(), k.p.getLocation().getZ()], [1943, 4705, 1]);
  // The landing is a teleport placement; clear the update flags the world update would ack.
  k.p.setNeedsPlacement(false);
  k.p.setResetMovementQueue(false);
  await send(k, { type: "object_option", id: 6086, x: 1942, y: 4705, clickType: 1 });
  for (let i = 0; i < 5; i++) tick(k);
  assert.equal(Common.playerPit(k.p)?.key, "keldagrim", "Keldagrim pit room is on plane 0");
});
