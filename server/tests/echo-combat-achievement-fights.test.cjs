// Run after `yarn build`: node --test tests/echo-combat-achievement-fights.test.cjs
// The Combat Achievements about the fight itself that an Echo kill finishes, and those it doesn't, on the real
// core: every plugin, the real encounters (`echo-boss:start`), real League V and VI characters, real hits and
// deaths. From the Leagues V recordings (rsprox 227): Toppling the Diarchy and Rapid Succession (89 tick 5351,
// 910295 tick 17779, 910414 tick 3771, 910477 ticks 2248 and 3012; neither in 11 kills of 910469, Prime never
// hurt), A Frozen King (910520 tick 17425), Ghost Buster (910490 tick 2151), and no Corrupted Gauntlet speed task (910289-910661).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { World } = require("../dist/game/World");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { MeleeCombatMethod } = require("../dist/game/content/combat/method/impl/MeleeCombatMethod");
const Kings = require("../plugins/bosses/dagannothkings/Echo.DagannothKings");
const Cerberus = require("../plugins/bosses/cerberus/Echo.Cerberus");
const Gauntlet = require("../plugins/minigames/gauntlet/CombatAchievements.Gauntlet");
const Progress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");
const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");
const { areaAt } = require("../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks");

const TOPPLING = "Toppling the Diarchy", RAPID = "Rapid Succession", GHOST = "Ghost Buster";
let core;
let next = 9700;
let cycle = 70000;
/** [king role, cycle] as each Echo king's death reaches the plugins. */
const gone = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [[2900, 4449], [1910, 4367], [1304, 1290], [1309, 1269]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
  PM.createApi("EchoFightTasksTest").onNpcDeath(({ npc }) => { if (npc.__echoKings) gone.push([npc.__echoKingRole, cycle]); });
});
after(() => PM.emitServerShutdown({}));

const tick = () => { cycle += 1; core.TaskManager.process(); };
const done = (player, name) => Progress.isComplete(player, Data.taskNamed(name).id);

/** A character of this league (5 or 6) with an Echo orb, its game messages kept. */
function character(t, league, [x, y], orb) {
  t.mock.method(World, "getProcessCycle", () => cycle);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`echofights${player.getIndex()}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(x, y, 0));
  player.setProfile("league");
  player.setAttribute("league:type", league);
  const area = areaAt(league, x, y);
  if (area != null) player.setAttribute("league:areas", [area]);
  for (const skill of core.Skill.values()) player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  player.setHitpoints(99);
  if (orb) player.getInventory().add(new core.Item(orb, 1));
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (message, ...rest) => { messages.push(String(message)); return send(message, ...rest); };
  t.after(() => {
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, messages };
}

function kings(t, league) {
  const { player, messages } = character(t, league, [1910, 4367], core.ItemIdentifiers.FREMENNIK_ECHO_ORB);
  PM.emitCustomEvent("echo-boss:start", { player, boss: "dagannoth-kings", handled: false });
  const session = Kings._test.sessions.get(player);
  assert.ok(session, "the encounter started");
  player.setLocation(new core.Location(2900, 4449, 0));
  player.needsPlacement = false;
  t.after(() => { if (!session.ended) Kings._test.end(session); });
  gone.length = 0;
  return { player, messages, session };
}

/** The player's hit of `damage` on `king`, landing next tick. */
function strike(player, king, damage) {
  CombatFactory.addPendingHit(new PendingHit(player, king, new MeleeCombatMethod(), { delay: 0, damage, rollAccuracy: false, experience: false, bypassProtectionPrayer: true }));
  cycle += 1;
  king.getCombat().getHitQueue().process(cycle);
}

/**
 * One Echo Kings kill: `hurt` maps each king struck early to its damage, then, long after any 100-tick fight
 * memory, `last` takes the rest of the pool. Returns each damaged king's ticks from that blow to going.
 */
function killKings(run, hurt, last) {
  const { player, session } = run;
  for (const [role, damage] of Object.entries(hurt)) strike(player, session.kings[role], damage);
  cycle += 150;
  strike(player, session.kings[last], session.kings[last].getHitpoints());
  const end = cycle;
  for (const role of ["rex", "prime", "supreme"]) assert.equal(session.kings[role].getHitpoints(), 0, `${role} is out on the blow's tick`);
  for (let i = 0; i < 6; i++) tick();
  return Object.fromEntries(gone.map(([role, at]) => [role, at - end]));
}

for (const league of [5, 6]) {
  test(`League ${league}: all three Echo kings hurt and Rex struck last: Rex and Prime go together, both tasks after the Echo kill count`, (t) => {
    const run = kings(t, league);
    assert.deepEqual(killKings(run, { supreme: 20, prime: 8 }, "rex"), { supreme: 2, rex: 3, prime: 3 });
    assert.equal(done(run.player, TOPPLING), true);
    assert.equal(done(run.player, RAPID), true);
    const at = (text) => run.messages.findIndex((message) => message.includes(text));
    assert.ok(at("Dagannoth Kings (Echo)") >= 0);
    assert.ok(at("Dagannoth Kings (Echo)") < at(TOPPLING) && at(TOPPLING) < at(RAPID), "live's order");
  });
}

test("a king the player never hurt doesn't count", (t) => {
  const alone = kings(t, 5);
  killKings(alone, {}, "rex");
  assert.deepEqual([done(alone.player, TOPPLING), done(alone.player, RAPID)], [false, false], "only Rex hurt");
  // 910469's first kill: Rex and Supreme hurt, Supreme gone a tick before Rex.
  const pair = kings(t, 5);
  assert.deepEqual(killKings(pair, { supreme: 139 }, "rex"), { supreme: 2, rex: 3 });
  assert.deepEqual([done(pair.player, TOPPLING), done(pair.player, RAPID)], [false, false], "Prime unhurt");
});

test("A Frozen King: Rex struck last while he is held, not once he is free or with another king struck last", (t) => {
  const FROZEN = "A Frozen King";
  const kill = (last, freeze, thaw = false) => {
    const run = kings(t, 5), { rex } = run.session.kings;
    strike(run.player, run.session.kings.supreme, 20);
    strike(run.player, rex, 20);
    if (freeze) CombatFactory.freeze(rex, 20, undefined, run.player);
    if (freeze) assert.ok(rex.getTimers().has(core.TimerKey.FREEZE), "held");
    if (thaw) rex.getTimers().cancel(core.TimerKey.FREEZE);
    strike(run.player, run.session.kings[last], run.session.kings[last].getHitpoints());
    for (let i = 0; i < 6; i++) tick();
    return run;
  };
  const run = kill("rex", true);
  assert.equal(done(run.player, FROZEN), true);
  const at = (text) => run.messages.findIndex((message) => message.includes(text));
  assert.ok(at("Dagannoth Kings (Echo)") < at(FROZEN), "after the Echo kill count");
  assert.equal(done(kill("rex", false).player, FROZEN), false, "never held");
  assert.equal(done(kill("rex", true, true).player, FROZEN), false, "free again");
  assert.equal(done(kill("prime", true).player, FROZEN), false, "Prime struck last");
});

test("Prime or Supreme struck last: Rex goes with Supreme, or all three at once", (t) => {
  const prime = kings(t, 6);
  assert.deepEqual(killKings(prime, { supreme: 20, rex: 20 }, "prime"), { supreme: 2, rex: 2, prime: 3 });
  assert.equal(done(prime.player, TOPPLING), true);
  const supreme = kings(t, 6);
  assert.deepEqual(killKings(supreme, { prime: 20, rex: 20 }, "supreme"), { supreme: 3, rex: 3, prime: 3 });
  assert.equal(done(supreme.player, TOPPLING), true);
});

test("Rex walking as the pool runs out goes after the others: Rapid Succession only (910477 kill 12)", (t) => {
  const run = kings(t, 5);
  const { rex } = run.session.kings;
  t.mock.method(rex.getMovementQueue(), "getLastMoveCycle", () => cycle0);
  let cycle0 = -1;
  const { player, session } = run;
  strike(player, session.kings.supreme, 26);
  strike(player, session.kings.prime, 8);
  cycle += 150;
  cycle0 = cycle + 1; // he steps on the tick the last blow lands
  strike(player, rex, rex.getHitpoints());
  const end = cycle;
  for (let i = 0; i < 8; i++) tick();
  assert.deepEqual(Object.fromEntries(gone.map(([role, at]) => [role, at - end])), { supreme: 2, prime: 3, rex: 5 });
  assert.deepEqual([done(player, TOPPLING), done(player, RAPID)], [false, true]);
});

test("a kill that doesn't count (the player died with the pool) finishes nothing", (t) => {
  const run = kings(t, 5);
  const { player, session } = run;
  strike(player, session.kings.supreme, 20);
  strike(player, session.kings.prime, 20);
  strike(player, session.kings.rex, session.kings.rex.getHitpoints());
  t.mock.method(player, "getHitpoints", () => 0);
  for (let i = 0; i < 6; i++) tick();
  assert.deepEqual([done(player, TOPPLING), done(player, RAPID)], [false, false]);
});

/** An Echo Cerberus kill with `negated` of the first soul attacks prayed against and the rest not. */
function cerberusKill(t, league, negated) {
  const { player, messages } = character(t, league, [1309, 1269], core.ItemIdentifiers.ASGARNIA_ECHO_ORB);
  PM.emitCustomEvent("echo-boss:start", { player, boss: "cerberus", handled: false });
  for (let i = 0; i < 3 && !Cerberus._test.sessions.has(player); i++) tick();
  const session = Cerberus._test.sessions.get(player);
  assert.ok(session, "let in");
  t.after(() => { if (!session.ended) Cerberus._test.release(session); });
  tick();
  player.getDialogueManager().reset();
  core.AreaManager?.process?.(player) ?? require("../dist/game/model/areas/AreaManager").AreaManager.process(player);
  tick();
  player.setLocation(new core.Location(1304, 1308, 0));
  player.needsPlacement = false;
  const { fight } = session, npc = session.arena.cerberus, prayers = core.PrayerHandler;
  fight.awake = true;
  fight.howl();
  fight.at(0, () => fight.howlOnce(1, fight.tickCount));
  fight.runEvents();
  const active = player.getPrayerActive();
  const prayer = { magic: prayers.PROTECT_FROM_MAGIC, ranged: prayers.PROTECT_FROM_MISSILES, melee: prayers.PROTECT_FROM_MELEE };
  const souls = fight.souls.slice(0, 6);
  assert.equal(souls.length, 6);
  souls.forEach((soul, index) => {
    for (const id of Object.values(prayer)) active[id] = false;
    if (index < negated) active[prayer[soul.kind]] = true;
    fight.soulAttack(soul);
    fight.afterInput();
  });
  npc.setHitpoints(0);
  fight.tick();
  PM.emitNpcDeath({ killer: player, damagers: [player], lastDamager: player, npc, npcId: npc.getId(), location: { x: 1302, y: 1312, z: 0 }, remains: null });
  assert.ok(messages.some((message) => message.includes("Cerberus (Echo)")), "the Echo kill counted");
  return { player, messages };
}

for (const league of [5, 6]) {
  test(`League ${league}: Ghost Buster comes with an Echo Cerberus kill after six soul attacks prayed against, not five`, (t) => {
    assert.equal(done(cerberusKill(t, league, 5).player, GHOST), false);
    const { player, messages } = cerberusKill(t, league, 6);
    assert.equal(done(player, GHOST), true);
    const at = (text) => messages.findIndex((message) => message.includes(text));
    assert.ok(at("Cerberus (Echo)") < at(GHOST), "after the Echo kill count");
    // Her other three have no recording of an Echo kill either way: none is given.
    for (const name of ["Arooo No More", "Unrequired Antifire", "Anti-Bite Mechanics"]) assert.equal(done(player, name), false, name);
  });
}

test("an Echo Hunllef kill finishes no Corrupted Gauntlet speed task; an ordinary run of the same time does", (t) => {
  const speed = ["Corrupted Gauntlet Speed-Chaser", "Corrupted Gauntlet Speed-Runner"];
  const finish = (echo) => {
    const { player } = character(t, 5, [3032, 6124], null);
    const run = { mode: "corrupted", echo, startCycle: cycle - 240, hunllef: null, made: { armour: 1, egniol: 1, attunedWeapons: 2 } };
    Gauntlet.completed({ run, player, reason: "completed" });
    return speed.map((name) => done(player, name));
  };
  assert.deepEqual(finish({ token: "echo" }), [false, false]);
  assert.deepEqual(finish(null), [true, true], "2:24");
});
