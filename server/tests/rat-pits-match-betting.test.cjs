// Run after `yarn build`: node --test tests/rat-pits-match-betting.test.cjs
//
// Rat Pits section 2: the 100-20,000 wager screen (interface 279), its confirmation
// screen (280), escrow/payout, and the match simulation (target kills, death/flee,
// two-minute timer, cat loss/growth).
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
const RatPits = require("../plugins/minigames/RatPits.plugin");
const Betting = require("../plugins/minigames/ratpits/Betting.RatPits");
const Combat = require("../plugins/minigames/ratpits/Combat.RatPits");
const MatchModule = require("../plugins/minigames/ratpits/Match.RatPits");

let core;
let nextIndex = 9000;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  Common.init(PM.createApi("RatPitsMatchTest"));
});
after(() => {
  Combat.setRandomSource(null);
  PM.emitServerShutdown({});
});

function actor(t, name, { x = 2650, y = 9640, z = 0, stage = 7, coins = 1000, cat = 5591, amulet = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(nextIndex++);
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
  const packets = { strings: [], interfaces: [], removals: [], jingles: [] };
  for (const [name, bucket] of [["sendInterface", "interfaces"], ["sendInterfaceRemoval", "removals"], ["sendJingle", "jingles"]]) {
    const original = p.getPacketSender()[name].bind(p.getPacketSender());
    t.mock.method(p.getPacketSender(), name, (...args) => {
      packets[bucket].push(args);
      return original(...args);
    });
  }
  const sendString = p.getPacketSender().sendString.bind(p.getPacketSender());
  t.mock.method(p.getPacketSender(), "sendString", (text, id, ...rest) => {
    packets.strings.push([id, text]);
    return sendString(text, id, ...rest);
  });
  if (coins > 0) p.getInventory().adds(core.ItemIdentifiers.COINS, coins);
  QuestRuntime.questNamed("Ratcatchers").setStage(p, stage);
  if (amulet) p.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.CATSPEAK_AMULET));
  const follower = core.NPC.create(cat, p.getLocation().clone().add(1, 0));
  follower.setPet(true);
  follower.setOwner(p);
  core.World.getNpcs().add(follower);
  p.setAttribute("pets:current", follower);
  t.after(() => {
    core.World.getNpcs().remove(follower);
    const current = p.getAttribute("pets:current");
    if (current) core.World.getNpcs().remove(current);
    core.World.getRemoveNPCQueue().length = 0;
    core.World.getAddNPCQueue().length = 0;
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    if (p.getArea()) p.getArea().leave(p, true);
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
  });
  const f = { p, c, messages, packets };
  return f;
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

async function choose(f, oneBased) {
  await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: oneBased });
}

function option(player, target) {
  return PM.emitPlayerOption({ player, target, option: Common.CHALLENGE_OPTION_SLOT, handled: false });
}

function click(player, group, child) {
  return PM.emitInterfaceActionClick({
    player,
    buttonId: (group << 16) | child,
    action: 1,
    groupId: group,
    childId: child,
    opId: 1,
    handled: false,
  });
}

function lastString(f, uid) {
  const found = f.packets.strings.filter(([id]) => id === uid);
  return found.at(-1)?.[1];
}

/** Opens the betting screen for a pair through the real Challenge option and accept prompt. */
async function challengePair(t, a, b) {
  assert.equal(option(a.p, b.p), true);
  assert.ok(core.MultiChatboxPrompt.getPending(b.p), "challenge prompt opens");
  await choose(b, 1);
  const session = MatchModule._test.sessions.get(a.p);
  assert.ok(session, "betting session created");
  return session;
}

function ids() {
  return Common.cacheIds();
}

test("cat tactic stats follow the documented direction and hit chances are the OSRS accuracy formula", () => {
  const base = Combat.statsFor("cat", Common.STRATEGIES.none);
  assert.deepEqual(base, { maxHitpoints: 6, attack: 4, strength: 3, defence: 0, maxHit: 1 });
  const cautious = Combat.statsFor("cat", Common.STRATEGIES.cautious);
  assert.ok(cautious.attack < base.attack && cautious.strength < base.strength);
  assert.ok(cautious.defence > base.defence && cautious.maxHitpoints > base.maxHitpoints);
  const steady = Combat.statsFor("cat", Common.STRATEGIES.steady);
  assert.ok(cautious.attack < steady.attack && steady.attack < base.attack);
  assert.ok(base.defence < steady.defence && steady.defence < cautious.defence);
  const aggressive = Combat.statsFor("cat", Common.STRATEGIES.aggressive);
  assert.ok(aggressive.attack > base.attack && aggressive.strength > base.strength);
  assert.ok(aggressive.maxHitpoints < base.maxHitpoints);
  const berserk = Combat.statsFor("cat", Common.STRATEGIES.berserk);
  assert.ok(berserk.attack > aggressive.attack && berserk.strength > aggressive.strength);
  assert.ok(berserk.maxHitpoints < aggressive.maxHitpoints);
  // Wily base attack 12/strength 8/defence 2/max hit 2; aggressive lowers defence.
  const wilyBase = Combat.statsFor("wily", Common.STRATEGIES.none);
  assert.deepEqual(wilyBase, { maxHitpoints: 12, attack: 12, strength: 8, defence: 2, maxHit: 2 });
  assert.ok(Combat.statsFor("wily", Common.STRATEGIES.aggressive).defence < wilyBase.defence);
  assert.ok(Combat.statsFor("wily", Common.STRATEGIES.berserk).defence < Combat.statsFor("wily", Common.STRATEGIES.aggressive).defence);

  assert.ok(Math.abs(Combat.hitChance(4, 1) - (1 - 3 / 10)) < 1e-9);
  assert.ok(Math.abs(Combat.hitChance(1, 4) - (1 / 10)) < 1e-9);
  assert.equal(Combat.hitChance(0, 4), 0);
});

test("the match simulation ends on target kills, death, flee and the 200-tick timer with correct winners", (t) => {
  const pit = Common.pitByKey("ardougne");

  // Always miss: no kills, both cats survive, timer draw.
  Combat.setRandomSource(() => 0.999999);
  let fight = Combat.createFight(pit, [
    { stage: "kitten", strategy: Common.STRATEGIES.none },
    { stage: "kitten", strategy: Common.STRATEGIES.none },
  ]);
  let tick;
  for (let i = 0; i < Common.MATCH_TICKS; i++) {
    tick = fight.step();
    if (tick.done) break;
  }
  assert.equal(tick.done, true);
  assert.equal(fight.ticks, Common.MATCH_TICKS);
  assert.equal(fight.result.draw, true);
  assert.equal(fight.result.reason, "time");
  assert.deepEqual(fight.result.scores, [0, 0]);

  // A kill on the timer only (target unreachable) gives the time winner.
  fight = Combat.createFight({ ...pit, targetKills: 99 }, [
    { stage: "kitten", strategy: Common.STRATEGIES.none },
    { stage: "kitten", strategy: Common.STRATEGIES.none },
  ]);
  fight.cats[0].kills = 1;
  for (let i = 0; i < Common.MATCH_TICKS; i++) tick = fight.step();
  assert.equal(tick.done, true);
  assert.equal(fight.result.winner, 0);
  assert.equal(fight.result.reason, "time");

  // Always hit: someone reaches the five-kill target quickly.
  Combat.setRandomSource(() => 0);
  fight = Combat.createFight(pit, [
    { stage: "kitten", strategy: Common.STRATEGIES.none },
    { stage: "kitten", strategy: Common.STRATEGIES.none },
  ]);
  for (let i = 0; i < 30; i++) {
    tick = fight.step();
    if (tick.done) break;
  }
  assert.equal(tick.done, true);
  assert.equal(fight.result.reason, "both reached target");
  assert.equal(fight.result.draw, true);
  assert.deepEqual(fight.result.scores, [5, 5]);
  assert.ok(fight.ticks <= 15);

  // One cat dies with an all-in tactic; one flees with a cautious tactic.
  fight = Combat.createFight(pit, [
    { stage: "cat", strategy: Common.STRATEGIES.cautious },
    { stage: "cat", strategy: Common.STRATEGIES.aggressive },
  ]);
  Combat.setRandomSource(() => 0);
  fight.cats[0].hp = 1;
  for (let i = 0; i < 8; i++) tick = fight.step();
  assert.equal(tick.done, true);
  assert.equal(fight.result.winner, 1);
  assert.equal(fight.result.reason, "cat fled");
  assert.equal(fight.result.outcomes[0], "fled");
  assert.equal(fight.result.cats[0].hp, 1);

  fight = Combat.createFight(pit, [
    { stage: "cat", strategy: Common.STRATEGIES.aggressive },
    { stage: "cat", strategy: Common.STRATEGIES.aggressive },
  ]);
  Combat.setRandomSource(() => 0);
  fight.cats[0].hp = 1;
  for (let i = 0; i < 8; i++) tick = fight.step();
  assert.equal(tick.done, true);
  assert.equal(fight.result.winner, 1);
  assert.equal(fight.result.reason, "cat died");
  assert.equal(fight.result.outcomes[0], "died");
  assert.equal(fight.result.cats[0].hp, 0);
  Combat.setRandomSource(null);
});

test("betting screen 279 steps by 100, enforces matching bets and goes through confirm 280", async (t) => {
  const a = actor(t, "ratpits-bet-a", { coins: 250 });
  const b = actor(t, "ratpits-bet-b", { coins: 250 });
  const session = await challengePair(t, a, b);
  const { betting, confirm, bettingComponents: bc, confirmComponents: cc } = ids();

  assert.equal(session.phase, "betting");
  assert.equal(a.p.getInterfaceId(), betting);
  assert.equal(b.p.getInterfaceId(), betting);
  assert.equal(session.bets.get(a.p), 100);
  assert.equal(session.bets.get(b.p), 100);
  assert.equal(lastString(a, Common.uid(betting, bc.p1Name)), "ratpits-bet-a's cat");
  assert.equal(lastString(a, Common.uid(betting, bc.p2Name)), "ratpits-bet-b's cat");
  assert.equal(lastString(a, Common.uid(betting, bc.p1Bet)), "100");
  assert.equal(lastString(a, Common.uid(betting, bc.p2Bet)), "100");

  // Up and down by 100; capped by the 250 coins carried (200) and the 100 minimum.
  click(a.p, betting, bc.betInc);
  assert.equal(session.bets.get(a.p), 200);
  // Each screen shows its own cat's wager in p1 and the opponent's in p2.
  assert.equal(lastString(a, Common.uid(betting, bc.p1Bet)), "200");
  assert.equal(lastString(a, Common.uid(betting, bc.p2Bet)), "100");
  assert.equal(lastString(b, Common.uid(betting, bc.p1Bet)), "100");
  assert.equal(lastString(b, Common.uid(betting, bc.p2Bet)), "200");
  click(a.p, betting, bc.betInc);
  assert.equal(session.bets.get(a.p), 200, "cannot stake more than the coins carried");
  click(a.p, betting, bc.betDec);
  assert.equal(session.bets.get(a.p), 100);
  click(a.p, betting, bc.betDec);
  assert.equal(session.bets.get(a.p), 100, "wager never drops below 100");

  // Unequal wagers cannot be accepted.
  click(a.p, betting, bc.betInc);
  a.messages.length = 0;
  click(a.p, betting, bc.accept);
  assert.equal(a.p.getInterfaceId(), betting);
  assert.equal(a.messages.at(-1), Common.MESSAGES.betsMustMatch);
  click(b.p, betting, bc.betInc);

  // Accept opens the confirmation screen with the amount; "No" returns to 279.
  click(a.p, betting, bc.accept);
  assert.equal(a.p.getInterfaceId(), confirm);
  assert.equal(lastString(a, Common.uid(confirm, cc.amount)), "Do you really want to bet 200!");
  click(a.p, confirm, cc.no);
  assert.equal(a.p.getInterfaceId(), betting);
  assert.equal(session.confirmed.has(a.p), false);

  // First confirmation returns to the wager screen while waiting; only two confirmations fight.
  click(a.p, betting, bc.accept);
  click(a.p, confirm, cc.yes);
  assert.equal(session.phase, "betting");
  assert.equal(a.p.getInterfaceId(), betting);
  assert.equal(session.confirmed.has(a.p), true);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 250, "no coins are taken before both confirm");

  click(b.p, betting, bc.accept);
  assert.equal(b.p.getInterfaceId(), confirm);
  click(b.p, confirm, cc.yes);

  assert.equal(session.phase, "fight");
  assert.equal(session.escrowed, true);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 50);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 50);
  assert.equal(a.p.getInterfaceId(), -1);
  assert.equal(b.p.getInterfaceId(), -1);
  assert.deepEqual([...session.escrow.values()], [200, 200]);
  // Cancel/cleanup so the pending fight task does not tick in another test.
  MatchModule.cancelSession(session, null, { notify: false });
});

test("a confirmed bet is escrowed once and settles to the winner or refunds a draw", async (t) => {
  const a = actor(t, "ratpits-pay-a", { coins: 1000 });
  const b = actor(t, "ratpits-pay-b", { coins: 1000 });
  const session = await challengePair(t, a, b);
  const { betting, bettingComponents: bc } = ids();
  click(a.p, betting, bc.accept);
  click(a.p, ids().confirm, ids().confirmComponents.yes);
  click(b.p, betting, bc.accept);
  click(b.p, ids().confirm, ids().confirmComponents.yes);
  assert.equal(session.phase, "fight");
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  const once = Betting.settle(session, { draw: false, winner: 0 });
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1100);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  assert.equal(once.payouts.get(a.p), 200);
  const twice = Betting.settle(session, { draw: false, winner: 1 });
  assert.equal(twice, once, "settlement is exactly-once");
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1100);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  MatchModule.cancelSession(session, null, { notify: false });

  const c = actor(t, "ratpits-draw-c", { coins: 1000 });
  const d = actor(t, "ratpits-draw-d", { coins: 1000 });
  const drawSession = await challengePair(t, c, d);
  click(c.p, betting, bc.accept);
  click(c.p, ids().confirm, ids().confirmComponents.yes);
  click(d.p, betting, bc.accept);
  click(d.p, ids().confirm, ids().confirmComponents.yes);
  assert.equal(drawSession.phase, "fight");
  const settled = Betting.settle(drawSession, { draw: true, winner: null });
  assert.equal(settled.draw, true);
  assert.equal(c.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  assert.equal(d.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1000);
  MatchModule.cancelSession(drawSession, null, { notify: false });
});

test("a save during the match has the player's own bet, and each coin once after it", async (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const COINS = core.ItemIdentifiers.COINS;
  const savedCoins = (f) => PlayerSave.fromPlayer(f.p).getInventory().reduce((sum, item) => sum + (item.getId() === COINS ? item.getAmount() : 0), 0);
  const a = actor(t, "ratpits-save-a", { coins: 1000 });
  const b = actor(t, "ratpits-save-b", { coins: 100 });
  const session = await challengePair(t, a, b);
  const { betting, confirm, bettingComponents: bc, confirmComponents: cc } = ids();
  assert.deepEqual([savedCoins(a), savedCoins(b)], [1000, 100], "while betting");
  for (const f of [a, b]) {
    click(f.p, betting, bc.accept);
    click(f.p, confirm, cc.yes);
  }
  assert.equal(session.phase, "fight");
  assert.equal(b.p.getInventory().getAmount(COINS), 0);
  assert.deepEqual([savedCoins(a), savedCoins(b)], [1000, 100], "during the match");
  Betting.settle(session, { winner: 0 });
  assert.deepEqual([savedCoins(a), savedCoins(b)], [1100, 0], "after it");
  MatchModule.cancelSession(session, null, { notify: false });
  assert.deepEqual([savedCoins(a), savedCoins(b)], [1100, 0]);
});

test("a full Ardougne match pays the pot, grows both cats, and dead cats are permanently lost", async (t) => {
  const a = actor(t, "ratpits-win-a", { coins: 1000 });
  const b = actor(t, "ratpits-win-b", { coins: 1000 });
  const session = await challengePair(t, a, b);
  const { betting, confirm, bettingComponents: bc, confirmComponents: cc } = ids();
  click(a.p, betting, bc.accept);
  click(a.p, confirm, cc.yes);
  click(b.p, betting, bc.accept);
  click(b.p, confirm, cc.yes);
  assert.equal(session.phase, "fight");

  // B's cat never hits; A's kitten reaches the five kills first.
  Combat.setRandomSource(() => 0);
  session.fight.cats[1].attack = 0;
  for (let i = 0; i < 40 && session.phase === "fight"; i++) core.TaskManager.process();
  assert.equal(session.phase, "ended");
  assert.equal(session.fight.result.winner, 0);
  assert.equal(session.fight.result.reason, "target");
  assert.deepEqual(session.fight.result.scores, [5, 0]);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1100);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  // Winner gets 15 minutes (10 growth ticks at 90s), loser half (5).
  assert.equal(a.p.getAttribute("pets:cat")?.growth, 10);
  assert.equal(b.p.getAttribute("pets:cat")?.growth, 5);
  assert.equal(MatchModule.sessionOf(a.p), null);
  assert.equal(MatchModule.sessionOf(b.p), null);
  assert.equal(a.p.getAttribute("pets:current")?.isRegistered?.(), true);
  assert.equal(b.p.getAttribute("pets:current")?.isRegistered?.(), true);
  Combat.setRandomSource(null);

  // Now force B's cat to die: the follower is removed and the cat cannot be grown.
  const c = actor(t, "ratpits-die-c", { coins: 500 });
  const d = actor(t, "ratpits-die-d", { coins: 500 });
  const deathSession = await challengePair(t, c, d);
  click(c.p, betting, bc.accept);
  click(c.p, confirm, cc.yes);
  click(d.p, betting, bc.accept);
  click(d.p, confirm, cc.yes);
  assert.equal(deathSession.phase, "fight");
  Combat.setRandomSource(() => 0);
  deathSession.fight.cats[0].attack = 0;
  deathSession.fight.cats[0].hp = 1;
  for (let i = 0; i < 40 && deathSession.phase === "fight"; i++) core.TaskManager.process();
  assert.equal(deathSession.phase, "ended");
  assert.equal(deathSession.fight.result.winner, 1);
  assert.equal(deathSession.fight.result.reason, "cat died");
  assert.equal(deathSession.lostCats.has(c.p), true);
  assert.equal(c.p.getAttribute("pets:current"), null);
  assert.equal(c.p.getAttribute("pets:cat"), null);
  assert.ok(c.messages.includes(Common.MESSAGES.catPassedAway));
  assert.equal(c.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 400);
  assert.equal(d.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 600);
  const deathCat = { player: c.p, cat: null };
  PM.emitCustomEvent("pets:rat-pits-cat", deathCat);
  assert.equal(deathCat.cat, null);
  Combat.setRandomSource(null);
});

test("a cautious cat flees at low health and survives while its owner loses the wager", (t) => {
  const a = actor(t, "ratpits-flee-a", { coins: 500, amulet: true });
  const b = actor(t, "ratpits-flee-b", { coins: 500 });
  const pit = Common.pitByKey("ardougne");
  const started = MatchModule.startSession({
    pit,
    players: [a.p, b.p],
    strategies: new Map([[a.p, Common.STRATEGIES.cautious], [b.p, Common.STRATEGIES.none]]),
    cats: new Map([[a.p, Common.followerCat(a.p)], [b.p, Common.followerCat(b.p)]]),
  });
  assert.equal(started, true);
  const session = MatchModule.sessionOf(a.p);
  assert.ok(session);
  assert.equal(MatchModule.startFight(session), true);
  Combat.setRandomSource(() => 0);
  session.fight.cats[0].attack = 0;
  session.fight.cats[0].hp = 1;
  for (let i = 0; i < 40 && session.phase === "fight"; i++) core.TaskManager.process();
  assert.equal(session.phase, "ended");
  assert.equal(session.fight.result.winner, 1);
  assert.equal(session.fight.result.reason, "cat fled");
  assert.equal(session.fight.result.outcomes[0], "fled");
  const follower = a.p.getAttribute("pets:current");
  assert.equal(follower?.isRegistered?.(), true);
  assert.equal(a.messages.includes(Common.MESSAGES.catPassedAway), false);
  // A's cat survives and gets the loser's half growth (7.5 min = 5 ticks); B gets 10.
  assert.equal(a.p.getAttribute("pets:cat")?.growth, 5);
  assert.equal(b.p.getAttribute("pets:cat")?.growth, 10);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 400);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 600);
  Combat.setRandomSource(null);
});

test("closing the wager screen or declining cancels the session without charging", async (t) => {
  const a = actor(t, "ratpits-close-a", { coins: 500 });
  const b = actor(t, "ratpits-close-b", { coins: 500 });
  const session = await challengePair(t, a, b);
  a.p.getPacketSender().sendInterfaceRemoval();
  assert.equal(session.phase, "ended");
  assert.equal(b.p.getInterfaceId(), -1);
  assert.ok(b.messages.includes(Common.MESSAGES.challengeCancelled));
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 500);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 500);
  assert.equal(MatchModule.sessionOf(a.p), null);

  const c = actor(t, "ratpits-decline2-c", { coins: 500 });
  const d = actor(t, "ratpits-decline2-d", { coins: 500 });
  const declined = await challengePair(t, c, d);
  const { betting, bettingComponents: bc } = ids();
  click(d.p, betting, bc.decline);
  assert.equal(declined.phase, "ended");
  assert.equal(c.p.getInterfaceId(), -1);
  assert.ok(c.messages.includes(Common.MESSAGES.challengeCancelled));
  assert.equal(c.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 500);
  assert.equal(d.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 500);
});


test("the match itself announces kills and results with jingles when no feedback listener handles them", async (t) => {
  const a = actor(t, "ratpits-fallback-a", { coins: 1000 });
  const b = actor(t, "ratpits-fallback-b", { coins: 1000 });
  const session = await challengePair(t, a, b);
  const { betting, confirm, bettingComponents: bc, confirmComponents: cc } = ids();
  click(a.p, betting, bc.accept);
  click(a.p, confirm, cc.yes);
  click(b.p, betting, bc.accept);
  click(b.p, confirm, cc.yes);
  assert.equal(session.phase, "fight");

  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, payload) => {
    if (name === "ratpits:kill" || name === "ratpits:match-ended") return;
    return emit(name, payload);
  });
  Combat.setRandomSource(() => 0);
  session.fight.cats[1].attack = 0;
  for (let i = 0; i < 40 && session.phase === "fight"; i++) core.TaskManager.process();
  assert.equal(session.phase, "ended");
  assert.equal(session.fight.result.winner, 0);
  assert.ok(a.messages.includes(Common.MESSAGES.yourCatScores));
  assert.ok(b.messages.includes(Common.MESSAGES.opponentCatScores));
  assert.ok(a.messages.includes(Common.MESSAGES.victory(200)));
  assert.ok(b.messages.includes(Common.MESSAGES.loss(100)));
  assert.deepEqual(a.packets.jingles.map(([id]) => id), [Common.JINGLE_WIN]);
  assert.deepEqual(b.packets.jingles.map(([id]) => id), [Common.JINGLE_LOSS]);
  Combat.setRandomSource(null);
});

test("a full inventory drops the winner's pot on the ground instead of losing it", async (t) => {
  const a = actor(t, "ratpits-fullinv-a", { coins: 100 });
  const b = actor(t, "ratpits-fullinv-b", { coins: 100 });
  const session = await challengePair(t, a, b);
  const { betting, confirm, bettingComponents: bc, confirmComponents: cc } = ids();
  click(a.p, betting, bc.accept);
  click(a.p, confirm, cc.yes);
  click(b.p, betting, bc.accept);
  click(b.p, confirm, cc.yes);
  assert.equal(session.phase, "fight");
  for (let slot = 0; slot < 28; slot++) a.p.getInventory().setItem(slot, new core.Item(core.ItemIdentifiers.BONES, 1));
  const cleanup = () => {
    for (const item of [...core.World.getItems()]) {
      if ((item.getOwner?.() === a.p.getUsername() || item.getOwner?.() === b.p.getUsername())
          && core.World.getItems().includes(item)) core.ItemOnGroundManager.deregister(item);
    }
  };
  t.after(cleanup);
  Combat.setRandomSource(() => 0);
  session.fight.cats[1].attack = 0;
  for (let i = 0; i < 40 && session.phase === "fight"; i++) core.TaskManager.process();
  assert.equal(session.phase, "ended");
  assert.equal(session.fight.result.winner, 0);
  assert.equal(session.settlement.payouts.get(a.p), 200);
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 0, "inventory was full");
  const drops = core.World.getItems().filter((item) => item.getOwner?.() === a.p.getUsername()
    && item.getItem().getId() === core.ItemIdentifiers.COINS);
  assert.equal(drops.length, 1);
  assert.equal(drops[0].getItem().getAmount(), 200);
  assert.ok(drops[0].getPosition().equals(a.p.getLocation()));
  cleanup();
  Combat.setRandomSource(null);
});

test("leaving mid-fight forfeits the leaver's stake to the opponent", async (t) => {
  const a = actor(t, "ratpits-forfeit-a", { coins: 1000 });
  const b = actor(t, "ratpits-forfeit-b", { coins: 1000 });
  const session = await challengePair(t, a, b);
  const { betting, confirm, bettingComponents: bc, confirmComponents: cc } = ids();
  click(a.p, betting, bc.accept);
  click(a.p, confirm, cc.yes);
  click(b.p, betting, bc.accept);
  click(b.p, confirm, cc.yes);
  assert.equal(session.phase, "fight");
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);

  a.p.setRegistered(false);
  PM.emitPlayerLogout({ player: a.p, username: a.p.getUsername() });
  assert.equal(session.phase, "ended");
  assert.equal(session.fight.result.winner, 1);
  assert.equal(session.fight.result.reason, "player left");
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1100);
  assert.equal(session.settlement.payouts.get(b.p), 200);
  a.p.setRegistered(true);
});

test("both owners leave in the same tick with full inventories: the pot waits for the winner's next login", async (t) => {
  const fs = ["a", "b"].map((side) => actor(t, `ratpits-both-${side}`, { coins: 100 }));
  const [a, b] = fs;
  const session = await challengePair(t, a, b);
  const { betting, confirm, bettingComponents: bc, confirmComponents: cc } = ids();
  for (const f of fs) { click(f.p, betting, bc.accept); click(f.p, confirm, cc.yes); }
  assert.equal(session.phase, "fight");
  const queue = core.World.getRemovePlayerQueue();
  t.after(() => { for (const f of fs) if (queue.includes(f.p)) queue.splice(queue.indexOf(f.p), 1); });
  for (const f of fs) {
    for (let slot = 0; slot < 28; slot++) f.p.getInventory().setItem(slot, new core.Item(core.ItemIdentifiers.BONES, 1));
    queue.push(f.p);
  }
  PM.emitPlayerDisconnect({ player: b.p, username: b.p.getUsername(), source: "removed" });
  assert.equal(session.phase, "ended");
  assert.deepEqual(a.p.getAttribute("inventory:window-items"), [{ id: core.ItemIdentifiers.COINS, amount: 200, meta: null }]);
  assert.equal(b.p.getAttribute("inventory:window-items") ?? null, null);
  assert.equal(core.ItemOnGroundManager.ownedBy(a.p.getUsername()).length, 0);
});

test("a follower that grows into a new NPC in place keeps fighting for its owner", async (t) => {
  const a = actor(t, "ratpits-growswap-a", { coins: 1000 });
  const b = actor(t, "ratpits-growswap-b", { coins: 1000 });
  const session = await challengePair(t, a, b);
  const { betting, confirm, bettingComponents: bc, confirmComponents: cc } = ids();
  click(a.p, betting, bc.accept);
  click(a.p, confirm, cc.yes);
  click(b.p, betting, bc.accept);
  click(b.p, confirm, cc.yes);
  assert.equal(session.phase, "fight");
  const original = a.p.getAttribute("pets:current");
  assert.equal(original.getId(), 5591);

  const growth = { player: a.p, minutes: 180, advanced: false };
  PM.emitCustomEvent("pets:rat-pits-advance-growth", growth);
  assert.equal(growth.advanced, true);
  const replacement = a.p.getAttribute("pets:current");
  assert.notEqual(replacement, original);
  assert.equal(replacement.getId(), 1619);

  Combat.setRandomSource(() => 0);
  session.fight.cats[1].attack = 0;
  for (let i = 0; i < 40 && session.phase === "fight"; i++) core.TaskManager.process();
  assert.equal(session.phase, "ended");
  assert.equal(session.fight.result.winner, 0);
  assert.equal(session.fight.result.reason, "target");
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 1100);
  assert.equal(b.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  Combat.setRandomSource(null);
});

test("Rat Pits custody: cancellation leaves an identical replacement invite alone", (t) => {
  const a = actor(t, "rp-owner-a"), b = actor(t, "rp-owner-b");
  option(a.p, b.p);
  const prompt = core.MultiChatboxPrompt;
  assert.ok(prompt.getPending(b.p));
  prompt.showPrompt("Other", b.p, Common.MESSAGES.challengePrompt, ["Yes", () => {}, "No", () => {}]);
  RatPits._test.Challenge.cancelFor(a.p);
  assert.deepEqual(prompt.getPending(b.p)?.options, ["Yes", "No"]);
});

test("Rat Pits custody: an interrupted invite cannot close a newer main window", async (t) => {
  const a = actor(t, "rp-window-a"), b = actor(t, "rp-window-b");
  option(a.p, b.p);
  b.p.getPacketSender().sendInterface(12);
  await choose(b, 1);
  assert.equal(b.p.getInterfaceId(), 12);
  assert.ok(!MatchModule.sessionOf(a.p));
  assert.ok(!RatPits._test.Challenge.pendingFor(b.p));
});

test("Rat Pits custody: a released movement hold retires a challenge", async (t) => {
  const a = actor(t, "rp-hold-a"), b = actor(t, "rp-hold-b");
  option(a.p, b.p);
  a.p.getMovementQueue().setBlockMovement(true).setBlockMovement(false);
  await choose(b, 1);
  assert.ok(!MatchModule.sessionOf(a.p));
});

test("Rat Pits custody: a replacement coin stack cannot pay an earlier confirmation", async (t) => {
  const a = actor(t, "rp-coins-a"), b = actor(t, "rp-coins-b");
  const session = await challengePair(t, a, b);
  const { betting, confirm, bettingComponents: bc, confirmComponents: cc } = ids();
  click(a.p, betting, bc.accept);
  click(a.p, confirm, cc.yes);
  click(b.p, betting, bc.accept);
  const bag = a.p.getInventory(), coins = core.ItemIdentifiers.COINS;
  const slot = bag.getSlotForItemId(coins);
  bag.set(slot, bag.get(slot).clone());
  click(b.p, confirm, cc.yes);
  assert.equal(session.phase, "ended");
  assert.deepEqual([a, b].map(f => f.p.getInventory().getAmount(coins)), [1000, 1000]);
});

test("Rat Pits custody: invalid stakes cannot reach escrow", async (t) => {
  const a = actor(t, "rp-bad-a"), b = actor(t, "rp-bad-b");
  const session = await challengePair(t, a, b);
  for (const amount of [0, -100, 100.5, NaN, Infinity, 2 ** 32 + 100, "100", 101]) {
    for (const player of session.players) session.bets.set(player, amount);
    assert.equal(Betting.escrow(session), false, String(amount));
  }
  assert.deepEqual([a, b].map(f => f.p.getInventory().getAmount(core.ItemIdentifiers.COINS)), [1000, 1000]);
});

test("Rat Pits custody: stale and inconsistent wager buttons do nothing", async (t) => {
  const a = actor(t, "rp-click-a"), b = actor(t, "rp-click-b");
  const session = await challengePair(t, a, b);
  const { betting, bettingComponents: bc } = ids();
  const press = { player: a.p, buttonId: bc.betInc, groupId: betting, childId: bc.betInc & 0xffff, action: 1 };
  const old = a.p.getPacketSender().getSubInterfaceAt((161 << 16) | 16);
  for (const bad of [{ slot: 0 }, { slot: null }, { childId: 65535 }, { groupId: betting + 1 }, { opId: 2 }]) {
    Betting.handleClick({ ...press, ...bad });
    assert.equal(session.bets.get(a.p), 100);
  }
  Betting.handleClick({ ...press, slot: -1 });
  Betting.handleClick({ ...press, clickedMount: old });
  assert.equal(session.bets.get(a.p), 200);
});

test("Rat Pits custody: a replacement chat survives cancellation and keeps its busy flag", async (t) => {
  const a = actor(t, "rp-busy-a"), b = actor(t, "rp-busy-b");
  const session = await challengePair(t, a, b);
  const sender = b.p.getPacketSender();
  sender.sendChatboxInterface(229);
  sender.sendVarbit(12393, 1);
  core.TaskManager.process();
  assert.equal(session.phase, "ended");
  assert.equal(sender.getChatboxGroupId(), 229);
  assert.equal(sender.getVarbit(12393), 1);
});

test("Rat Pits custody: Play redraws a running score without reopening the wager", async (t) => {
  const a = actor(t, "rp-play-a"), b = actor(t, "rp-play-b");
  const session = await challengePair(t, a, b);
  assert.ok(MatchModule.startFight(session));
  const sender = a.p.getPacketSender();
  const open = t.mock.method(sender, "mountSubInterface");
  sender.forgetClosedSubInterfaces();
  a.p.getDialogueManager().refreshCurrent();
  PM.emitCustomEvent("gameframe:ready", { player: a.p });
  assert.equal(open.mock.calls.filter(call => call.arguments[1] === ids().scores).length, 1);
  assert.ok(!open.mock.calls.some(call => call.arguments[1] === ids().betting));
  assert.equal(a.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 900);
  MatchModule.cancelSession(session);
});

test("Rat Pits custody: Play retires a queued wager click and accepts the fresh one", async (t) => {
  const a = actor(t, "rp-replay-a"), b = actor(t, "rp-replay-b");
  const session = await challengePair(t, a, b);
  const { betting, bettingComponents: bc } = ids();
  const press = { type: "widget_action", widgetId: bc.betInc, groupId: betting,
    childId: bc.betInc & 0xffff, buttonNum: 1, slot: -1 };
  await a.c.dispatch([{ ...press }]);
  a.p.getPacketSender().forgetClosedSubInterfaces();
  a.p.getDialogueManager().refreshCurrent();
  PM.emitCustomEvent("gameframe:ready", { player: a.p });
  a.c.processTurnPackets();
  assert.equal(session.bets.get(a.p), 100);
  await send(a, { ...press });
  assert.equal(session.bets.get(a.p), 200);
});

test("Rat Pits custody: a queued tactic Continue leaves the next player's line alone", async (t) => {
  const a = actor(t, "rp-line-a", { amulet: true }), b = actor(t, "rp-line-b");
  option(a.p, b.p);
  const manager = a.p.getDialogueManager();
  assert.ok(manager.getCurrent() instanceof core.PlayerDialogue);
  await a.c.dispatch([{ type: "dialogue_continue", widgetId: 217 << 16, childIndex: -1 }]);
  const replacement = new core.PlayerDialogue(0, "Another conversation.");
  manager.startDialogues(new core.DialogueChainBuilder().add(replacement));
  a.c.processTurnPackets();
  assert.equal(manager.getCurrent(), replacement);
});

const CHAT = (162 << 16) | 568, MAIN = (161 << 16) | 16, HUD = (161 << 16) | 8, MENU = (219 << 16) | 1;
const menuClick = (more) => ({ type: "widget_action", widgetId: MENU, groupId: 219, childId: 1, buttonNum: 1, ...more });

async function next(f) {
  await send(f, { type: "dialogue_continue", widgetId: f.p.getPacketSender().getChatboxGroupId() << 16, childIndex: -1 });
}

/** Both of a player's lines, up to the tactic menu. */
async function toTactics(f) {
  await next(f);
  await next(f);
  assert.deepEqual(core.MultiChatboxPrompt.getPending(f.p)?.options, Common.STRATEGY_OPTIONS.map((entry) => entry.option));
}

for (const [screen, group] of [["wager", 279], ["confirmation", 280]]) {
  for (const after of ["closed", "bank", "same group"]) {
    test(`Rat Pits custody: a ${screen} window replaced (${after}) before the last Yes leaves no stale window id`, async (t) => {
      const a = actor(t, "rp-stale-a"), b = actor(t, "rp-stale-b");
      const session = await challengePair(t, a, b);
      const { betting, confirm, bettingComponents: bc, confirmComponents: cc } = ids();
      const sender = a.p.getPacketSender();
      click(a.p, betting, bc.accept);
      if (group === betting) click(a.p, confirm, cc.yes);
      click(b.p, betting, bc.accept);
      assert.equal(a.p.getInterfaceId(), group);
      await b.c.dispatch([{ type: "widget_action", widgetId: cc.yes, groupId: confirm, childId: cc.yes & 0xffff, buttonNum: 1 }]);
      if (after === "closed") sender.closeSubInterface(MAIN);
      else sender.sendSubInterface(MAIN, after === "bank" ? 12 : group, 0);
      const mount = sender.getSubInterfaceAt(MAIN);
      b.c.processTurnPackets();
      core.TaskManager.process();
      assert.equal(session.phase, "ended");
      assert.deepEqual([a, b].map((f) => f.p.getInventory().getAmount(core.ItemIdentifiers.COINS)), [1000, 1000]);
      assert.equal(sender.getSubInterfaceAt(MAIN), mount, "the newer window stays");
      assert.equal(a.p.getInterfaceId(), after === "same group" ? group : -1);
      if (after === "same group") sender.closeInterface(group);
      else if (mount) sender.closeSubInterfaceMount(mount);
      const again = await challengePair(t, a, b);
      assert.equal(a.p.getInterfaceId(), betting, "a new challenge opens");
      MatchModule.cancelSession(again);
    });
  }
}

for (const [route, reply] of [
  ["a resume", (n) => ({ type: "dialogue_continue", widgetId: MENU, childIndex: n })],
  ["a click by slot", (n) => menuClick({ slot: n })],
  ["the client's own click", (n) => menuClick({ slot: n, buttonNum: undefined, opId: 1 })],
  ["a click by button", (n) => menuClick({ buttonNum: n })],
]) {
  test(`Rat Pits custody: ${route} picks the same tactic for both players`, async (t) => {
    for (const [index, strategy] of Common.STRATEGY_OPTIONS.entries()) {
      const a = actor(t, `rp-tac-a${index}`, { amulet: true }), b = actor(t, `rp-tac-b${index}`, { amulet: true });
      option(a.p, b.p);
      await toTactics(a);
      await send(a, reply(index + 1));
      assert.equal(a.p.getDialogueManager().getCurrent()?.getText(), strategy.option);
      await next(a);
      await choose(b, 1);
      await toTactics(b);
      await send(b, reply(index + 1));
      await next(b);
      const session = MatchModule.sessionOf(a.p);
      assert.deepEqual([a, b].map((f) => session?.strategies.get(f.p)), [strategy, strategy]);
      MatchModule.cancelSession(session);
    }
  });
}

test("Rat Pits custody: Play redraws the tactic menu, and only the fresh reply answers it", async (t) => {
  const a = actor(t, "rp-menu-a", { amulet: true }), b = actor(t, "rp-menu-b");
  option(a.p, b.p);
  await toTactics(a);
  const sender = a.p.getPacketSender(), old = sender.getSubInterfaceAt(CHAT);
  await a.c.dispatch([menuClick({ slot: 4 })]);
  sender.forgetClosedSubInterfaces();
  a.p.getDialogueManager().refreshCurrent();
  PM.emitCustomEvent("gameframe:ready", { player: a.p });
  assert.notEqual(sender.getSubInterfaceAt(CHAT), old);
  a.c.processTurnPackets();
  assert.ok(core.MultiChatboxPrompt.getPending(a.p), "the queued reply was for the old menu");
  await send(a, menuClick({ slot: 2 }));
  assert.equal(a.p.getDialogueManager().getCurrent()?.getText(), Common.STRATEGY_OPTIONS[1].option);
  // An interruption before Play still counts after it.
  const c = actor(t, "rp-menu-c", { amulet: true });
  RatPits._test.Challenge.cancelFor(a.p);
  option(c.p, b.p);
  await toTactics(c);
  c.p.getMovementQueue().setBlockMovement(true).setBlockMovement(false);
  PM.emitCustomEvent("gameframe:ready", { player: c.p });
  await send(c, menuClick({ slot: 2 }));
  assert.equal(c.p.getPacketSender().getChatboxGroupId(), -1);
  assert.equal(RatPits._test.Challenge.isBusy(c.p), false);
});

test("Rat Pits custody: a reply that contradicts itself answers neither the invitation nor the tactic menu", async (t) => {
  const bad = [{ widgetId: (239 << 16) | 15 }, { widgetId: undefined }, { groupId: 239 }, { childId: 99 }, { slot: 1.5 }, { slot: null }, { slot: 0 },
    { slot: -1 }, { slot: 65535 }, { slot: "1" }, { slot: NaN }, { slot: undefined, buttonNum: 0 }, { slot: 1, buttonNum: 2 }, { opId: 3 }];
  const a = actor(t, "rp-odd-a", { amulet: true }), b = actor(t, "rp-odd-b");
  const refuse = async (f, stage) => {
    const pending = () => core.MultiChatboxPrompt.getPending(f.p);
    for (const fields of bad) {
      await send(f, menuClick({ slot: 1, ...fields }));
      assert.ok(pending(), `${stage} ${Object.entries(fields)}`);
    }
    for (const fields of [{ widgetId: MENU + 4 }, { childIndex: 0 }, { childIndex: 1.5 }, { childIndex: 9 }]) {
      await send(f, { type: "dialogue_continue", widgetId: MENU, childIndex: 1, ...fields });
      assert.ok(pending(), `${stage} ${Object.entries(fields)}`);
    }
    // Real side tabs are nobody's reply, and still work.
    const seen = [];
    const log = t.mock.method(PM, "emitInterfaceActionClick", (event) => { seen.push(event.buttonId); return true; });
    for (const [group, child] of [[239, 15], [161, 62]]) {
      await send(f, { type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1 });
    }
    log.mock.restore();
    assert.deepEqual(seen, [(239 << 16) | 15, (161 << 16) | 62]);
    assert.ok(pending(), stage);
  };
  option(a.p, b.p);
  await toTactics(a);
  await refuse(a, "tactic");
  await send(a, menuClick({ slot: 1 }));
  await next(a);
  await refuse(b, "invitation");
  assert.equal(MatchModule.sessionOf(b.p), null);
  await send(b, menuClick({ slot: 1 }));
  const session = MatchModule.sessionOf(b.p);
  assert.equal(session?.phase, "betting");
  MatchModule.cancelSession(session);
});

test("Rat Pits custody: the scoreboard closes its own overlay and never a newer one", async (t) => {
  const { encodeWidgetOpenSub, encodeWidgetCloseSub, encodeWidgetOpen } = require("../dist/net/protocol/ClientProtocol");
  const scores = ids().scores;
  const fight = async (name) => {
    const a = actor(t, `${name}-a`), b = actor(t, `${name}-b`);
    const session = await challengePair(t, a, b);
    const wire = [];
    const session_ = a.p.getSession(), original = session_.sendClientPacket.bind(session_);
    t.mock.method(session_, "sendClientPacket", (packet) => { wire.push(Buffer.from(packet).toString("hex")); return original(packet); });
    assert.ok(MatchModule.startFight(session));
    return { a, session, wire, sender: a.p.getPacketSender() };
  };
  const sent = (wire, packet) => wire.filter((hex) => hex === Buffer.from(packet).toString("hex")).length;

  const own = await fight("rp-hud1");
  assert.equal(sent(own.wire, encodeWidgetOpenSub(HUD, scores, 1)), 1);
  PM.emitCustomEvent("gameframe:ready", { player: own.a.p });
  assert.equal(sent(own.wire, encodeWidgetOpenSub(HUD, scores, 1)), 2);
  assert.equal(sent(own.wire, encodeWidgetCloseSub(HUD)), 0);
  MatchModule.cancelSession(own.session);
  assert.equal(sent(own.wire, encodeWidgetCloseSub(HUD)), 1);
  assert.equal(sent(own.wire, encodeWidgetOpen(-1, false)), 0, "a close is not an open of group 65535");
  assert.equal(own.sender.isSubInterfaceOpen(scores), false);

  for (const how of ["cancelled", "expired"]) {
    const taken = await fight(`rp-hud-${how}`);
    taken.sender.sendSubInterface(HUD, 444, 1);
    const mount = taken.sender.getSubInterfaceAt(HUD);
    PM.emitCustomEvent("gameframe:ready", { player: taken.a.p });
    assert.equal(taken.sender.getSubInterfaceAt(HUD), mount, "Play does not take the place back");
    if (how === "cancelled") MatchModule.cancelSession(taken.session);
    else {
      taken.session.fight.abandon([1], "player left");
      MatchModule.finishMatch(taken.session);
      for (let i = 0; i < RatPits._test.Rewards.RESULT_DISPLAY_TICKS; i++) core.TaskManager.process();
    }
    assert.equal(RatPits._test.Rewards._test.boards.has(taken.a.p), false);
    assert.equal(taken.sender.getSubInterfaceAt(HUD), mount);
    assert.equal(sent(taken.wire, encodeWidgetCloseSub(HUD)), 0);
  }
});

const ENDINGS = {
  cancellation: (f) => RatPits._test.Challenge.cancelFor(f.p),
  death: (f) => PM.emitPlayerDeath({ player: f.p }),
  "a server stop": () => PM.emitServerShutdown({}),
};
for (const [ending, end] of Object.entries(ENDINGS)) {
  test(`Rat Pits custody: ${ending} during a tactic talk leaves a chat mounted over it`, async (t) => {
    for (const [at, line] of [217, 231, 219].entries()) {
      for (const group of [193, 229, 231, 219]) {
        const a = actor(t, `rp-over-${line}-${group}`, { amulet: true }), b = actor(t, `rp-under-${line}-${group}`);
        option(a.p, b.p);
        for (let i = 0; i < at; i++) await next(a);
        const sender = a.p.getPacketSender();
        assert.equal(sender.getChatboxGroupId(), line);
        await a.c.dispatch([line === 219 ? menuClick({ slot: 1 }) : { type: "dialogue_continue", widgetId: line << 16, childIndex: -1 }]);
        sender.sendSubInterface(CHAT, group, 0);
        const mount = sender.getSubInterfaceAt(CHAT);
        a.c.processTurnPackets();
        assert.equal(sender.getSubInterfaceAt(CHAT), mount, `${line} reply, ${group}`);
        end(a);
        assert.equal(sender.getSubInterfaceAt(CHAT), mount, `${line} ${ending}, ${group}`);
        assert.equal(RatPits._test.Challenge.isBusy(a.p), false);
      }
    }
    // Displaced with no reply in between, and after a redraw.
    const a = actor(t, "rp-over-redraw", { amulet: true }), b = actor(t, "rp-under-redraw");
    option(a.p, b.p);
    const sender = a.p.getPacketSender();
    a.p.getDialogueManager().refreshCurrent();
    PM.emitCustomEvent("gameframe:ready", { player: a.p });
    sender.sendSubInterface(CHAT, 193, 0);
    const mount = sender.getSubInterfaceAt(CHAT);
    end(a);
    assert.equal(sender.getSubInterfaceAt(CHAT), mount);
    // An undisturbed talk does close.
    const c = actor(t, "rp-over-own", { amulet: true });
    option(c.p, b.p);
    c.p.getDialogueManager().refreshCurrent();
    end(c);
    assert.equal(c.p.getPacketSender().getSubInterfaceAt(CHAT), undefined);
  });
}

const SETTINGS = [(116 << 16) | 32, 134], STATS = [(387 << 16) | 1, 84];
const press = (f, uid) => send(f, { type: "widget_action", widgetId: uid, groupId: uid >>> 16, childId: uid & 0xffff, buttonNum: 1 });

async function openWindow(f, [uid, group]) {
  await press(f, uid);
  assert.equal(f.p.getInterfaceId(), group);
}

for (const amulet of [false, true]) {
  test(`Rat Pits custody: All Settings open on both players does not stop a challenge${amulet ? " or its tactics" : ""}`, async (t) => {
    const a = actor(t, "rp-set-a", { amulet }), b = actor(t, "rp-set-b", { amulet });
    await openWindow(a, SETTINGS);
    await openWindow(b, SETTINGS);
    assert.equal(a.p.busy(), false);
    option(a.p, b.p);
    if (amulet) {
      await toTactics(a);
      await send(a, menuClick({ slot: 2 }));
      await next(a);
    }
    assert.ok(core.MultiChatboxPrompt.getPending(b.p));
    await choose(b, 1);
    if (amulet) {
      await toTactics(b);
      await send(b, menuClick({ slot: 3 }));
      await next(b);
    }
    const session = MatchModule.sessionOf(a.p);
    assert.equal(session?.phase, "betting");
    core.TaskManager.process();
    assert.equal(session.phase, "betting");
    assert.deepEqual([a, b].map((f) => f.p.getInterfaceId()), [ids().betting, ids().betting]);
    MatchModule.cancelSession(session);
  });
}

for (const [what, act] of [
  ["reads their equipment stats", (f) => openWindow(f, STATS)],
  ["opens and closes their equipment stats", async (f) => { await openWindow(f, STATS); await send(f, { type: "interface_close" }); }],
  ["opens and closes All Settings", async (f) => { await openWindow(f, SETTINGS); await send(f, { type: "interface_close" }); }],
  ["takes a step", (f) => { f.p.setLocation(f.p.getLocation().clone().add(0, 1)); }],
]) {
  test(`Rat Pits custody: a challenger who ${what} while waiting still gets the match`, async (t) => {
    const a = actor(t, "rp-wait-a"), b = actor(t, "rp-wait-b");
    option(a.p, b.p);
    await act(a);
    await choose(b, 1);
    const session = MatchModule.sessionOf(a.p);
    assert.equal(session?.phase, "betting");
    core.TaskManager.process();
    assert.equal(session.phase, "betting");
    assert.equal(a.p.getPacketSender().getVarbit(12393), 0);
    MatchModule.cancelSession(session);
  });
}

test("Rat Pits custody: an open bank refuses a challenge, and one opened after it cancels it", async (t) => {
  const a = actor(t, "rp-bank-a"), b = actor(t, "rp-bank-b");
  b.p.getPacketSender().sendInterface(12);
  option(a.p, b.p);
  assert.equal(core.MultiChatboxPrompt.getPending(b.p), null);
  b.p.getPacketSender().sendInterfaceRemoval();
  option(a.p, b.p);
  a.p.getPacketSender().sendInterface(12);
  await choose(b, 1);
  assert.equal(MatchModule.sessionOf(a.p), null);
  assert.equal(a.p.getInterfaceId(), 12);
});
