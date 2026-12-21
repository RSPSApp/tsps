// Run after `yarn build`: node --test tests/tob-raid-closes.test.cjs
// A Theatre of Blood raid lasts as long as somebody is inside (Wiki, changes of 26 July 2018: a relog returns you "so
// long as any of them remain in the instance"). Real logins, saves, World ticks and deaths.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("tob-raid-closes");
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
const Raid = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
const Parties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
const Retrieval = require("../plugins/minigames/tob/Retrieval.TheatreOfBlood");
const Shared = require("../plugins/minigames/tob/Shared.TheatreOfBlood");

const WHIP = 4151, SHIELD = 1187, OLD_LOT = 1333;
const LOAD = { [WHIP]: 1, [SHIELD]: 1 };
const NEX = "nex:reclaim";
const MODES = ["normal", "entry", "hard"];
const { OUTSIDE } = Shared;
let core;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(OUTSIDE.x, OUTSIDE.y, true);
  PM.emitServerStartup({});
});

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

/** Enters the world on the saved character, past the password. */
function login(name) {
  assert.ok(!World.getPlayerByName(name), "one copy of a player at a time");
  const save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null;
  const socket = channel();
  const connection = new ClientConnection(socket);
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  connection.player.needsPlacement = false;
  return connection.player;
}

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
/** Lets the pending saves be written. */
const saved = () => new Promise((resolve) => setImmediate(resolve));

async function logout(player) {
  player.getForcedLogoutTimer().start(0);
  player.getSession().getChannel().close();
  for (let i = 0; i < 20 && World.getPlayerByName(player.getUsername()); i++) World.process();
  assert.ok(!World.getPlayerByName(player.getUsername()), "logged out");
  await saved();
}

/** A party inside at the Maiden's barrier (its last `waiting` still in the lobby), each with a load and an old lot waiting at Nex. */
function party(t, mode, size, { waiting = 0 } = {}) {
  const players = Array.from({ length: size }, () => {
    const player = login(`closes${next++}`);
    player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    player.setAttribute(NEX, [{ id: OLD_LOT, amount: 1 }]);
    player.moveTo(Shared.loc(OUTSIDE));
    for (const [id, amount] of Object.entries(LOAD)) player.getInventory().adds(Number(id), amount);
    return player;
  });
  ticks(1);
  const group = Parties.create(players[0]);
  group.mode = mode;
  for (const other of players.slice(1)) { group.apply(other); group.accept(other); }
  const raid = Raid.begin(players[0]);
  for (const player of players.slice(0, size - waiting)) raid.enter(player);
  ticks(4);
  t.after(() => {
    for (const player of World.getPlayers()) if (player) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
    ticks(3);
    raid.dispose();
  });
  return { raid, players };
}

function fight(raid, players) {
  for (const player of players) {
    const [x, y] = [player.getLocation().getX(), player.getLocation().getY()];
    raid.room.enterFight(player, { x, y, face: 0 });
  }
  ticks(1);
}

function kill(raid, player) {
  player.setHitpoints(0);
  for (let i = 0; i < 12 && !raid.members.get(player)?.jailed; i++) World.process();
}

const tile = (player) => Shared.tileOf(player);
const carried = (player) => count(player.getInventory().getValidItems().map((item) => [item.getId(), item.getAmount()]));
const chest = (player) => count(Retrieval.storedOf(player).map(({ id, amount }) => [id, amount]));
function count(entries) {
  const total = {};
  for (const [id, amount] of entries) if (LOAD[id]) total[id] = (total[id] ?? 0) + amount;
  return total;
}

const closed = (raid) => raid.over && !Raid.raids.has(raid.id);
/** Logs in again; a stuck player would still be in the Theatre after these ticks. */
function comeBack(name) {
  const player = login(name);
  ticks(8);
  return player;
}
/** Everyone left inside dies, or gives up in Entry Mode, whose wipes only start the room again. */
function lose(raid, players) {
  for (const player of players) kill(raid, player);
  ticks(8);
  if (raid.mode !== "entry") return;
  assert.equal(raid.over, false, "Entry Mode tries again");
  for (const player of players) raid.leave(player, "");
  ticks(4);
}
/** Outside and free to go, with the load in one place only. */
function assertOutside(player, { stored }, label) {
  const { x, y } = Shared.tileOf(player);
  assert.deepEqual([x, y], [OUTSIDE.x, OUTSIDE.y], `${label}: outside`);
  assert.equal(Raid.raidOf(player), null, `${label}: in no raid`);
  assert.equal(player.getAttribute(Raid.ATTR_LOGOUT) ?? null, null, `${label}: nothing left of it`);
  assert.equal(player.isUntargetable(), false, `${label}: free`);
  player.getMovementQueue().requestWalk(new core.Location(OUTSIDE.x - 2, OUTSIDE.y, 0));
  ticks(3);
  assert.equal(player.getLocation().getX(), OUTSIDE.x - 2, `${label}: can walk`);
  assert.deepEqual([carried(player), chest(player)], stored ? [{}, LOAD] : [LOAD, {}], `${label}: items`);
}
const nex = (player) => (player.getAttribute(NEX) ?? []).length;

for (const mode of MODES) {
  const lost = mode === "entry" ? 1 : 0; // Entry Mode's deaths are safe for the other retrieval services.

  test(`${mode}: a member out after dying, or in the fight, doesn't hold a lost raid open`, async (t) => {
    for (const died of [true, false]) {
      const { raid, players: [away, other] } = party(t, mode, 2);
      const name = away.getUsername();
      fight(raid, [away, other]);
      if (died) kill(raid, away);
      await logout(away);
      assert.equal(raid.over, false, "the other fights on");
      lose(raid, [other]);
      assert.equal(closed(raid), true, `died: ${died}`);
      const back = comeBack(name);
      assertOutside(back, { stored: true }, `died: ${died}`);
      assert.equal(nex(back), lost);
      assert.equal(!!Retrieval.lotOf(back).paid, mode === "entry", "the fee, Entry Mode's none");
    }
  });

  test(`${mode}: the last one alive logs out while the others are dead`, async (t) => {
    const { raid, players: [dead, alive] } = party(t, mode, 2);
    const name = alive.getUsername();
    fight(raid, [dead, alive]);
    kill(raid, dead);
    await logout(alive);
    ticks(8);
    if (mode === "entry") {
      raid.leave(dead, "");
      ticks(4);
    } else assertOutside(dead, { stored: true }, "the dead one");
    assert.equal(closed(raid), true);
    assertOutside(comeBack(name), { stored: true }, "the living one");
  });

  test(`${mode}: a logout between rooms is safe, with the party gone or not`, async (t) => {
    for (const stays of [false, true]) {
      const { raid, players: [away, other] } = party(t, mode, 2);
      const name = away.getUsername();
      fight(raid, [away, other]);
      raid.room.complete();
      await logout(away);
      if (!stays) raid.leave(other, "");
      ticks(4);
      assert.equal(closed(raid), !stays);
      const back = comeBack(name);
      assert.equal(nex(back), 1);
      if (!stays) assertOutside(back, { stored: false }, "party gone");
      else assert.equal(Raid.raidOf(back), raid);
    }
  });
}

test("a member logs out at any tick of a wipe: everyone has their items once, in the chest", async (t) => {
  for (let passed = 0; passed <= 6; passed++) {
    const { raid, players: [first, last] } = party(t, "normal", 2);
    const name = first.getUsername();
    fight(raid, [first, last]);
    kill(raid, first);
    kill(raid, last);
    ticks(passed);
    await logout(first);
    ticks(8);
    assert.equal(closed(raid), true, `${passed} ticks in`);
    assertOutside(last, { stored: true }, `${passed} ticks in, the other`);
    assertOutside(comeBack(name), { stored: true }, `${passed} ticks in`);
  }
});

test("a member back at any tick of a wipe isn't taken into the raid that is ending", async (t) => {
  for (let passed = 0; passed <= 6; passed++) {
    const { raid, players: [away, last] } = party(t, "normal", 2);
    const name = away.getUsername();
    fight(raid, [away, last]);
    kill(raid, away);
    await logout(away);
    kill(raid, last);
    ticks(passed);
    assertOutside(comeBack(name), { stored: true }, `${passed} ticks in`);
    assert.equal(closed(raid), true);
  }
});

test("a dead member back after the others won the room is alive again", async (t) => {
  const { raid, players: [away, other] } = party(t, "normal", 2);
  const name = away.getUsername();
  fight(raid, [away, other]);
  kill(raid, away);
  await logout(away);
  raid.room.complete();
  const back = comeBack(name);
  assert.equal(Raid.raidOf(back), raid);
  assert.equal(raid.member(back).jailed, false);
  assert.equal(raid.area.canAttack(back), null, "can fight");
  assert.deepEqual(carried(back), LOAD);
});

test("the only fighter back in the jail loses the fight, though someone who never joined it is still inside", async (t) => {
  const { raid, players: [away, idle] } = party(t, "normal", 2);
  const name = away.getUsername();
  fight(raid, [away]);
  await logout(away);
  assert.equal(raid.over, false);
  assertOutside(comeBack(name), { stored: true }, "the fighter");
  assertOutside(idle, { stored: false }, "the other");
  assert.equal(closed(raid), true);
});

test("a member who logs out without ever going in leaves the raid", async (t) => {
  const { raid, players: [inside, outside] } = party(t, "normal", 2, { waiting: 1 });
  assert.equal(raid.players.includes(outside), true);
  const name = outside.getUsername();
  await logout(outside);
  assert.deepEqual(raid.players, [inside]);
  raid.leave(inside, "");
  ticks(4);
  assert.equal(closed(raid), true);
  assert.deepEqual(carried(login(name)), LOAD);
});

test("a save from a raid that no longer exists puts the player outside, also if a new raid has its number", async (t) => {
  const { raid } = party(t, "normal", 1);
  for (const [number, fought] of [[raid.id, true], [raid.id + 1000, true], [raid.id, false], [null, false]]) {
    const label = JSON.stringify([number, fought]);
    let player = login(`closes${next++}`);
    for (const [id, amount] of Object.entries(LOAD)) player.getInventory().adds(Number(id), amount);
    player.moveTo(new core.Location(3166, 4433, 0)); // the Maiden's jail
    if (number !== null) player.setAttribute(Raid.ATTR_LOGOUT, { raid: number, fight: fought, mode: "normal" });
    await logout(player);
    player = comeBack(player.getUsername());
    assertOutside(player, { stored: fought }, label);
  }
});
