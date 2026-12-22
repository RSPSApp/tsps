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

test("a new Demonic Pacts character has Back to Our Roots and Demonic Rebound (6 points) and no task line for them", (t) => {
  const { player, messages } = login(t, "league", 6);
  assert.deepEqual(names(player), ["Back to Our Roots", "Demonic Rebound"]);
  assert.equal(CAProgress.points(player), 6);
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
  assert.equal(messages.filter((text) => /unlock Easy Tier rewards/.test(text)).length, 1);
});

test("a kill's own Combat Achievement still announces itself", (t) => {
  const { player, messages } = login(t, "league", 6);
  PM.emitCustomEvent("combat-achievements:complete", { player, task: "Perfect Zulrah" });
  assert.equal(messages.filter((text) => /Congratulations, you've completed .* combat task/.test(text)).length, 1);
});
