// Run after `yarn build`: node --test tests/tombs-deadly-quiet-prayers.test.cjs
// Tombs of Amascut: Deadly Prayers and Quiet Prayers apply to the raid's own damage, not only to its monsters' ordinary hits.
// - Deadly Prayers drains a fifth of each hit; poison and a player's own damage drain nothing.
// - "Damage taken" counts the hitpoints lost, whatever took them.
// - Quiet Prayers lets 10% more through a protection prayer, also from Kephri, her overlords, Akkha's orbs and the Wardens.
// Real engine: every plugin loaded, real logins, the raid's own rooms and World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("tombs-deadly-quiet-prayers");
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
const Tombs = require("../plugins/minigames/toa/RaidState.TombsOfAmascut");
const TombsParties = require("../plugins/minigames/toa/Parties.TombsOfAmascut");
const TombsShared = require("../plugins/minigames/toa/Shared.TombsOfAmascut");

// Assertions compare names, ids and booleans: printing a player or a raid that differs takes gigabytes.
const LOBBY = TombsShared.LOBBY_RETURN;
let core;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(LOBBY.x, LOBBY.y, true);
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

/** Enters the world on the saved character (a new one the first time), past the password. */
function login(name) {
  assert.ok(!World.getPlayerByName(name), "one copy of a player at a time");
  const save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null;
  const connection = new ClientConnection(channel());
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  const lines = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return sendMessage(line); };
  return { name, connection, player, lines };
}

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const place = ({ player }, tile) => { player.moveTo(new core.Location(tile.x, tile.y, tile.z ?? 0)); ticks(1); };

async function clients(size, prefix, tile) {
  const party = Array.from({ length: size }, () => {
    const client = login(`${prefix}${next++}`);
    client.player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    place(client, tile);
    return client;
  });
  await new Promise(setImmediate); // a new account's character designer and Ironman choice open after the login
  for (const { player } of party) PM.emitCustomEvent("account:skip-onboarding", { player });
  return party;
}

/** A Tombs party with these invocations, in the Nexus. Every roll of the raid's own is its highest. */
async function tombs(t, size, invocations = []) {
  const party = await clients(size, "toapray", LOBBY);
  const lobby = TombsParties.createParty(party[0].player);
  for (const { player } of party.slice(1)) lobby.addPlayer(player);
  for (const key of invocations) {
    if (!lobby.settings.isActive(key)) lobby.settings.toggle(key);
    assert.ok(lobby.settings.isActive(key), key);
  }
  const raid = Tombs.begin(party[0].player);
  assert.ok(raid, "the raid begins");
  for (const { player } of party) raid.enterRoom(player, "MAIN_HALL", { leaderOnly: false });
  ticks(8);
  const { random } = TombsShared;
  TombsShared.random = (low, high) => high ?? low;
  t.after(() => {
    TombsShared.random = random;
    for (const player of World.getPlayers()) if (player) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
    ticks(3);
    raid.dispose();
  });
  return { raid, lobby, party };
}

/** Everyone inside goes to a room, and its challenge begins with them on the floor. */
function begin(raid, party, key) {
  for (const { player } of party) raid.enterRoom(player, key, { leaderOnly: false });
  ticks(8);
  raid.room.start();
  for (const client of party) place(client, raid.room.def.challenge);
  return raid.room;
}

const PRAYERS = { melee: "PROTECT_FROM_MELEE", ranged: "PROTECT_FROM_MISSILES", magic: "PROTECT_FROM_MAGIC" };

const prayerPoints = ({ player }) => player.getSkillManager().getCurrentLevel(core.Skill.PRAYER);

/** Full hitpoints and prayer points, `style` prayed against or nothing. */
function ready(client, style) {
  const { player } = client;
  const { PrayerHandler, Skill } = core;
  player.getSkillManager().setMaxLevels(Skill.PRAYER, 99, false).setCurrentLevel(Skill.PRAYER, 99, false);
  player.setHitpoints(99);
  PrayerHandler.deactivatePrayers(player);
  if (style) {
    PrayerHandler.activatePrayerPrayerId(player, PrayerHandler[PRAYERS[style]]);
    assert.equal(TombsShared.isProtected(player, style), true, `prays against ${style}`);
  }
}

/** What `attack` takes: hitpoints, prayer points and the raid's two counts of damage taken. */
function takes(raid, client, attack, wait = 1) {
  const member = raid.member(client.player);
  const before = { hp: client.player.getHitpoints(), prayer: prayerPoints(client), total: member.damageTaken, room: member.roomDamageTaken };
  attack();
  ticks(wait);
  return {
    hp: before.hp - client.player.getHitpoints(),
    prayer: before.prayer - prayerPoints(client),
    total: member.damageTaken - before.total,
    room: member.roomDamageTaken - before.room,
  };
}

/** The room's monsters stand still, so nothing but the attack under test lands. */
function quiet(room) {
  room.tick = () => {};
}

async function inRoom(t, key, invocations) {
  const { raid, party } = await tombs(t, 1, invocations);
  const room = begin(raid, party, key);
  quiet(room);
  ticks(3);
  return { raid, room, client: party[0] };
}

// ---------------------------------------------------------------- Deadly Prayers

test("Deadly Prayers: the raid's own damage drains a fifth of each hit, rounded down, and counts as damage taken", async (t) => {
  const { raid, client } = await inRoom(t, "SCABARAS_BOSS", ["DEADLY_PRAYERS"]);
  for (const [damage, drain] of [[47, 9], [25, 5], [50, 10], [4, 0]]) {
    ready(client);
    assert.deepEqual(takes(raid, client, () => TombsShared.damage(client.player, damage)), { hp: damage, prayer: drain, total: damage, room: damage });
  }
});

test("Deadly Prayers: Kephri's fireball drains it", async (t) => {
  const { raid, room, client } = await inRoom(t, "SCABARAS_BOSS", ["DEADLY_PRAYERS"]);
  ready(client);
  const taken = takes(raid, client, () => room.fireballHit(client.player, "a fireball"));
  assert.ok(taken.hp >= 24, `took ${taken.hp}`);
  assert.deepEqual(taken, { hp: taken.hp, prayer: Math.floor(taken.hp / 5), total: taken.hp, room: taken.hp });
});

test("Deadly Prayers: a monster's ordinary hits drain it once each, as before", async (t) => {
  const { raid, room, client } = await inRoom(t, "SCABARAS_BOSS", ["DEADLY_PRAYERS"]);
  let most = 0;
  for (let i = 0; i < 60 && most < 10; i++) {
    ready(client);
    const taken = takes(raid, client, () => room.strike(room.kephri, client.player, null, "melee", 40, 0), 2);
    assert.deepEqual(taken, { hp: taken.hp, prayer: Math.floor(taken.hp / 5), total: taken.hp, room: taken.hp });
    most = Math.max(most, taken.hp);
  }
  assert.ok(most >= 10, "one of them lands");
});

test("Deadly Prayers: poison and a player's own damage count as damage taken but drain nothing", async (t) => {
  const { raid, client } = await inRoom(t, "SCABARAS_BOSS", ["DEADLY_PRAYERS"]);
  for (const own of [false, true]) {
    ready(client);
    const taken = takes(raid, client, () => {
      const hit = new core.HitDamage(20, own ? core.HitMask.RED : core.HitMask.GREEN);
      if (own) hit.selfInflicted = true;
      client.player.getCombat().getHitQueue().addPendingDamage([hit]);
    });
    assert.deepEqual(taken, { hp: 20, prayer: 0, total: 20, room: 20 }, own ? "their own" : "poison");
  }
});

test("without Deadly Prayers the raid's damage counts and drains nothing", async (t) => {
  const { raid, client } = await inRoom(t, "SCABARAS_BOSS", []);
  ready(client);
  assert.deepEqual(takes(raid, client, () => TombsShared.damage(client.player, 47)), { hp: 47, prayer: 0, total: 47, room: 47 });
});

// ---------------------------------------------------------------- Quiet Prayers

/** The same attack with and without the invocation, prayed against: [without, with]. */
async function bothWays(t, key, style, attack, wait) {
  const taken = [];
  for (const invocations of [[], ["QUIET_PRAYERS"]]) {
    const { raid, room, client } = await inRoom(t, key, invocations);
    const factor = room.damageFactor();
    ready(client, style);
    taken.push({ ...takes(raid, client, () => attack(room, client), wait), factor });
  }
  return taken;
}

/** `through` of the attack's highest hit, 10% more of it with the invocation. */
function letsThrough([without, withIt], base, through) {
  const hit = (factor, share) => Math.floor(Math.floor(base * factor) * share);
  assert.deepEqual([without.hp, withIt.hp], [hit(without.factor, through), hit(withIt.factor, through + 0.1)]);
  assert.ok(withIt.hp > without.hp);
}

test("Quiet Prayers: Kephri's fireball", async (t) => {
  letsThrough(await bothWays(t, "SCABARAS_BOSS", "magic", (room, { player }) => room.fireballHit(player, "a fireball")), 24, 1 / 3);
});

test("Quiet Prayers: the spitting scarab", async (t) => {
  letsThrough(await bothWays(t, "SCABARAS_BOSS", "ranged", (room, { player }) => {
    room.tickSpitter(room.kephri, { attackTicks: 1 }, [player]);
  }, 5), 10, 0.2);
});

test("Quiet Prayers: the arcane scarab", async (t) => {
  letsThrough(await bothWays(t, "SCABARAS_BOSS", "magic", (room, { player }) => {
    room.tickArcane(room.kephri, { flying: 0, chargeDelay: 1, charges: 99, tileIndex: 0 }, [player]);
  }, 8), 66, 1 / 3);
});

test("Quiet Prayers: Akkha's unstable orbs, before their cap", async (t) => {
  const damage = [];
  for (const invocations of [[], ["QUIET_PRAYERS"]]) {
    const { room, client } = await inRoom(t, "HET_BOSS", invocations);
    room.maxHit = () => 20;
    ready(client, "magic");
    damage.push(room.unstableDamage(client.player, 1));
  }
  assert.deepEqual(damage, [15, 17]);
});

/** Phase two's Warden up and attacking, on nobody's clock but the test's. */
function warden(room) {
  room.raiseWarden();
  room.movingCanAttack = true;
}

test("Quiet Prayers: a tenth of the Wardens' divine attack lands through the right prayer, and nothing without it", async (t) => {
  const [without, withIt] = await bothWays(t, "WARDENS_P1", "magic", (room, client) => {
    warden(room);
    room.maxHit = () => 45;
    room.sendDivine({ style: "magic", message: "", sound: 208 });
    ready(client, "magic");
  }, 6);
  assert.deepEqual([without.hp, withIt.hp], [0, 4]);
});

test("Quiet Prayers: Kephri's phantom", async (t) => {
  const [without, withIt] = await bothWays(t, "WARDENS_P3", "magic", (room, client) => {
    room.prepare({ startCycle: 0, wardenId: core.NpcIdentifiers.ELIDINIS_WARDEN_7 });
    room.maxHit = () => 20;
    place(client, room.def.challenge);
    ready(client, "magic");
    room.kephriAttack({ npc: room.warden });
  }, 8);
  assert.deepEqual([without.hp, withIt.hp], [15, 17]);
});
