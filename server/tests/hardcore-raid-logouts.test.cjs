// Run after `yarn build`: node --test tests/hardcore-raid-logouts.test.cjs
// Which logouts count as a death for Hardcore status (Wiki, Death mechanics):
// - Theatre of Blood (15432778): any disconnection or logout during a fight "is treated as a death"; outside one it is safe;
// - Tombs of Amascut (15439241): a rejoin counts as a death after a logout in an encounter, or into a new one; a wipe (death
//   invocation, encounter, no way back) is one; an eject is safe, and so is any logout with an escape crystal;
// - the Fractured Archive, the Gauntlet and the Chambers of Xeric say nothing of the kind, so it leaves the status alone.
// Being taken out by the server is no death of the player's anywhere.
// Real engine: every plugin loaded, real logins, saves, World ticks, raids and deaths.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("hardcore-raid-logouts");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const minigame = (file) => require(`../plugins/minigames/${file}`);

const REVOKED = "You have fallen as a Hardcore Ironman, your Hardcore status has been revoked.";
const WHIP = 4151;
let core;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const WorldDefinition = require("../dist/game/definition/WorldDefinition");
  const read = WorldDefinition.readWorldConfig;
  WorldDefinition.readWorldConfig = (...args) => {
    const world = read(...args) ?? {};
    return { ...world, plugins: { ...(world.plugins ?? {}), TutorialIsland: false } };
  };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  WorldDefinition.readWorldConfig = read;
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const online = (player) => World.getPlayerByName(player.getUsername()) === player;
const flush = () => GameConstants.PLAYER_PERSISTENCE.flush();

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; },
    send() { return true; },
    onData() {}, onError() {}, onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

/** Enters the world on the saved character, with the lines it is sent from its first moment. */
function login(name, save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null) {
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  const lines = [];
  const { sendMessage } = core.Player.prototype;
  core.Player.prototype.sendMessage = function record(line) { if (this.getUsername() === name) lines.push(line); return sendMessage.call(this, line); };
  try { connection.enterWorld(0, 0); ticks(3); } finally { core.Player.prototype.sendMessage = sendMessage; }
  const { player } = connection;
  player.needsPlacement = false;
  return { player, lines, connection };
}

function character(t, at, mode = "hardcore") {
  const who = login(`leaver${next++}`);
  const { player } = who;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  PM.emitCustomEvent("gravestones:met-death", { player });
  PM.emitCustomEvent("ironman:set-mode", { player, mode });
  core.RegionManager.loadMapFiles(at[0], at[1], true);
  player.moveTo(new core.Location(...at));
  player.getInventory().resetItems();
  player.getInventory().adds(WHIP, 1);
  World.process();
  t.after(() => {
    const now = World.getPlayerByName(player.getUsername());
    now?.getForcedLogoutTimer().start(0);
    now?.requestLogout();
    ticks(2);
  });
  return who;
}

function modeOf(player) {
  const query = { player };
  PM.emitCustomEvent("ironman:mode", query);
  return query.mode;
}

const LEAVE = {
  "lost connection": ({ player }) => player.getSession().getChannel().close(),
  "logout button": ({ player }) => World.queueLogoutRequest(player),
  kick: ({ player }) => player.requestLogout(),
};

async function gone(who, way = "lost connection") {
  LEAVE[way](who);
  for (let i = 0; i < 40 && online(who.player); i++) World.process();
  assert.ok(!online(who.player), "out of the world");
  await flush();
}

/** Leaves and logs in again: the status, and how often its loss was told. */
async function awayAndBack(who, way) {
  await gone(who, way);
  const back = login(who.player.getUsername());
  const mode = modeOf(back.player);
  const told = back.lines.filter((line) => line === REVOKED).length;
  return { ...back, mode, told };
}

// ---------------------------------------------------------------- the places

function theatre(t, players, { mode = "normal", fight = true } = {}) {
  const Raid = minigame("tob/RaidState.TheatreOfBlood");
  const party = minigame("tob/Parties.TheatreOfBlood").create(players[0]);
  party.mode = mode;
  for (const other of players.slice(1)) { party.apply(other); party.accept(other); }
  const raid = Raid.begin(players[0]);
  t.after(() => raid.dispose());
  for (const player of players) raid.enter(player);
  ticks(4);
  if (fight) for (const player of players) raid.room.enterFight(player, { x: player.getLocation().getX(), y: player.getLocation().getY(), face: 0 });
  ticks(1);
  return raid;
}

function tombs(t, players, { fight = true, attempts = false } = {}) {
  const party = minigame("toa/Parties.TombsOfAmascut").createParty(players[0]);
  for (const other of players.slice(1)) party.players.push(other);
  const raid = minigame("toa/RaidState.TombsOfAmascut").begin(players[0]);
  t.after(() => { raid.dispose(); party.disband?.(); });
  if (attempts) raid.permittedTeamDeaths = 1;
  for (const player of players) raid.enterRoom(player, "SCABARAS_PUZZLE", { leaderOnly: false });
  ticks(4);
  if (fight) startPuzzle(raid, players);
  return raid;
}

function startPuzzle(raid, players) {
  raid.room.start();
  for (const player of players) player.moveTo(new core.Location(3550, 5280, 0));
  ticks(1);
}

function archive(t, [player]) {
  minigame("tfa/Parties.FracturedArchive").create(player);
  const raid = minigame("tfa/RaidState.FracturedArchive").begin(player);
  raid.enter(player);
  ticks(10);
  raid.room.start();
  raid.member(player).fighting = true;
  t.after(() => raid.dispose());
}

async function gauntlet(_t, [player]) {
  const Run = minigame("gauntlet/RunState.Gauntlet");
  Run.startRun(player, { corrupted: false });
  for (let i = 0; i < 20 && !Run.runInside(player); i++) { await flush(); World.process(); }
  assert.ok(Run.runInside(player), "in the maze");
}

function chambers(t, [player]) {
  const Parties = minigame("cox/Parties.ChambersOfXeric");
  const party = Parties.create(player, { key: player.getUsername() });
  const raid = party.raid = new (minigame("cox/RaidState.ChambersOfXeric").Raid)(party);
  raid.enter(player);
  for (let i = 0; i < 20 && !raid.map.contains(player.getLocation()); i++) World.process();
  raid.start();
  ticks(1);
  t.after(() => { raid.destroy("empty"); Parties.disband(party); });
}

const AT = { theatre: [3663, 3219, 0], tombs: [3359, 9113, 0], archive: [4128, 5559, 0], gauntlet: [3032, 6125, 1], chambers: [1233, 3567, 0] };
const ENTER = { theatre, tombs, archive, gauntlet, chambers };
const CRYSTAL = () => minigame("toa/Shared.TombsOfAmascut").escapeCrystalId();

/** [what, place, options, way out, the status afterwards] of someone on their own. */
const ALONE = [
  ["a fight in the Theatre of Blood", "theatre", {}, "lost connection", "ironman"],
  ["a fight in the Theatre of Blood", "theatre", {}, "logout button", "ironman"],
  ["a fight in the Theatre of Blood's Entry Mode", "theatre", { mode: "entry" }, "lost connection", "ironman"],
  ["the Theatre of Blood outside a fight", "theatre", { fight: false }, "lost connection", "hardcore"],
  ["a fight in the Theatre of Blood with an escape crystal", "theatre", { crystal: true }, "lost connection", "hardcore"],
  ["a fight in the Theatre of Blood", "theatre", {}, "kick", "hardcore"],
  ["an encounter in the Tombs of Amascut with a death invocation", "tombs", { attempts: true }, "lost connection", "ironman"],
  ["an encounter in the Tombs of Amascut with a death invocation", "tombs", { attempts: true }, "logout button", "ironman"],
  ["an encounter in the Tombs of Amascut without one", "tombs", {}, "lost connection", "hardcore"],
  ["the Tombs of Amascut outside an encounter", "tombs", { attempts: true, fight: false }, "lost connection", "hardcore"],
  ["an encounter in the Tombs of Amascut with an escape crystal", "tombs", { attempts: true, crystal: true }, "lost connection", "hardcore"],
  ["an encounter in the Tombs of Amascut", "tombs", { attempts: true }, "kick", "hardcore"],
  ["a challenge in the Fractured Archive", "archive", {}, "lost connection", "hardcore"],
  ["the Gauntlet", "gauntlet", {}, "lost connection", "hardcore"],
  ["the Chambers of Xeric", "chambers", {}, "lost connection", "hardcore"],
];
for (const [what, place, options, way, after] of ALONE) {
  test(`${way}, ${what}: ${after === "ironman" ? "the status goes" : "the status stays"}`, async (t) => {
    const who = character(t, AT[place]);
    await ENTER[place](t, [who.player], options);
    if (options.crystal) who.player.getInventory().adds(CRYSTAL(), 1);
    const back = await awayAndBack(who, way);
    assert.deepEqual([back.mode, back.told], [after, after === "ironman" ? 1 : 0]);
    const again = await awayAndBack(back);
    assert.deepEqual([again.mode, again.told], [after, 0], "settled at the first login");
  });
}

/** Everyone's group: a formed Hardcore one with three lives. */
function hardcoreGroup(t) {
  const { Common, Store } = require("../plugins/modes/GroupIronman.plugin")._test;
  const record = { groupId: "g", variant: "hardcore", formed: 1, lives: 3 };
  t.mock.method(Common, "groupOf", () => ({ group: { id: "g", ironman: true, members: [] } }));
  t.mock.method(Store, "get", () => record);
  t.mock.method(Store, "update", () => {});
  t.mock.method(Common, "tellGroup", () => {});
  return record;
}

/** Two of the group in a fight there. */
function together(t, place, options) {
  const both = [0, 1].map(() => character(t, AT[place]));
  const raid = ENTER[place](t, both.map(({ player }) => player), options);
  const record = hardcoreGroup(t);
  for (const { player } of both) PM.emitCustomEvent("ironman:set-mode", { player, mode: "group-hardcore" });
  return { raid, record, both };
}

for (const [place, options] of [["theatre", {}], ["tombs", { attempts: true }]]) {
  test(`${place}: a Hardcore group pays a life for a death, none for that member's logout after it, and one for a logout in the fight`, async (t) => {
    const { raid, record, both: [first, second] } = together(t, place, options);
    second.player.setHitpoints(0);
    ticks(8); // the Theatre's deaths; one more than the Tombs'
    assert.equal(record.lives, 2);
    const dead = await awayAndBack(second);
    assert.ok(raid.players.includes(dead.player), "back among the party's dead");
    assert.equal(record.lives, 2);
    const back = await awayAndBack(first);
    assert.equal(record.lives, 1);
    await awayAndBack(back);
    assert.equal(record.lives, 1);
  });
}

test("a player killed while the fight still holds them pays once", async (t) => {
  const { record, both: [first, second] } = together(t, "theatre");
  first.player.getCombat().setUnderAttack(second.player);
  first.player.getSession().getChannel().close();
  ticks(2);
  assert.ok(online(first.player), "still in the fight");
  first.player.setHitpoints(0);
  await gone(first);
  login(first.player.getUsername());
  assert.equal(record.lives, 2);
});

test("Tombs of Amascut: a rejoin after a logout in an encounter is a death without a death invocation too", async (t) => {
  const [first, second] = [0, 1].map(() => character(t, AT.tombs));
  tombs(t, [first.player, second.player]);
  const back = await awayAndBack(first);
  assert.deepEqual([back.mode, back.told], ["ironman", 1]);
  assert.equal(modeOf(second.player), "hardcore");
});

for (const [way, after] of [["lost connection", "ironman"], ["kick", "hardcore"]]) {
  test(`Tombs of Amascut: ${way} outside an encounter, back during a new one`, async (t) => {
    const [first, second] = [0, 1].map(() => character(t, AT.tombs));
    const raid = tombs(t, [first.player, second.player], { fight: false });
    await gone(first, way);
    raid.absent.get(first.player.getUsername()).room = "MAIN_HALL"; // where the party was when they left
    startPuzzle(raid, [second.player]);
    const back = login(first.player.getUsername());
    assert.ok(raid.players.includes(back.player), "back with the party");
    assert.equal(modeOf(back.player), after);
  });
}

test("a save made in a fight without a logout (the server stops, or fails) is no death", async (t) => {
  for (const place of ["theatre", "tombs"]) {
    const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
    const who = character(t, AT[place]);
    ENTER[place](t, [who.player], { attempts: true });
    const save = PlayerSave.fromPlayer(who.player);
    for (const key of ["tob:logout", "toa:logout"]) assert.equal(save.attributes?.[key] ?? null, null);
    const other = character(t, AT[place]);
    save.applyToPlayer(other.player);
    PM.emitPlayerLogin({ player: other.player, username: other.player.getUsername() });
    ticks(2);
    assert.equal(modeOf(other.player), "hardcore");
  }
});

/** The character's save as it is now, to load again later: a crash before the next one, or a restored one. */
const copyOfSave = (name) => GameConstants.PLAYER_PERSISTENCE.load(name);

for (const [place, options] of [["theatre", {}], ["tombs", { attempts: true }]]) {
  test(`${place}: a Hardcore group pays once for a logout whose save is loaded again, and again for the next logout`, async (t) => {
    const { record, both: [first] } = together(t, place, options);
    await gone(first);
    const name = first.player.getUsername();
    const saves = Array.from({ length: 4 }, () => copyOfSave(name));
    const asked = [];
    PM.createApi("LogoutSaveTest").onCustomEvent("persistence:save", ({ player, reason }) => asked.push([player.getUsername(), reason]));
    const back = login(name);
    assert.equal(record.lives, 2);
    assert.ok(asked.some(([who, reason]) => who === name && reason === "hardcore-death"), "the character is saved with it");
    await gone(back, "kick");
    const again = login(name, saves[0]);
    assert.equal(record.lives, 2, "the same logout");
    await gone(again, "kick");
    const key = place === "theatre" ? "tob:logout" : "toa:logout";
    saves[1].attributes[key] = { ...saves[1].attributes[key], id: "another" };
    const third = login(name, saves[1]);
    assert.equal(record.lives, 1, "another logout");
    await gone(third, "kick");
    for (const save of [saves[2], saves[3]]) {
      const { attributes } = save;
      if (save === saves[3]) attributes[key] = { ...attributes[key], id: "another" };
      await gone(login(name, save), "kick");
      assert.equal(record.lives, 1, `${save === saves[2] ? "the first" : "the second"} logout again`);
    }
  });

  for (const [crystal, after] of [[false, "ironman"], [true, "hardcore"]]) {
    test(`${place}: a logout in a fight${crystal ? " with an escape crystal" : ""}, logged in somewhere else: ${after}`, async (t) => {
      const who = character(t, AT[place]);
      ENTER[place](t, [who.player], options);
      if (crystal) who.player.getInventory().adds(CRYSTAL(), 1);
      await gone(who);
      const name = who.player.getUsername();
      const save = copyOfSave(name);
      save.position = new core.Location(3222, 3218, 0);
      const back = login(name, save);
      assert.equal(modeOf(back.player), after);
      assert.deepEqual([back.player.getLocation().getX(), back.player.getLocation().getY()], [3222, 3218], "stays there");
      const again = await awayAndBack(back);
      assert.deepEqual([again.mode, again.told], [after, 0]);
    });
  }
}

test("Tombs of Amascut: a save without the logout, back during a new encounter, is no death", async (t) => {
  const [first, second] = [0, 1].map(() => character(t, AT.tombs));
  const raid = tombs(t, [first.player, second.player], { fight: false });
  await gone(first);
  const name = first.player.getUsername();
  const save = copyOfSave(name);
  delete save.attributes["toa:logout"];
  raid.absent.get(name).room = "MAIN_HALL";
  startPuzzle(raid, [second.player]);
  const back = login(name, save);
  assert.ok(raid.players.includes(back.player), "back with the party");
  assert.equal(modeOf(back.player), "hardcore");
});

test("a quiet connection is closed after 30 seconds, counted anew when the check itself came late", (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { player, connection } = login(`leaver${next++}`);
  connection.sendsKeepalive = true;
  const open = () => player.getSession().getChannel().isOpen();
  /** The next check, `ms` after the last. */
  const check = (ms) => { now += ms; t.mock.timers.tick(5000); };
  for (let i = 0; i < 5; i++) check(5000);
  assert.ok(open(), "25 seconds");
  check(45000);
  assert.ok(open(), "the server stood still");
  for (let i = 0; i < 5; i++) check(5100);
  assert.ok(open(), "25 seconds on");
  check(5000);
  assert.ok(!open(), "30 seconds with nothing");
  assert.equal(player.getDisconnectSource(), "idle_timeout");
  t.mock.timers.reset();
  ticks(40);
});
