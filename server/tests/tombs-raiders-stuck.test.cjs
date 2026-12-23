// Run after `yarn build`: node --test tests/tombs-raiders-stuck.test.cjs
// Tombs of Amascut: nothing a raider does, or has done to them, leaves them or the party with no way on.
// - The Wardens: a second click on the Nexus door goes nowhere, and phase two's end takes everyone alive to the fight.
// - Akkha: one shadow a threshold is dispelled, also with a thrall or a second raider on another, so his last stand comes.
// - Zebak: whoever is in the water as he dies is put back on the island.
// - Scabaras: flipping a tile holds the raider for the flip only, however the challenge ends meanwhile.
// - Het: the mirrors of a raider who dies, logs out or leaves stand in the room again.
// Real engine: every plugin loaded, real logins, logouts and clicks through the connection, and World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("tombs-raiders-stuck");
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
const at = ({ player }) => { const l = player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const place = ({ player }, tile) => { player.moveTo(new core.Location(tile.x, tile.y, tile.z ?? 0)); ticks(1); };

async function logout(client) {
  client.player.getForcedLogoutTimer().start(0);
  client.player.getSession().getChannel().close();
  for (let i = 0; i < 20 && World.getPlayerByName(client.name); i++) World.process();
  assert.ok(!World.getPlayerByName(client.name), "logged out");
  await GameConstants.PLAYER_PERSISTENCE.flush();
}

/** Logs in again: the same name, a new Player. */
async function relog(client) {
  await logout(client);
  const back = login(client.name);
  ticks(8);
  return back;
}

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

/** A Tombs party in the lobby, all but the last `waiting` of them in the Nexus. */
async function tombs(t, size, { waiting = 0 } = {}) {
  const party = await clients(size, "tombs", LOBBY);
  const lobby = TombsParties.createParty(party[0].player);
  for (const { player } of party.slice(1)) lobby.addPlayer(player);
  const raid = Tombs.begin(party[0].player);
  assert.ok(raid, "the raid begins");
  for (const { player } of party.slice(0, size - waiting)) raid.enterRoom(player, "MAIN_HALL", { leaderOnly: false });
  ticks(8);
  t.after(() => {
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

const WARDENS_DOOR = { id: 46168, x: 3548, y: 5134 };
const FINAL_ARENA = { x: 3937, y: 5164, z: 1 };
const MIRROR_TILES = [[3675, 5271], [3675, 5289], [3689, 5285]];
const MIRROR = 45455;

const loadMap = ({ player }) => core.RegionManager.loadMapFiles(player.getLocation().getX(), player.getLocation().getY(), true);

/** An object click as the client sends it, without waiting for what it does. */
async function click(client, { id, x, y }, option) {
  loadMap(client);
  const clickType = core.ObjectDefinition.forPlayer(id, client.player).getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `object ${id} offers ${option}`);
  await client.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
}

function dies(raid, client) {
  client.player.setHitpoints(0);
  for (let i = 0; i < 12 && !raid.member(client.player).ghost; i++) ticks(1);
  assert.equal(raid.member(client.player).ghost, true, "a ghost while the fight goes on");
}

const canMove = ({ player }) => !player.getMovementQueue().isMovementBlocked();

// ---------------------------------------------------------------- the Wardens

test("a second click on the Wardens' door doesn't skip their first room", async (t) => {
  const { raid, party } = await tombs(t, 3);
  for (const path of TombsShared.PATHS) raid.completePath(path.key);
  raid.startTimer({ announce: false });
  raid.buildRoom("MAIN_HALL");
  const [leader] = party;
  place(leader, { x: 3549, y: 5137 });
  await click(leader, WARDENS_DOOR, "Quick-Enter");
  for (let i = 0; i < 10 && raid.roomKey === "MAIN_HALL"; i++) ticks(1);
  assert.equal(raid.roomKey, "WARDENS_P1");
  assert.equal(at(leader)[0] < 3600, true, "still fading out of the Nexus");
  await click(leader, WARDENS_DOOR, "Quick-Enter");
  ticks(12);
  assert.equal(raid.roomKey, "WARDENS_P1");
  assert.equal(raid.room.key === "WARDENS_P1" && !raid.room.destroyed, true, "the room stands");
  assert.equal(at(leader)[2], 1);
  assert.equal(at(leader)[0] >= 3792 && at(leader)[0] <= 3825, true, "and the leader is in it");
});

test("phase two's end takes a raider waiting in the corridor to the last fight, and the dead to the ledge", async (t) => {
  const { raid, party: [fighter, waiting, dead] } = await tombs(t, 3);
  const room = begin(raid, [fighter, waiting, dead], "WARDENS_P1");
  place(waiting, room.def.spawn);
  assert.equal(room.inChallenge(waiting.player), false);
  dies(raid, dead);
  room.toFinalPhase();
  ticks(8);
  const final = raid.room;
  assert.equal(final.key, "WARDENS_P3");
  assert.deepEqual(at(fighter), [FINAL_ARENA.x, FINAL_ARENA.y, FINAL_ARENA.z]);
  assert.equal(final.inChallenge(waiting.player), true, "in the fight");
  assert.equal(final.inChallenge(dead.player), false, "a ghost only watches");
  assert.equal(raid.member(dead.player).ghost, true);
  // Everyone who can fight is down: the party has failed.
  const wipes = raid.teamDeaths;
  dies(raid, fighter);
  assert.equal(raid.teamDeaths, wipes, "one still stands");
  waiting.player.setHitpoints(0);
  ticks(12);
  assert.equal(raid.teamDeaths > wipes || raid.over, true);
});

test("a raider coming from the Nexus after phase two joins the last fight", async (t) => {
  const { raid, party: [leader, late] } = await tombs(t, 2);
  begin(raid, [leader], "WARDENS_P1").toFinalPhase();
  ticks(8);
  raid.enterRoom(late.player, raid.roomKey, { leaderOnly: false });
  ticks(8);
  assert.equal(raid.room.inChallenge(late.player), true);
  // Back from a logout they are dead, as ever, and wait on the ledge.
  const back = await relog(late);
  assert.equal(raid.member(back.player).ghost, true);
  assert.equal(raid.room.inChallenge(back.player), false);
});

// ---------------------------------------------------------------- Akkha

const strike = (npc, amount, set = () => {}) => {
  const hit = new core.HitDamage(amount, core.HitMask.RED);
  set(hit);
  npc.getCombat().getHitQueue().addPendingDamage([hit]);
};

test("Akkha: one shadow a threshold is dispelled, whatever is on its way to another", async (t) => {
  const { raid, party } = await tombs(t, 3);
  const room = begin(raid, party, "HET_BOSS");
  ticks(2);
  room.spawnShadows(true);
  const [first, second, third] = room.shadows;
  for (const shadow of [first, second]) shadow.setHitpoints(1);
  strike(first, 1);
  ticks(2);
  assert.deepEqual([...room.dispelled], [0]);
  assert.equal(second.__toaShadow.immune, true);
  // A hit that was already on its way, and a thrall's, which no hit rule sees.
  strike(second, 5);
  strike(second, 3, (hit) => hit.setOrigin?.("thrall"));
  ticks(4);
  assert.equal(second.getHitpoints(), 1, "shielded");
  assert.deepEqual([...room.dispelled], [0]);
  const thrall = (target) => { const event = { player: party[1].player, thrall: { getId: () => 10878 }, target, cancelled: false }; PM.emitCustomEvent("magic:thrall-attack", event); return event.cancelled; };
  assert.equal(thrall(third), true, "a thrall can't hurt a shielded shadow");
});

test("Akkha: two shadows that fall in the same tick count as one, and four thresholds are never used up", async (t) => {
  const { raid, party } = await tombs(t, 3);
  const room = begin(raid, party, "HET_BOSS");
  ticks(2);
  for (let threshold = 0; threshold < 4; threshold++) {
    room.spawnShadows(threshold === 0);
    const open = room.shadows.filter((shadow) => !shadow.__toaShadow.immune);
    assert.equal(open.length, 4 - threshold, "a fresh quadrant is left");
    for (const shadow of open.slice(0, 2)) { shadow.setHitpoints(1); strike(shadow, 1); }
    ticks(6);
    assert.equal(room.dispelled.size, threshold + 1);
  }
});

// ---------------------------------------------------------------- Zebak

test("Zebak: a raider in the water as he dies is back on the island, and one on it stays where they are", async (t) => {
  const { raid, party: [swimmer, other] } = await tombs(t, 2);
  const room = begin(raid, [swimmer, other], "CRONDIS_BOSS");
  place(other, { x: 3936, y: 5409 });
  place(swimmer, { x: 3936, y: 5420 });
  room.startSwimming(swimmer.player);
  room.complete();
  ticks(2);
  assert.equal(room.isSwimming(swimmer.player), false);
  const { challenge } = room.def;
  assert.deepEqual(at(swimmer), [challenge.x, challenge.y, challenge.z]);
  assert.deepEqual(at(other), [3936, 5409, 0]);
});

// ---------------------------------------------------------------- Scabaras

for (const [how, end] of [["is completed", (room) => room.complete()], ["is torn down", (room) => room.raid.buildRoom("MAIN_HALL")]]) {
  test(`Scabaras: flipping a tile as the challenge ${how} doesn't root the raider`, async (t) => {
    const { raid, party } = await tombs(t, 2);
    const room = begin(raid, party, "SCABARAS_PUZZLE");
    const [flipper] = party;
    place(flipper, { x: 3539, y: 5272 });
    room.flipTablet(flipper.player, new core.Location(3540, 5272, 0));
    assert.equal(canMove(flipper), false, "busy with the tile");
    end(room);
    ticks(8);
    assert.equal(canMove(flipper), true);
    assert.equal(flipper.lines.some((line) => /flip the tile over/.test(line)), false, "nothing is flipped any more");
  });
}

test("Scabaras: a tile flipped in time still holds the raider for the flip, and turns", async (t) => {
  const { raid, party } = await tombs(t, 2);
  const room = begin(raid, party, "SCABARAS_PUZZLE");
  const [flipper] = party;
  const { x, y } = room.base("LIGHT");
  place(flipper, { x: x + 1, y: y + 1 });
  room.flipTablet(flipper.player, new core.Location(x + 1, y + 1, 0));
  assert.equal(canMove(flipper), false);
  ticks(8);
  assert.equal(canMove(flipper), true);
  assert.equal(flipper.lines.some((line) => /manage to flip the tile over/.test(line)), true);
});

// ---------------------------------------------------------------- Het

const MIRROR_ITEM = 27296;
const mirrorsStanding = (room) => [...room.layout.values()].filter((entry) => entry.id === MIRROR).length;
const mirrorsHeld = ({ player }) => player.getInventory().getAmount(MIRROR_ITEM);

function takes(raid, client, [x, y]) {
  const object = core.MapObjects.get(MIRROR, new core.Location(x, y, 0), client.player.getPrivateArea());
  assert.ok(object, `a mirror at ${x},${y}`);
  raid.room.useMirror(client.player, object, "Pick-up");
}

const WAYS_OUT = [
  ["dies", (raid, client) => dies(raid, client)],
  ["logs out", (_raid, client) => logout(client)],
  ["logs out with an escape crystal", (_raid, client) => {
    client.player.getInventory().adds(TombsShared.escapeCrystalId(), 1);
    return logout(client);
  }],
  ["teleports out", (raid, client) => { raid.leave(client.player, { teleport: true }); ticks(8); }],
];
for (const [how, goes] of WAYS_OUT) {
  test(`Het: the mirrors of a raider who ${how} stand in the room again`, async (t) => {
    const { raid, party: [carrier, other, third] } = await tombs(t, 3);
    const room = begin(raid, [carrier, other, third], "HET_PUZZLE");
    for (const tile of MIRROR_TILES) takes(raid, carrier, tile);
    assert.deepEqual([mirrorsHeld(carrier), mirrorsStanding(room)], [3, 0]);
    // Somebody stands where one goes back.
    place(third, { x: MIRROR_TILES[0][0], y: MIRROR_TILES[0][1] });
    await goes(raid, carrier);
    ticks(2);
    assert.equal(mirrorsStanding(room), 3);
    assert.deepEqual(MIRROR_TILES.map(([x, y]) => room.layout.get(`${x},${y}`)?.id), [MIRROR, MIRROR, MIRROR]);
    assert.notDeepEqual(at(third).slice(0, 2), MIRROR_TILES[0], "pushed off its tile, as by a rising wall");
    takes(raid, other, MIRROR_TILES[1]);
    assert.equal(mirrorsHeld(other), 1, "and can be taken");
    if (how !== "logs out") return;
    const back = login(carrier.name);
    ticks(8);
    assert.equal(mirrorsHeld(back), 0, "never a fourth");
  });
}

test("Het: mirrors elsewhere in the room stay there, and none comes back after a strike", async (t) => {
  const { raid, party: [carrier, other] } = await tombs(t, 2);
  const room = begin(raid, [carrier, other], "HET_PUZZLE");
  takes(raid, carrier, MIRROR_TILES[0]);
  takes(raid, other, MIRROR_TILES[1]);
  // The other's stands on the carrier's spot now.
  other.player.getInventory().delete(MIRROR_ITEM, 1);
  room.placeLayout({ x: MIRROR_TILES[0][0], y: MIRROR_TILES[0][1], z: 0 }, MIRROR, 11, 0);
  dies(raid, carrier);
  assert.equal(mirrorsStanding(room), 3);
  assert.equal(room.layout.get(MIRROR_TILES[0].join(",")).rotation, 0, "not replaced");
  assert.equal(room.layout.get(MIRROR_TILES[1].join(","))?.id, MIRROR, "the next free place");
  raid.revive(carrier.player);
  takes(raid, carrier, MIRROR_TILES[1]);
  room.weaken();
  carrier.player.getInventory().adds(MIRROR_ITEM, 1);
  room.onPlayerOut(carrier.player);
  ticks(2);
  assert.deepEqual([mirrorsHeld(carrier), mirrorsStanding(room)], [0, 0], "the next layout brings its own");
});
