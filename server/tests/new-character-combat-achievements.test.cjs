// A new Demonic Pacts character starts with the two Combat Achievements its starting area carries (Back to Our Roots, Demonic Rebound: 6 points; recordings 237/01098-01100 tick 0, 237/01107 for an unlock) and live sends no task line for them.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");

let core;
let next = 1700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
const CAProgress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");

/** A character created and logged in as the server does it (isNewAccount), with its messages kept from the first tick. */
function login(t, profile, type) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`newca${next}`);
  player.setProfile(profile);
  player.setRegistered(true);
  if (type) player.setAttribute("league:type", type);
  player.setLocation(new core.Location(3222, 3218, 0));
  player.needsPlacement = false;
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => (messages.push(String(text)), send(text, ...rest));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile });
  for (let i = 0; i < 5; i++) core.TaskManager.process();
  return { player, messages };
}
const names = (player) => CAProgress.completedTasks(player).map((task) => task.name).sort();

// The April recordings have 6 points: "I was here first!" (4) came with the 6 May 2026 update (Wiki, Demonic Pacts
// League, Changes), and a recording of 9 May gets it with no task line (rsprox 238/01219 tick 32: 533 to 537 points).
test("a new Demonic Pacts character has its area's two Combat Achievements and I was here first! (10 points), with no task line", (t) => {
  const { player, messages } = login(t, "league", 6);
  assert.deepEqual(names(player), ["Back to Our Roots", "Demonic Rebound", "I was here first!"]);
  assert.equal(CAProgress.points(player), 10);
  assert.deepEqual(messages.filter((text) => /combat task|Combat Achievement tasks to unlock/.test(text)), []);
});

test("the main game and the other leagues start with no Combat Achievement", (t) => {
  for (const [profile, type] of [["main", null], ["league", 3], ["league", 4]]) {
    const { player, messages } = login(t, profile, type);
    assert.deepEqual(names(player), [], `${profile} ${type}`);
    assert.deepEqual(messages.filter((text) => /combat task/.test(text)), []);
  }
});

test("an area's Combat Achievements stay silent but a tier they reach is still announced once", (t) => {
  const { player, messages } = login(t, "league", 6);
  // The Easy tier's threshold is 41 points: 35 more come from the area's own tasks, as a later unlock's do.
  const tasks = [...require("../plugins/achievements/combatachievements/Data.CombatAchievements").tasks().values()].filter((task) => !CAProgress.isComplete(player, task.id));
  let points = CAProgress.points(player);
  for (const task of tasks) {
    if (points >= 41) break;
    PM.emitCustomEvent("combat-achievements:complete", { player, task: task.id, silent: true, unlockMessages: true });
    points += task.points;
  }
  assert.deepEqual(messages.filter((text) => /Congratulations, you've completed .* combat task/.test(text)), []);
  tick();
  assert.deepEqual(messages.filter((text) => /unlock Easy Tier rewards/.test(text)), ["You've completed enough Combat Achievement tasks to unlock Easy Tier rewards! You can now claim your rewards from either Ghommal or Leagues Tutor In Yama's League lair."]);
});

const tick = () => core.TaskManager.process();
const TIER_LINE = /unlock \w+ Tier rewards/;

/** Completes tasks the way an area hands them out until `target` points are reached; true when it crossed no threshold earlier. */
function handOut(player, target) {
  const tasks = [...require("../plugins/achievements/combatachievements/Data.CombatAchievements").tasks().values()].filter((task) => !CAProgress.isComplete(player, task.id));
  for (const task of tasks) {
    if (CAProgress.points(player) >= target) return;
    PM.emitCustomEvent("combat-achievements:complete", { player, task: task.id, silent: true, unlockMessages: true });
  }
}

test("the tier line comes the tick after the area's own message, not with the tasks", (t) => {
  const { player, messages } = login(t, "league", 6);
  handOut(player, 41);
  assert.deepEqual(messages.filter((text) => TIER_LINE.test(text)), [], "nothing the tick the tasks are handed out");
  messages.push("area message");
  tick();
  const at = messages.indexOf("area message");
  assert.equal(messages.slice(at).filter((text) => TIER_LINE.test(text)).length, 1, "one tick on");
  tick();
  tick();
  assert.equal(messages.filter((text) => TIER_LINE.test(text)).length, 1, "and only once");
});

test("a player who logs out before the tier line is owed gets no second one at login", (t) => {
  const { player, messages } = login(t, "league", 6);
  handOut(player, 41);
  player.setRegistered(false);
  tick();
  assert.deepEqual(messages.filter((text) => TIER_LINE.test(text)), []);
  player.setRegistered(true);
  tick();
  assert.deepEqual(messages.filter((text) => TIER_LINE.test(text)), [], "the task is spent, nothing comes later");
});

test("cancelling the player's tasks in that tick does not strand the tier lines that come later", (t) => {
  const { player, messages } = login(t, "league", 6);
  handOut(player, 41);
  core.TaskManager.cancelTasks(player);
  core.TaskManager.cancelTasks(player.getIndex());
  tick();
  assert.equal(CAProgress.pendingAnnouncements(), 0, "nothing is left waiting");
  const first = messages.filter((text) => TIER_LINE.test(text)).length;
  handOut(player, 1000);
  tick();
  const lines = messages.filter((text) => TIER_LINE.test(text)).map((text) => /unlock (\w+) Tier/.exec(text)[1]);
  assert.ok(lines.length > first, "the next tier's line still comes");
  assert.deepEqual(lines.slice(0, 2), ["Easy", "Medium"]);
});

test("a player who logs out in that tick leaves nothing holding them", (t) => {
  const { player, messages } = login(t, "league", 6);
  const before = CAProgress.pendingAnnouncements();
  handOut(player, 41);
  assert.equal(CAProgress.pendingAnnouncements(), before + 1);
  PM.emitPlayerLogout({ player, username: player.getUsername() });
  player.setRegistered(false);
  core.TaskManager.cancelTasks(player);
  tick();
  assert.equal(CAProgress.pendingAnnouncements(), before, "the entry is gone");
  assert.deepEqual(messages.filter((text) => TIER_LINE.test(text)), []);
});

test("the tiers reached by back-to-back areas are each announced once, in order", (t) => {
  const { player, messages } = login(t, "league", 6);
  handOut(player, 41);
  handOut(player, 1000);
  tick();
  const lines = messages.filter((text) => TIER_LINE.test(text)).map((text) => /unlock (\w+) Tier/.exec(text)[1]);
  assert.deepEqual(lines.slice(0, 2), ["Easy", "Medium"]);
  assert.equal(new Set(lines).size, lines.length, "no tier twice");
  tick();
  assert.equal(messages.filter((text) => TIER_LINE.test(text)).length, lines.length);
});

test("the tier line names who hands the rewards out in each world", (t) => {
  const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");
  for (const [profile, type, who] of [["league", 5, "either Ghommal or the Sage in Lumbridge"], ["league", 6, "either Ghommal or Leagues Tutor In Yama's League lair"], ["main", null, "Ghommal"]]) {
    const { player, messages } = login(t, profile, type);
    // The main game announces on the kill itself, a league's area a tick on.
    for (const task of Data.tasks().values()) {
      if (CAProgress.points(player) >= 100 || CAProgress.isComplete(player, task.id)) continue;
      PM.emitCustomEvent("combat-achievements:complete", { player, task: task.id, silent: type !== null, unlockMessages: type !== null });
    }
    tick();
    const line = messages.find((each) => /unlock Easy Tier rewards/.test(each));
    assert.ok(line?.endsWith(`claim your rewards from ${who}.`), `${profile} ${type}: ${line}`);
  }
});

test("a kill's own Combat Achievement still announces itself", (t) => {
  const { player, messages } = login(t, "league", 6);
  PM.emitCustomEvent("combat-achievements:complete", { player, task: "Perfect Zulrah" });
  assert.equal(messages.filter((text) => /Congratulations, you've completed .* combat task/.test(text)).length, 1);
});
