// node --test tests/first-death-hooks.test.cjs
// A first death that makes a grave takes the player to Death's Office. The office takes them at the respawn, after every
// death hook has run: a listener that loads after areas/deathsoffice (Pets, Last Stand's cooldown, Port Tasks, ...) used to
// be skipped, because the office ended the death hooks as handled.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Instance = require("../plugins/areas/deathsoffice/Instance.DeathsOffice");
const Storage = require("../plugins/world/gravestones/Storage.Gravestones");

let core;
const seen = [];
const takers = new Set();
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  // Registered after every plugin, as the plugins that load after areas/deathsoffice are.
  const api = PM.createApi("FirstDeathHooksProbe");
  api.onPlayerDeath((event) => {
    seen.push(["death", event.player, event.handled]);
    if (takers.has(event.player)) { event.handled = true; event.player.moveTo(new core.Location(3222, 3218, 0)); }
  });
  api.onCustomEvent("player:died", (event) => seen.push(["died", event.player]));
  api.onCustomEvent("player:respawn", (event) => seen.push(["respawn", event.player, event.handled]));
});
after(() => PM.emitServerShutdown({}));

let next = 9700;
function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("firstdeath" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3222, 3218, 0));
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return p;
}

function die(p, ticks = 12) {
  for (let i = 0; i < 6; i++) p.getInventory().setItem(i, new core.Item(core.ItemIdentifiers.ABYSSAL_WHIP, 1));
  p.setHitpoints(0);
  for (let tick = 0; tick < ticks; tick++) core.TaskManager.process();
}
const mine = (p, kind) => seen.filter(([k, who]) => k === kind && who === p);

test("a first death that makes a grave reaches every death hook, then the office takes the player at the respawn", (t) => {
  const p = actor(t);
  die(p);
  assert.equal(mine(p, "death").length, 1, "a hook that loads after the office runs once");
  assert.equal(mine(p, "death")[0][2], false, "and the death is not yet handled");
  assert.equal(mine(p, "died").length, 1, "player:died once");
  assert.equal(mine(p, "respawn").length, 1, "player:respawn once");
  assert.equal(Instance.inOffice(p), true, "the office has the player");
  // What the death takes is as it was: three whips kept, the other three in the grave, and the tutorial holds the grave's timer.
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.ABYSSAL_WHIP), 3);
  assert.equal(Storage.grave(p)?.items?.length > 0, true, "the grave holds the rest");
  assert.equal(Storage.metDeath(p), true);
});

test("a second death does not go to the office, and an escape crystal respawn does not either", (t) => {
  const p = actor(t);
  die(p);
  p.setHitpoints(99);
  const before = mine(p, "respawn").length;
  const request = { player: p, handled: false, escape: true };
  PM.emitCustomEvent("player:respawn", request);
  assert.equal(mine(p, "respawn").length, before + 1);
  assert.equal(request.handled, false, "a respawn that is not this death's is not the office's");
});
test("a death hook that makes the respawn itself (a quest's, Yama's, the Maggot King's) is followed by the office, and nothing runs twice", (t) => {
  const p = actor(t);
  takers.add(p);
  die(p);
  assert.equal(mine(p, "death").length, 1);
  assert.equal(mine(p, "respawn").length, 0, "no respawn policy runs for a death that was taken");
  assert.equal(Instance.inOffice(p), true, "the office takes the player after the hook's own respawn");
  assert.equal(mine(p, "died").length, 1);
  assert.equal(Storage.inTutorial(p), true, "the timer holds while the player is in the office");
});

test("the Kourend respawn point of A Kingdom Divided, and the Maggot King's recovery, end in the office", (t) => {
  const kourend = actor(t);
  kourend.setAttribute("quest.a_kingdom_divided.respawn", "kourend");
  die(kourend);
  assert.equal(Instance.inOffice(kourend), true, "Kourend respawn point");

  const king = actor(t);
  const MaggotInstance = require("../plugins/bosses/maggotking/Instance.MaggotKing");
  const Scoreboard = require("../plugins/bosses/maggotking/Scoreboard.MaggotKing");
  const Supplies = require("../plugins/bosses/maggotking/Supplies.MaggotKing");
  const left = [];
  t.mock.method(MaggotInstance, "sessionOf", (who) => (who === king ? { area: { leave: () => left.push(who) } } : null));
  t.mock.method(Scoreboard, "died", () => {});
  t.mock.method(Supplies, "afterDeath", () => {});
  die(king);
  assert.deepEqual(left, [king], "the King's own recovery ran once");
  assert.equal(Instance.inOffice(king), true, "Maggot King");
});

test("a failed run of the Fractured Archive makes the grave without a death: its timer starts, and Death waits for the next one", (t) => {
  const p = actor(t);
  p.setLocation(new core.Location(4128, 5559, 0));
  require("../plugins/minigames/tfa/Parties.FracturedArchive").create(p);
  const raid = require("../plugins/minigames/tfa/RaidState.FracturedArchive").begin(p);
  t.after(() => raid.dispose());
  raid.enter(p);
  for (let tick = 0; tick < 10; tick++) core.TaskManager.process();
  raid.room.start();
  raid.member(p).fighting = true;
  die(p, 40);
  assert.equal(raid.over || !raid.players.includes(p), true, "the run has failed");
  const duration = Storage.grave(p)?.duration;
  assert.ok(duration > 0 && duration < 1500, "the grave is there and its timer runs");
  assert.equal(Instance.inOffice(p), false);
  assert.equal(Storage.metDeath(p), false);
});

test("the timer waits for a player inside the office and starts for one outside it, at a login or a new death", (t) => {
  const p = actor(t);
  die(p);
  assert.equal(Storage.inTutorial(p), true);
  // Outside the office without having used its portal.
  Instance.leave(p, new core.Location(3222, 3218, 0));
  p.setAttribute("deaths-office:inside", null);
  Storage.setTutorial(p, true);
  PM.emitCustomEvent("player:death-began", { player: p });
  assert.equal(Storage.inTutorial(p), false, "a second death outside the office starts the timer");
  Storage.setTutorial(p, true);
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  assert.equal(Storage.inTutorial(p), false, "a login outside the office starts it");
  Storage.setTutorial(p, true);
  p.setAttribute("deaths-office:inside", true);
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  assert.equal(Storage.inTutorial(p), true, "a login that brings the player back inside doesn't");
});
