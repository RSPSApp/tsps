// Run after `yarn build`: node --test tests/rat-pits-scoring-rewards.test.cjs
//
// Rat Pits section 3: interface 281 scoreboard HUD, kill lines, the result credits
// overlay, Rat Goes Splat / Rat Beats Cat jingles and the transcript victory/loss lines.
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
const QuestRuntime = require("../plugins/quests/QuestRuntime");
const Common = require("../plugins/minigames/ratpits/Common.RatPits");
const Combat = require("../plugins/minigames/ratpits/Combat.RatPits");
const MatchModule = require("../plugins/minigames/ratpits/Match.RatPits");
const Rewards = require("../plugins/minigames/ratpits/Rewards.RatPits");

let core;
let nextIndex = 9300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  Common.init(PM.createApi("RatPitsRewardsTest"));
});
after(() => {
  Combat.setRandomSource(null);
  PM.emitServerShutdown({});
});

function actor(t, name, { x = 2650, y = 9640, stage = 7, coins = 1000, cat = 5591 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(nextIndex++);
  p.setUsername(name);
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(x, y, 0));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  const chats = [];
  const packets = { strings: [], jingles: [], displays: [] };
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => {
    messages.push(String(message));
    return p.getPacketSender();
  });
  const sendString = p.getPacketSender().sendString.bind(p.getPacketSender());
  t.mock.method(p.getPacketSender(), "sendString", (text, id, ...rest) => {
    packets.strings.push([id, text]);
    return sendString(text, id, ...rest);
  });
  for (const [name, bucket] of [["sendJingle", "jingles"]]) {
    const original = p.getPacketSender()[name].bind(p.getPacketSender());
    t.mock.method(p.getPacketSender(), name, (...args) => {
      packets[bucket].push(args);
      return original(...args);
    });
  }
  const display = p.getPacketSender().sendInterfaceDisplayState.bind(p.getPacketSender());
  t.mock.method(p.getPacketSender(), "sendInterfaceDisplayState", (id, hide) => {
    packets.displays.push([id, hide]);
    return display(id, hide);
  });
  t.mock.method(p, "forceChat", (text) => {
    chats.push(String(text));
    return p;
  });
  if (coins > 0) p.getInventory().adds(core.ItemIdentifiers.COINS, coins);
  QuestRuntime.questNamed("Ratcatchers").setStage(p, stage);
  const follower = core.NPC.create(cat, p.getLocation().clone().add(1, 0));
  follower.setPet(true);
  follower.setOwner(p);
  core.World.getNpcs().add(follower);
  p.setAttribute("pets:current", follower);
  const catChats = [];
  t.mock.method(follower, "forceChat", (text) => {
    catChats.push(String(text));
    return follower;
  });
  t.after(() => {
    core.World.getNpcs().remove(follower);
    core.World.getRemoveNPCQueue().length = 0;
    core.World.getAddNPCQueue().length = 0;
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    if (p.getArea()) p.getArea().leave(p, true);
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
  });
  return { p, c, messages, chats, catChats, packets, follower };
}

const hudOpen = (f) => f.p.getPacketSender().getSubInterfaceAt((161 << 16) | 8)?.groupId === ids().scores;

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

function option(player, target) {
  return PM.emitPlayerOption({ player, target, option: Common.CHALLENGE_OPTION_SLOT, handled: false });
}

async function continueDialogue(f) {
  const group = f.p.getPacketSender().getChatboxGroupId();
  await send(f, { type: "dialogue_continue", widgetId: group << 16, childIndex: -1 });
}

function currentDialogue(f) {
  return f.p.getDialogueManager().getCurrent();
}

function click(player, group, child) {
  return PM.emitInterfaceActionClick({
    player, buttonId: (group << 16) | child, action: 1, groupId: group, childId: child, opId: 1, handled: false,
  });
}

function lastString(f, uid) {
  return f.packets.strings.filter(([id]) => id === uid).at(-1)?.[1];
}

function ids() {
  return Common.cacheIds();
}

async function startFight(t, a, b) {
  assert.equal(option(a.p, b.p), true);
  assert.ok(core.MultiChatboxPrompt.getPending(b.p));
  await send(b, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
  const session = MatchModule._test.sessions.get(a.p);
  assert.ok(session);
  const { betting, confirm, bettingComponents: bc, confirmComponents: cc } = ids();
  click(a.p, betting, bc.accept);
  click(a.p, confirm, cc.yes);
  click(b.p, betting, bc.accept);
  click(b.p, confirm, cc.yes);
  assert.equal(session.phase, "fight");
  return session;
}

test("the scoreboard HUD (281) opens with both cat names and updates on kills with kill lines", async (t) => {
  const a = actor(t, "ratpits-score-a");
  const b = actor(t, "ratpits-score-b");
  const session = await startFight(t, a, b);
  const { scores, scoresComponents: sc } = ids();

  for (const f of [a, b]) {
    assert.equal(hudOpen(f), true, "the scoreboard opens on the HUD overlay");
    assert.ok(f.packets.displays.some(([id, hide]) => id === Common.uid(scores, sc.creditsLayer) && hide === true));
    assert.equal(lastString(f, Common.uid(scores, sc.p1Score)), "0");
    assert.equal(lastString(f, Common.uid(scores, sc.p2Score)), "0");
  }
  assert.equal(lastString(a, Common.uid(scores, sc.p1Name)), "ratpits-score-a's cat");
  assert.equal(lastString(a, Common.uid(scores, sc.p2Name)), "ratpits-score-b's cat");
  assert.equal(lastString(b, Common.uid(scores, sc.p1Name)), "ratpits-score-b's cat");

  // A scores on tick 3 while B never hits.
  Combat.setRandomSource(() => 0);
  session.fight.cats[1].attack = 0;
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  assert.equal(session.fight.cats[0].kills, 1);
  assert.ok(a.messages.includes(Common.MESSAGES.yourCatScores));
  assert.ok(b.messages.includes(Common.MESSAGES.opponentCatScores));
  assert.equal(lastString(a, Common.uid(scores, sc.p1Score)), "1");
  assert.equal(lastString(a, Common.uid(scores, sc.p2Score)), "0");
  assert.equal(lastString(b, Common.uid(scores, sc.p1Score)), "0");
  assert.equal(lastString(b, Common.uid(scores, sc.p2Score)), "1");

  MatchModule.cancelSession(session, null, { notify: false });
  assert.equal(hudOpen(a), false, "cancelling closes the HUD");
  assert.equal(Rewards._test.boards.has(a.p), false);
  Combat.setRandomSource(null);
});

test("the scoreboard's end leaves an overlay that took its place", async (t) => {
  const a = actor(t, "ratpits-overlay-a");
  const b = actor(t, "ratpits-overlay-b");
  const session = await startFight(t, a, b);
  const other = a.p.getPacketSender().mountSubInterface((161 << 16) | 8, 444);
  MatchModule.cancelSession(session, null, { notify: false });
  assert.equal(a.p.getPacketSender().getSubInterfaceAt((161 << 16) | 8), other);
  assert.equal(hudOpen(b), false);
});

test("a win plays 84/83, shows Victorious/Defeated credits, speaks the transcript lines and closes", async (t) => {
  const a = actor(t, "ratpits-reward-a");
  const b = actor(t, "ratpits-reward-b");
  const session = await startFight(t, a, b);
  const { scores, scoresComponents: sc } = ids();

  // B's cat dies at tick 8 before A reaches the five-kill target: A wins on the death.
  Combat.setRandomSource(() => 0);
  session.fight.cats[0].attack = 0;
  session.fight.cats[1].attack = 0;
  session.fight.cats[1].hp = 1;
  for (let i = 0; i < 40 && session.phase === "fight"; i++) core.TaskManager.process();
  assert.equal(session.phase, "ended");
  assert.equal(session.fight.result.winner, 0);
  assert.equal(session.fight.result.reason, "cat died");

  // A wins 200 coins (pot); B loses the 100 wager; B's cat died so only A's cat meows.
  assert.deepEqual(a.packets.jingles.map(([id]) => id), [Common.JINGLE_WIN]);
  assert.deepEqual(b.packets.jingles.map(([id]) => id), [Common.JINGLE_LOSS]);
  assert.deepEqual(a.packets.jingles.map(([id]) => id), [84]);
  assert.deepEqual(b.packets.jingles.map(([id]) => id), [83]);
  assert.ok(a.packets.displays.some(([id, hide]) => id === Common.uid(scores, sc.creditsLayer) && hide === false));
  assert.ok(b.packets.displays.some(([id, hide]) => id === Common.uid(scores, sc.creditsLayer) && hide === false));
  assert.equal(lastString(a, Common.uid(scores, sc.creditWinner)), Common.MESSAGES.creditsVictorious);
  assert.equal(lastString(b, Common.uid(scores, sc.creditWinner)), Common.MESSAGES.creditsDefeated);
  assert.deepEqual(a.chats, [Common.MESSAGES.victoryOverhead]);
  assert.ok(b.messages.includes(Common.MESSAGES.catPassedAway));
  // The transcript result lines are chathead dialogue, not game messages or cat overheads.
  let current = currentDialogue(a);
  assert.ok(current instanceof core.PlayerDialogue);
  assert.equal(current.getText(), Common.MESSAGES.victory(200));
  await continueDialogue(a);
  current = currentDialogue(a);
  assert.ok(current instanceof core.NpcDialogue);
  assert.equal(current.getNpcId(), 5591);
  assert.equal(current.getText(), Common.MESSAGES.catMeow);
  await continueDialogue(a);
  assert.equal(currentDialogue(a), undefined);

  current = currentDialogue(b);
  assert.ok(current instanceof core.PlayerDialogue);
  assert.equal(current.getText(), Common.MESSAGES.loss(100));
  await continueDialogue(b);
  assert.equal(currentDialogue(b), undefined, "a dead cat has no Meow dialogue");
  assert.deepEqual(a.catChats, []);
  assert.deepEqual(b.catChats, []);
  assert.equal(a.messages.includes(Common.MESSAGES.victory(200)), false);
  assert.equal(b.messages.includes(Common.MESSAGES.loss(100)), false);

  // The HUD stays for the result window and then closes cleanly.
  for (let i = 0; i < Rewards.RESULT_DISPLAY_TICKS; i++) core.TaskManager.process();
  assert.equal(hudOpen(a), false);
  assert.equal(hudOpen(b), false);
  assert.equal(Rewards._test.boards.has(a.p), false);
  assert.equal(Rewards._test.boards.has(b.p), false);
  Combat.setRandomSource(null);
});

test("an alive loser also meows, and a draw refunds both bets with no jingle", async (t) => {
  const a = actor(t, "ratpits-alive-a");
  const b = actor(t, "ratpits-alive-b");
  const session = await startFight(t, a, b);
  Combat.setRandomSource(() => 0);
  session.fight.cats[0].attack = 0; // B reaches five kills first; both cats live.
  for (let i = 0; i < 40 && session.phase === "fight"; i++) core.TaskManager.process();
  assert.equal(session.phase, "ended");
  assert.equal(session.fight.result.winner, 1);
  assert.equal(session.fight.result.reason, "target");
  assert.equal(a.messages.includes(Common.MESSAGES.loss(100)), false);
  assert.equal(b.messages.includes(Common.MESSAGES.victory(200)), false);
  assert.deepEqual(a.chats, []);
  assert.deepEqual(b.chats, [Common.MESSAGES.victoryOverhead]);
  let current = currentDialogue(a);
  assert.ok(current instanceof core.PlayerDialogue);
  assert.equal(current.getText(), Common.MESSAGES.loss(100));
  await continueDialogue(a);
  current = currentDialogue(a);
  assert.ok(current instanceof core.NpcDialogue);
  assert.equal(current.getText(), Common.MESSAGES.catMeow);
  await continueDialogue(a);
  current = currentDialogue(b);
  assert.ok(current instanceof core.PlayerDialogue);
  assert.equal(current.getText(), Common.MESSAGES.victory(200));
  await continueDialogue(b);
  current = currentDialogue(b);
  assert.ok(current instanceof core.NpcDialogue);
  assert.equal(current.getText(), Common.MESSAGES.catMeow);
  await continueDialogue(b);
  assert.deepEqual(a.catChats, []);
  assert.deepEqual(b.catChats, []);
  Combat.setRandomSource(null);

  const c = actor(t, "ratpits-drawscore-c");
  const d = actor(t, "ratpits-drawscore-d");
  const drawSession = await startFight(t, c, d);
  Combat.setRandomSource(() => 0);
  for (let i = 0; i < 40 && drawSession.phase === "fight"; i++) core.TaskManager.process();
  assert.equal(drawSession.phase, "ended");
  assert.equal(drawSession.fight.result.draw, true);
  assert.ok(c.messages.includes(Common.MESSAGES.draw));
  assert.ok(d.messages.includes(Common.MESSAGES.draw));
  assert.equal(c.packets.jingles.length, 0);
  assert.equal(d.packets.jingles.length, 0);
  assert.equal(c.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(d.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(c.packets.displays.some(([id, hide]) => hide === false), false, "a draw does not show win/loss credits");
  assert.equal(currentDialogue(c), undefined, "a draw has no victory/loss chathead chain");
  assert.equal(currentDialogue(d), undefined);
  for (let i = 0; i < Rewards.RESULT_DISPLAY_TICKS; i++) core.TaskManager.process();
  assert.equal(hudOpen(c), false);
  assert.equal(hudOpen(d), false);
  Combat.setRandomSource(null);
});

test("a cancelled fight closes the HUD without result lines or jingles", async (t) => {
  const a = actor(t, "ratpits-cancel-a");
  const b = actor(t, "ratpits-cancel-b");
  const session = await startFight(t, a, b);
  MatchModule.cancelSession(session, null, { notify: false });
  assert.equal(hudOpen(a), false);
  assert.equal(hudOpen(b), false);
  assert.equal(a.packets.jingles.length, 0);
  assert.equal(b.packets.jingles.length, 0);
  assert.equal(a.messages.includes(Common.MESSAGES.draw), false);
  assert.equal(b.messages.includes(Common.MESSAGES.draw), false);
  assert.equal(a.messages.includes(Common.MESSAGES.victory(200)), false);
  assert.equal(currentDialogue(a), undefined);
  assert.equal(currentDialogue(b), undefined);
  assert.equal(Rewards._test.boards.size === 0 || !Rewards._test.boards.has(a.p), true);
});
