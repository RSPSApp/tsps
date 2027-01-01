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
