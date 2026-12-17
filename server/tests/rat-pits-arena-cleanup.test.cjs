// Run after `yarn build`: node --test tests/rat-pits-arena-cleanup.test.cjs
//
// Rat Pits section 4: logout/disconnect mid-bet and mid-fight, a follower leaving,
// equal-kill two-minute draws, exactly-once escrow/settlement and shutdown cleanup.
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
const Challenge = require("../plugins/minigames/ratpits/Challenge.RatPits");
const Combat = require("../plugins/minigames/ratpits/Combat.RatPits");
const Betting = require("../plugins/minigames/ratpits/Betting.RatPits");
const MatchModule = require("../plugins/minigames/ratpits/Match.RatPits");
const Rewards = require("../plugins/minigames/ratpits/Rewards.RatPits");

let core;
let nextIndex = 9600;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  Common.init(PM.createApi("RatPitsCleanupTest"));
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
  const packets = { strings: [], walkables: [], jingles: [], displays: [] };
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => {
    messages.push(String(message));
    return p.getPacketSender();
  });
  const sendString = p.getPacketSender().sendString.bind(p.getPacketSender());
  t.mock.method(p.getPacketSender(), "sendString", (text, id, ...rest) => {
    packets.strings.push([id, text]);
    return sendString(text, id, ...rest);
  });
  for (const [name, bucket] of [["sendWalkableInterface", "walkables"], ["sendJingle", "jingles"]]) {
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
    if (follower.isRegistered?.()) core.World.getNpcs().remove(follower);
    const current = p.getAttribute("pets:current");
    if (current && current !== follower && current.isRegistered?.()) core.World.getNpcs().remove(current);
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

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

function option(player, target) {
  return PM.emitPlayerOption({ player, target, option: Common.CHALLENGE_OPTION_SLOT, handled: false });
}

function click(player, group, child) {
  return PM.emitInterfaceActionClick({
    player, buttonId: (group << 16) | child, action: 1, groupId: group, childId: child, opId: 1, handled: false,
  });
}

function ids() {
  return Common.cacheIds();
}

async function startBetting(t, a, b) {
  assert.equal(option(a.p, b.p), true);
  assert.ok(core.MultiChatboxPrompt.getPending(b.p));
  await send(b, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
  const session = MatchModule._test.sessions.get(a.p);
  assert.ok(session);
  assert.equal(session.phase, "betting");
  return session;
}

async function startFight(t, a, b) {
  const session = await startBetting(t, a, b);
  const { betting, confirm, bettingComponents: bc, confirmComponents: cc } = ids();
  click(a.p, betting, bc.accept);
  click(a.p, confirm, cc.yes);
  click(b.p, betting, bc.accept);
  click(b.p, confirm, cc.yes);
  assert.equal(session.phase, "fight");
  return session;
}

function serverGone(f) {
  PM.emitPlayerDisconnect({ player: f.p, username: f.p.getUsername() });
  PM.emitPlayerLogout({ player: f.p, username: f.p.getUsername() });
}

async function continueDialogue(f) {
  const group = f.p.getPacketSender().getChatboxGroupId();
  await send(f, { type: "dialogue_continue", widgetId: group << 16, childIndex: -1 });
}

function currentDialogue(f) {
  return f.p.getDialogueManager().getCurrent();
}

test("logout during betting closes both interfaces, notifies the opponent and charges nothing", async (t) => {
  const a = actor(t, "ratpits-betout-a");
  const b = actor(t, "ratpits-betout-b");
  const session = await startBetting(t, a, b);
  const { betting, confirm, bettingComponents: bc, confirmComponents: cc } = ids();
  // B confirms; A is sitting on the confirm screen when the logout happens.
  click(b.p, betting, bc.accept);
  click(b.p, confirm, cc.yes);
  click(a.p, betting, bc.accept);
  assert.equal(a.p.getInterfaceId(), confirm);

  // MobileList clears isRegistered before onLogout's interface removal/hook.
  a.p.setRegistered(false);
  a.p.getPacketSender().sendInterfaceRemoval();
  serverGone(a);

  assert.equal(session.phase, "ended");
  assert.equal(MatchModule.sessionOf(b.p), null);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(b.p.getInterfaceId(), -1);
  assert.equal(b.messages.filter((line) => line === Common.MESSAGES.challengeCancelled).length, 1);
  a.p.setRegistered(true);
  assert.equal(Challenge.isBusy(a.p), false, "a cancelled logout leaves no stale session");
  assert.equal(Challenge.isBusy(b.p), false);
});

test("logout/disconnect mid-fight forfeits to the opponent and settles the pot once even after deregistration", async (t) => {
  const a = actor(t, "ratpits-fightout-a");
  const b = actor(t, "ratpits-fightout-b");
  const session = await startFight(t, a, b);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);

  a.p.setRegistered(false);
  serverGone(a);
  // A second logout/disconnect is harmless.
  serverGone(a);
  assert.equal(session.phase, "ended");
  assert.equal(session.settled, true);
  assert.equal(session.escrow.size, 0);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900, "the leaver forfeits the stake");
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1100, "the opponent takes the pot");
  assert.equal(session.settlement.payouts.get(a.p), 0);
  assert.equal(session.settlement.payouts.get(b.p), 200);
  assert.equal(session.fight.result.winner, 1);
  assert.equal(session.fight.result.reason, "player left");
  assert.deepEqual(b.packets.jingles.map(([id]) => id), [Common.JINGLE_WIN]);
  const dialogue = currentDialogue(b);
  assert.equal(dialogue?.getText?.(), Common.MESSAGES.victory(200));
  assert.equal(b.messages.includes(Common.MESSAGES.challengeCancelled), false);
  assert.equal(Rewards._test.boards.has(a.p), false);
  assert.equal(Rewards._test.boards.has(b.p), true, "the opponent sees the result HUD");
  for (let i = 0; i < Rewards.RESULT_DISPLAY_TICKS; i++) core.TaskManager.process();
  assert.equal(b.packets.walkables.at(-1)[0], -1, "the result HUD closes after its window");
  assert.equal(Rewards._test.boards.has(b.p), false);
  assert.equal(MatchModule.sessionOf(b.p), null);

  const again = Betting.refundAll(session);
  assert.equal(again, session.settlement);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1100);
});

test("a cat missing while the wager is open cancels both confirmations without taking coins", async (t) => {
  const a = actor(t, "ratpits-catbet-a");
  const b = actor(t, "ratpits-catbet-b");
  const session = await startBetting(t, a, b);
  const { betting, confirm, bettingComponents: bc, confirmComponents: cc } = ids();

  // B dismisses the kitten while the betting interface is open.
  core.World.getNpcs().remove(b.follower);
  b.p.setAttribute("pets:current", null);
  click(a.p, betting, bc.accept);
  click(a.p, confirm, cc.yes);
  click(b.p, betting, bc.accept);
  click(b.p, confirm, cc.yes);

  assert.equal(session.phase, "ended");
  assert.equal(session.escrowed, false);
  assert.equal(a.p.getInterfaceId(), -1);
  assert.equal(b.p.getInterfaceId(), -1);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.ok(a.messages.includes(Common.MESSAGES.challengeCancelled));
  assert.ok(b.messages.includes(Common.MESSAGES.challengeCancelled));
});

test("a cat that leaves mid-fight abandons the match for its owner", async (t) => {
  const a = actor(t, "ratpits-catleave-a");
  const b = actor(t, "ratpits-catleave-b");
  const session = await startFight(t, a, b);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);

  core.World.getNpcs().remove(b.follower);
  b.p.setAttribute("pets:current", null);
  core.TaskManager.process();

  assert.equal(session.phase, "ended");
  assert.equal(session.fight.result.winner, 0);
  assert.equal(session.fight.result.reason, "cat left");
  assert.equal(session.fight.result.outcomes[1], "fled");
  assert.equal(session.lostCats.size, 0, "a cat that leaves is not dead");
  assert.equal(a.messages.includes(Common.MESSAGES.victory(200)), false);
  assert.equal(b.messages.includes(Common.MESSAGES.loss(100)), false);
  assert.equal(currentDialogue(a)?.getText?.(), Common.MESSAGES.victory(200));
  assert.equal(currentDialogue(b)?.getText?.(), Common.MESSAGES.loss(100));
  assert.equal(b.messages.includes(Common.MESSAGES.catPassedAway), false);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1100);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  assert.deepEqual(a.catChats, []);
  assert.deepEqual(b.catChats, []);
  assert.deepEqual(a.packets.jingles.map(([id]) => id), [Common.JINGLE_WIN]);
  assert.deepEqual(b.packets.jingles.map(([id]) => id), [Common.JINGLE_LOSS]);
});

test("both cats tiring out at the same kill count is a draw: bets and cats come back", async (t) => {
  const a = actor(t, "ratpits-tiredraw-a");
  const b = actor(t, "ratpits-tiredraw-b");
  const session = await startFight(t, a, b);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);

  // Both cats get one kill on tick 3, then stop fighting; no rat lands a hit.
  Combat.setRandomSource(() => 0);
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  assert.deepEqual(session.fight.cats.map((cat) => cat.kills), [1, 1]);
  session.fight.cats[0].attack = 0;
  session.fight.cats[1].attack = 0;
  Combat.setRandomSource(() => 0.999999);
  for (let i = 0; i < 200 && session.phase === "fight"; i++) core.TaskManager.process();

  assert.equal(session.phase, "ended");
  assert.equal(session.fight.result.draw, true);
  assert.equal(session.fight.result.reason, "time");
  assert.equal(session.fight.result.ticks, Common.MATCH_TICKS);
  assert.deepEqual(session.fight.result.scores, [1, 1]);
  assert.equal(session.lostCats.size, 0);
  assert.equal(a.p.getAttribute("pets:current")?.isRegistered?.(), true);
  assert.equal(b.p.getAttribute("pets:current")?.isRegistered?.(), true);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.ok(a.messages.includes(Common.MESSAGES.draw));
  assert.ok(b.messages.includes(Common.MESSAGES.draw));
  assert.equal(a.packets.jingles.length, 0);
  assert.equal(b.packets.jingles.length, 0);
  for (let i = 0; i < Rewards.RESULT_DISPLAY_TICKS; i++) core.TaskManager.process();
  assert.equal(a.packets.walkables.at(-1)[0], -1);
  assert.equal(b.packets.walkables.at(-1)[0], -1);
  Combat.setRandomSource(null);
});

test("repeated confirm/start clicks never debit twice and settled matches cannot be refunded again", async (t) => {
  const a = actor(t, "ratpits-once-a");
  const b = actor(t, "ratpits-once-b");
  const session = await startFight(t, a, b);
  const { confirm, confirmComponents: cc } = ids();
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);

  // Spam the confirm button and startFight/escrow again while fighting.
  click(a.p, confirm, cc.yes);
  click(b.p, confirm, cc.yes);
  assert.equal(MatchModule.startFight(session), false);
  assert.equal(Betting.escrow(session), false);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  assert.equal(session.escrow.size, 2);

  Combat.setRandomSource(() => 0);
  session.fight.cats[1].attack = 0;
  for (let i = 0; i < 40 && session.phase === "fight"; i++) core.TaskManager.process();
  assert.equal(session.phase, "ended");
  assert.equal(session.fight.result.winner, 0);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1100);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  const settled = session.settlement;
  assert.equal(Betting.settle(session, { draw: true }), settled);
  assert.equal(MatchModule.cancelSession(session, null, { notify: false }), false);
  assert.equal(Betting.refundAll(session), settled);
  // Logging out after settlement must not trigger a cancellation refund.
  serverGone(a);
  serverGone(b);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1100);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  Combat.setRandomSource(null);
});

test("server shutdown hook refunds open fights and closes the HUD silently", async (t) => {
  const a = actor(t, "ratpits-shutdown-a");
  const b = actor(t, "ratpits-shutdown-b");
  const session = await startFight(t, a, b);
  PM.emitServerShutdown({});
  assert.equal(session.phase, "ended");
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(a.messages.includes(Common.MESSAGES.challengeCancelled), false);
  assert.equal(b.messages.includes(Common.MESSAGES.challengeCancelled), false);
  assert.equal(a.packets.walkables.at(-1)[0], -1);
  assert.equal(b.packets.walkables.at(-1)[0], -1);
  assert.equal(MatchModule.sessionOf(a.p), null);
  // A second shutdown hook must not pay anything again.
  PM.emitServerShutdown({});
  assert.equal(session.phase, "ended");
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(b.messages.filter((line) => line === Common.MESSAGES.challengeCancelled).length, 0);
});

test("player death mid-fight forfeits to the opponent and settles the pot once", async (t) => {
  const a = actor(t, "ratpits-deathfight-a");
  const b = actor(t, "ratpits-deathfight-b");
  const session = await startFight(t, a, b);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);

  PM.emitPlayerDeath({ player: a.p, killer: null, itemsLost: false, handled: false });
  assert.equal(session.phase, "ended");
  assert.equal(session.settled, true);
  assert.equal(session.escrow.size, 0);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900, "the dead player forfeits the stake");
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1100, "the opponent takes the pot");
  assert.equal(session.settlement.payouts.get(a.p), 0);
  assert.equal(session.settlement.payouts.get(b.p), 200);
  assert.equal(session.fight.result.winner, 1);
  assert.equal(session.fight.result.reason, "player left");
  assert.deepEqual(b.packets.jingles.map(([id]) => id), [Common.JINGLE_WIN]);
  assert.equal(currentDialogue(b)?.getText?.(), Common.MESSAGES.victory(200));
  assert.equal(b.messages.includes(Common.MESSAGES.challengeCancelled), false);
  assert.equal(Rewards._test.boards.has(a.p), false);
  assert.equal(Rewards._test.boards.has(b.p), true, "the opponent sees the result HUD");
  assert.equal(MatchModule.sessionOf(a.p), null);
  assert.equal(MatchModule.sessionOf(b.p), null);

  PM.emitPlayerDeath({ player: a.p, killer: null, itemsLost: false, handled: false });
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1100);
});

test("player death during betting cancels without taking coins and tells the opponent once", async (t) => {
  const a = actor(t, "ratpits-deathbet-a");
  const b = actor(t, "ratpits-deathbet-b");
  const session = await startBetting(t, a, b);

  PM.emitPlayerDeath({ player: a.p, killer: null, itemsLost: false, handled: false });
  assert.equal(session.phase, "ended");
  assert.equal(session.escrowed, false);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(a.p.getInterfaceId(), -1);
  assert.equal(b.p.getInterfaceId(), -1);
  assert.equal(b.messages.filter((line) => line === Common.MESSAGES.challengeCancelled).length, 1);
  assert.equal(a.messages.includes(Common.MESSAGES.challengeCancelled), false);
  assert.equal(MatchModule.sessionOf(a.p), null);
  assert.equal(MatchModule.sessionOf(b.p), null);
});

test("logout during betting notifies the opponent even without an interface close first", async (t) => {
  const a = actor(t, "ratpits-logoutnotify-a");
  const b = actor(t, "ratpits-logoutnotify-b");
  const session = await startBetting(t, a, b);
  assert.notEqual(a.p.getInterfaceId(), -1);

  PM.emitPlayerLogout({ player: a.p, username: a.p.getUsername() });
  assert.equal(session.phase, "ended");
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(a.p.getInterfaceId(), -1);
  assert.equal(b.p.getInterfaceId(), -1);
  assert.equal(b.messages.filter((line) => line === Common.MESSAGES.challengeCancelled).length, 1);
  assert.equal(a.messages.includes(Common.MESSAGES.challengeCancelled), false);
  assert.equal(MatchModule.sessionOf(a.p), null);
  assert.equal(MatchModule.sessionOf(b.p), null);

  PM.emitPlayerLogout({ player: a.p, username: a.p.getUsername() });
  assert.equal(b.messages.filter((line) => line === Common.MESSAGES.challengeCancelled).length, 1);
});


