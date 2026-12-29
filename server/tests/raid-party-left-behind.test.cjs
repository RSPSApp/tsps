// Run after `yarn build`: node --test tests/raid-party-left-behind.test.cjs
// A raid party doesn't move as one: somebody goes first, somebody is away, somebody never went in.
// - Tombs of Amascut: the way out of a beaten room works for the second player as for the first; a member who died and
//   logged out stands up if the party has won meanwhile; one who never went in leaves the raid where they stand.
// - A relog, a death or a late answer to a question leaves the party's raid as it is.
// - Whoever is logged out as the raid's loot is settled has their own place and roll, waiting for them; the rest have what
//   they would have with everyone there.
// - Theatre of Blood: Verzik's treasure room door stays for the second player, and a vault chest for whoever relogs.
// Real engine: every plugin loaded, real logins, logouts and clicks through the connection, and World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("raid-party-left-behind");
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
const Theatre = require("../plugins/minigames/tob/RaidState.TheatreOfBlood");
const TheatreParties = require("../plugins/minigames/tob/Parties.TheatreOfBlood");
const TombsRewards = require("../plugins/minigames/toa/Loot.TombsOfAmascut");
const TheatreRewards = require("../plugins/minigames/tob/Rewards.TheatreOfBlood");
const TheatreShared = require("../plugins/minigames/tob/Shared.TheatreOfBlood");

// Assertions compare names, ids and booleans: printing a player or a raid that differs takes gigabytes.
const LOBBY = TombsShared.LOBBY_RETURN;
const VARROCK = { x: 3212, y: 3424, z: 0 };
const SHARK = 385;
const WARDENS_CRYSTAL = { x: 3936, y: 5154 };
const LEFT_LOBBY = "You have left the lobby, so you have been removed from your party.";
let core;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  core.RegionManager.init();
  for (const { x, y } of [LOBBY, VARROCK, TheatreShared.OUTSIDE]) core.RegionManager.loadMapFiles(x, y, true);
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
    client.player.getInventory().adds(SHARK, 3);
    place(client, tile);
    return client;
  });
  await new Promise(setImmediate); // a new account's character designer and Ironman choice open after the login
  for (const { player } of party) PM.emitCustomEvent("account:skip-onboarding", { player });
  return party;
}

const npcFor = ({ player }, name) => [...World.getNpcs()].find((npc) => npc
  && npc.getArea?.() === player.getArea() && npc.getCurrentDefinition(player)?.getName?.() === name);

/** The map around the player, as the server has it loaded wherever one stands. */
const loadMap = ({ player }) => core.RegionManager.loadMapFiles(player.getLocation().getX(), player.getLocation().getY(), true);

/** A click on an NPC, as the client sends it: true if there was one to click. */
async function clickNpc(client, name, option) {
  const npc = npcFor(client, name);
  if (!npc) return false;
  loadMap(client);
  const clickType = npc.getCurrentDefinition(client.player).getActions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${name} offers ${option}`);
  assert.equal(client.player.busy(), false, `${client.name} is free to click`);
  await client.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
  ticks(20);
  return true;
}

/** A click on an object the player's area holds: true if it is there. */
async function clickObject(client, id, { x, y }, option) {
  const { player } = client;
  loadMap(client);
  const tile = new core.Location(x, y, player.getLocation().getZ());
  if (!core.MapObjects.get(id, tile, player.getPrivateArea())) return false;
  const clickType = core.ObjectDefinition.forPlayer(id, player).getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `object ${id} offers ${option}: ${core.ObjectDefinition.forPlayer(id, player).getInteractions()}`);
  assert.equal(player.busy(), false, `${client.name} is free to click`);
  await client.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
  ticks(20);
  return true;
}

// ---------------------------------------------------------------- Tombs of Amascut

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

const roomOf = (raid, { player }) => raid.roomFor(player)?.key ?? null;
const eats = async (client) => {
  client.player.setHitpoints(50);
  const slot = client.player.getInventory().getSlotForItemId(SHARK);
  await client.connection.dispatch([{ type: "inventory_action", slot, itemId: SHARK, widgetId: 149 << 16, option: "Eat", optionIndex: 1 }]);
  ticks(3);
  return client.player.getHitpoints() > 60;
};

for (const boss of ["CRONDIS_BOSS", "SCABARAS_BOSS", "HET_BOSS", "APMEKEN_BOSS"]) {
  test(`Tombs of Amascut, ${boss}: Osmumten waits for the whole party, whoever leaves first`, async (t) => {
    for (const leaderFirst of [true, false]) {
      const { raid, party } = await tombs(t, 3);
      begin(raid, party, boss).complete();
      ticks(2);
      const [first, second, third] = leaderFirst ? party : [...party].reverse();
      assert.equal(await clickNpc(first, "Osmumten", "Talk-to"), true);
      assert.equal(roomOf(raid, first), "MAIN_HALL");
      assert.equal(roomOf(raid, second), null, "still in the boss's room");
      assert.equal(await clickNpc(second, "Osmumten", "Talk-to"), true, "he is there for the second");
      assert.equal(roomOf(raid, second), "MAIN_HALL");
      assert.equal(await clickNpc(third, "Osmumten", "Talk-to"), true, "and for the last");
      assert.equal(raid.hasStragglers(), false, "the party is together again");
      raid.dispose();
    }
  });
}

test("Tombs of Amascut: Osmumten takes a member left behind to the party, not the party back to the Nexus", async (t) => {
  const { raid, party: [leader, other] } = await tombs(t, 2);
  begin(raid, [leader, other], "HET_BOSS").complete();
  ticks(2);
  raid.enterRoom(leader.player, "SCABARAS_PUZZLE");
  ticks(8);
  const room = raid.room;
  assert.equal(await clickNpc(other, "Osmumten", "Talk-to"), true);
  assert.equal(raid.room === room && !room.destroyed, true, "the party's room stands");
  assert.deepEqual([roomOf(raid, leader), roomOf(raid, other)], ["SCABARAS_PUZZLE", "SCABARAS_PUZZLE"]);
});

test("Tombs of Amascut: the Wardens' crystal takes the whole party to the burial chamber, one by one", async (t) => {
  const { raid, party } = await tombs(t, 2);
  const { TELEPORT_CRYSTAL_3 } = core.ObjectIdentifiers;
  begin(raid, party, "WARDENS_P3").complete();
  ticks(30);
  for (const client of party) {
    place(client, { x: 3936, y: 5159, z: 1 });
    assert.equal(await clickObject(client, TELEPORT_CRYSTAL_3, WARDENS_CRYSTAL, "Use"), true, "the crystal stands");
    assert.equal(roomOf(raid, client), "REWARD");
  }
});

test("Tombs of Amascut: a member who died and logged out is up again if the party has won, and dead if not", async (t) => {
  for (const won of [true, false]) {
    const { raid, party: [leader, dead] } = await tombs(t, 2);
    const room = begin(raid, [leader, dead], "APMEKEN_BOSS");
    dead.player.setHitpoints(0);
    for (let i = 0; i < 12 && !raid.member(dead.player).ghost; i++) ticks(1);
    assert.equal(raid.member(dead.player).ghost, true, "a ghost while the fight goes on");
    await logout(dead);
    if (won) room.complete();
    const back = login(dead.name);
    ticks(8);
    assert.equal(roomOf(raid, back), "APMEKEN_BOSS", "back with the party");
    assert.equal(raid.member(back.player).ghost, !won);
    assert.equal(back.player.getNpcTransformationId() === -1, won, "their own body");
    assert.equal(await eats(back), won, "can eat");
    assert.equal(await clickNpc(back, "Osmumten", "Talk-to") && roomOf(raid, back) === "MAIN_HALL", won, "can go on");
    raid.dispose();
  }
});

test("Tombs of Amascut: a wipe while a dead member is away leaves them standing for the next attempt", async (t) => {
  const { raid, party: [leader, dead] } = await tombs(t, 2);
  const room = begin(raid, [leader, dead], "APMEKEN_BOSS");
  dead.player.setHitpoints(0);
  for (let i = 0; i < 12 && !raid.member(dead.player).ghost; i++) ticks(1);
  await logout(dead);
  leader.player.setHitpoints(0);
  ticks(20);
  assert.equal(room.isStarted(), false, "the attempt is over");
  const back = login(dead.name);
  ticks(8);
  assert.equal(raid.member(back.player).ghost, false);
  assert.equal(await eats(back), true);
});

const CONTAINER = 27295;
const containers = ({ player }) => player.getInventory().getAmount(CONTAINER);
const floorContainers = ({ player }) => core.World.getItems().filter((ground) => ground.getItem().getId() === CONTAINER
  && ground.getOwner() === player.getUsername()).length;

test("Path of Crondis: a failed attempt leaves the container, emptied; growing the palm or leaving takes it", async (t) => {
  const { raid, party: [leader, other] } = await tombs(t, 2);
  const room = begin(raid, [leader, other], "CRONDIS_PUZZLE");
  leader.player.getInventory().adds(CONTAINER, 1);
  room.setWater(leader.player, 100);
  assert.equal(floorContainers(leader), 2);
  for (const { player } of [leader, other]) player.setHitpoints(0);
  ticks(25);
  assert.equal(room.isStarted(), false, "the attempt is over");
  assert.deepEqual([containers(leader), containers(other)], [1, 0], "whoever had one still has it");
  assert.equal(room.waterOf(leader.player), 0, "with no water in it");
  assert.deepEqual([floorContainers(leader), floorContainers(other)], [2, 2], "the pair on the floor is not doubled");
  room.start();
  other.player.getInventory().adds(CONTAINER, 1);
  await logout(other);
  room.complete();
  ticks(2);
  assert.deepEqual([containers(leader), floorContainers(leader)], [0, 0], "grown: none left");
  const back = login(other.name);
  ticks(8);
  assert.deepEqual([containers(back), floorContainers(back)], [0, 0], "nor for a member back from a logout");
  raid.dispose();
});

test("Path of Crondis: a member back from a logout keeps the container only while the party is still there", async (t) => {
  const { raid, party: [leader, other] } = await tombs(t, 2);
  const room = begin(raid, [leader, other], "CRONDIS_PUZZLE");
  other.player.getInventory().adds(CONTAINER, 1);
  await logout(other);
  const back = login(other.name);
  ticks(8);
  assert.equal(containers(back), 1, "the palm is not grown yet");
  await logout(back);
  room.complete();
  ticks(2);
  assert.ok(raid.enterRoom(leader.player, "MAIN_HALL", { leaderOnly: false }));
  ticks(2);
  assert.equal(raid.roomKey, "MAIN_HALL");
  const later = login(other.name);
  ticks(8);
  assert.equal(containers(later), 0, "the party has gone on");
  raid.dispose();
});

test("Path of Crondis: a container kept through a failed attempt stays in the tombs", async (t) => {
  const { raid, party: [leader, other] } = await tombs(t, 2);
  begin(raid, [leader, other], "CRONDIS_PUZZLE");
  for (const { player } of [leader, other]) { player.getInventory().adds(CONTAINER, 1); player.setHitpoints(0); }
  ticks(25);
  assert.deepEqual([containers(leader), containers(other)], [1, 1]);
  raid.leave(leader.player, { teleport: true });
  ticks(8);
  assert.equal(containers(leader), 0, "left behind");
  raid.fail();
  ticks(8);
  assert.equal(containers(other), 0, "and as the raid fails");
});

/** A pickup as the client sends it: stood on the tile, the first floor container the player sees. */
function pickUp(client) {
  const { player } = client;
  const ground = core.World.getItems().find((item) => item.getItem().getId() === CONTAINER && item.getOwner() === player.getUsername());
  assert.ok(ground, "a container to take");
  place(client, { x: ground.getPosition().getX(), y: ground.getPosition().getY(), z: ground.getPosition().getZ() });
  core.ItemOnGroundManager.pickup(player, ground);
  ticks(1);
}

test("Path of Crondis: a member who logs back in finds the pair lying, takes one if they hold none, and none is doubled", async (t) => {
  const { raid, party: [leader, other] } = await tombs(t, 2);
  const room = begin(raid, [leader, other], "CRONDIS_PUZZLE");
  const name = other.name;
  assert.deepEqual([floorContainers(leader), floorContainers(other)], [2, 2]);
  let back = await relog(other);
  assert.equal(floorContainers(back), 2, "after one relog in the room");
  back = await relog(back);
  assert.equal(floorContainers(back), 2, "after a second");
  pickUp(back);
  assert.equal(containers(back), 1, "a returning member takes one when they hold none");
  pickUp(back);
  assert.equal(containers(back), 1, "and not a second while they hold one");
  for (const { player } of [leader, back]) player.setHitpoints(0);
  ticks(25);
  assert.equal(room.isStarted(), false, "the attempt is over");
  assert.deepEqual([floorContainers(leader), floorContainers(back), containers(back)], [2, 2, 1], "after a failed attempt");
  room.start();
  room.complete();
  ticks(2);
  assert.deepEqual([floorContainers(leader), core.World.getItems().filter((ground) => ground.getOwner() === name
    && ground.getItem().getId() === CONTAINER).length, containers(back)], [0, 0, 0], "grown: every pair and container goes");
  raid.dispose();
});

test("Path of Crondis: a member out at the wipe has the one pair when they return for the next attempt", async (t) => {
  const { raid, party: [leader, other] } = await tombs(t, 2);
  const room = begin(raid, [leader, other], "CRONDIS_PUZZLE");
  const name = other.name;
  other.player.getInventory().adds(CONTAINER, 1);
  await logout(other);
  leader.player.setHitpoints(0);
  ticks(25);
  assert.equal(room.isStarted(), false, "the attempt is over");
  const back = login(name);
  ticks(8);
  assert.deepEqual([floorContainers(back), containers(back)], [2, 1], "the pair is not placed again, the container is kept");
  raid.dispose();
  ticks(2);
  assert.equal(core.World.getItems().filter((ground) => ground.getOwner() === name
    && ground.getItem().getId() === CONTAINER).length, 0, "nothing lies on once the instance ends");
});
/** The leader's "Yes, abandon any stragglers." at the first path. */
async function abandon(raid, leader) {
  raid.abandonPrompt(leader.player, "Do you wish to proceed", () => {});
  const options = core.MultiChatboxPrompt.getPending(leader.player)?.options ?? [];
  const choice = options.indexOf("Yes, abandon any stragglers.") + 1;
  assert.ok(choice > 0, "asked");
  await leader.connection.dispatch([{ type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: choice }]);
  ticks(12);
}

function assertOut(raid, lobby, client) {
  assert.ok(Tombs.raidOf(client.player) === null, "out of the raid");
  assert.equal(raid.players.includes(client.player), false);
  assert.equal(lobby.players.includes(client.player), false, "and of the party");
  assert.ok(TombsParties.currentParty(client.player) === null, "free to join another");
  assert.equal(raid.hasStragglers(), false, "nobody left to wait for");
}

test("Tombs of Amascut: a member who never went in is left where they stand when the party moves on", async (t) => {
  const { raid, lobby, party: [leader, waiting] } = await tombs(t, 2, { waiting: 1 });
  const spot = { x: LOBBY.x + 4, y: LOBBY.y + 6 };
  place(waiting, spot);
  waiting.player.setHitpoints(40);
  assert.equal(raid.hasStragglers(), true);
  await abandon(raid, leader);
  assert.deepEqual(at(waiting), [spot.x, spot.y, 0]);
  assert.equal(waiting.player.getHitpoints(), 40);
  assert.ok(waiting.lines.includes("Your party moved on without you."));
  assertOut(raid, lobby, waiting);
  assert.equal(raid.over, false, "the leader raids on");
});

test("Tombs of Amascut: a member who did go in is still taken out when the party moves on", async (t) => {
  const { raid, lobby, party: [leader, behind] } = await tombs(t, 2);
  raid.enterRoom(leader.player, "HET_PUZZLE");
  ticks(8);
  await abandon(raid, leader);
  assert.equal(TombsShared.inLobby(behind.player.getLocation()), true);
  assertOut(raid, lobby, behind);
});

test("Tombs of Amascut: leaving the lobby takes a member who never went in out of the party and its raid", async (t) => {
  const { raid, lobby, party: [leader, waiting] } = await tombs(t, 2, { waiting: 1 });
  waiting.player.moveTo(new core.Location(VARROCK.x, VARROCK.y, VARROCK.z));
  ticks(3);
  assert.equal(waiting.lines.filter((line) => line === LEFT_LOBBY).length, 1);
  assertOut(raid, lobby, waiting);
  await abandon(raid, leader);
  assert.deepEqual(at(waiting), [VARROCK.x, VARROCK.y, VARROCK.z], "nothing of the raid reaches them");
});

test("Tombs of Amascut: a logout in the lobby does the same, and in the tombs keeps their place", async (t) => {
  const { raid, lobby, party: [leader, inside, waiting] } = await tombs(t, 3, { waiting: 1 });
  const back = await relog(waiting);
  assertOut(raid, lobby, back);
  const inAgain = await relog(inside);
  assert.equal(roomOf(raid, inAgain), "MAIN_HALL");
  assert.equal(raid.leader === leader.player, true);
});

test("Tombs of Amascut: the raid ends with its last member, also if that one never went in", async (t) => {
  const { raid, party: [leader, waiting] } = await tombs(t, 2, { waiting: 1 });
  raid.leave(leader.player, { teleport: true });
  ticks(8);
  assert.equal(raid.over, false, "the other may still go in");
  await logout(waiting);
  assert.equal(raid.over, true);
});

// ---------------------------------------------------------------- Theatre of Blood

const DOOR = TheatreShared.ROOMS.VERZIK.exit;
const chestTile = (slot) => TheatreRewards.CHESTS[slot];

/** A Theatre party that has beaten Verzik, standing in her arena, the treasure room open. */
async function beatVerzik(t, size, mode = "normal") {
  const party = await clients(size, "theatre", TheatreShared.OUTSIDE);
  const group = TheatreParties.create(party[0].player);
  group.mode = mode;
  for (const { player } of party.slice(1)) { group.apply(player); group.accept(player); }
  const raid = Theatre.begin(party[0].player);
  raid.buildRoom("VERZIK");
  for (const { player } of party) raid.enter(player);
  ticks(6);
  raid.room.start();
  raid.room.complete();
  ticks(6);
  for (const client of party) place(client, { x: DOOR.x + 1, y: DOOR.y - 3 });
  t.after(() => {
    for (const player of World.getPlayers()) if (player) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
    ticks(3);
    raid.dispose();
  });
  return { raid, party };
}

const inRoom = (raid, { player }) => raid.member(player).roomKey;
const openDoor = (client) => clickObject(client, DOOR.id, DOOR, "Enter");

for (const mode of ["entry", "normal", "hard"]) {
  test(`Theatre of Blood, ${mode}: Verzik's treasure room door stays until everyone is through`, async (t) => {
    const { raid, party } = await beatVerzik(t, 3, mode);
    for (const [index, client] of party.entries()) {
      assert.equal(await openDoor(client), true, `the door is there for player ${index + 1}`);
      assert.equal(inRoom(raid, client), "REWARDS");
      const { x, y, id } = chestTile(index);
      client.lines.length = 0;
      place(client, { x: x + 1, y: y - 1 });
      assert.equal(await clickObject(client, id, { x, y }, "Open"), true);
      assert.equal(client.lines.includes("This isn't your chest!"), false, "their own chest opens");
      assert.equal(client.player.getInterfaceId(), 23, "and shows its loot");
    }
    raid.dispose();
    ticks(1);
    assert.equal(!!core.MapObjects.get(DOOR.id, new core.Location(DOOR.x, DOOR.y, DOOR.z), raid.area), false, "gone with the raid");
  });
}

test("Theatre of Blood: a player who relogs in the vault still has their own chest, and only that one", async (t) => {
  const { raid, party } = await beatVerzik(t, 2);
  for (const client of party) await openDoor(client);
  const back = await relog(party[1]);
  assert.equal(inRoom(raid, back), "REWARDS");
  assert.equal(back.player.getPacketSender().getVarbit(chestTile(1).varbit) >= 2, true, "the client draws it as theirs");
  for (const slot of [0, 1]) {
    const { x, y, id } = chestTile(slot);
    back.lines.length = 0;
    place(back, { x: x + 1, y: y - 1 });
    assert.equal(await clickObject(back, id, { x, y }, "Open"), true);
    assert.equal(back.lines.includes("This isn't your chest!"), slot === 0, `chest ${slot + 1}`);
  }
  // Unclaimed rewards are lost on logging out (Wiki), so theirs is empty now.
  assert.ok(back.lines.includes("Your reward chest is empty."));
});

// ---------------------------------------------------------------- a relog, or a late answer

const theatreLoot = ({ player }) => (player.getAttribute("tob:loot") ?? []).map(({ id, amount }) => `${id}x${amount}`).join();
const sharks = ({ player }) => player.getInventory().getAmount(SHARK);

for (const mode of ["entry", "normal", "hard"]) {
  test(`Theatre of Blood, ${mode}: a relog in the arena after the raid is won keeps the raid as it is`, async (t) => {
    for (const size of [2, 4]) {
      const { raid, party } = await beatVerzik(t, size, mode);
      await openDoor(party[0]);
      const vault = raid.room;
      party[0].player.setAttribute("tob:loot", null); // taken
      const others = party.slice(2).map(theatreLoot);
      for (let i = 1; i < size; i++) {
        party[i] = await relog(party[i]);
        assert.equal(raid.over, false, "the raid goes on");
        assert.equal(raid.room === vault && !vault.destroyed, true, "in the same vault");
        assert.equal(inRoom(raid, party[i]), "REWARDS");
        const { jailed, deaths } = raid.member(party[i].player);
        assert.deepEqual([jailed, deaths, sharks(party[i])], [false, 0, 3], "not a death");
        assert.equal(theatreLoot(party[0]), "", "the first's chest stays empty");
        if (i === 1) assert.deepEqual(party.slice(2).map(theatreLoot), others);
      }
      raid.dispose();
      ticks(1);
    }
  });

  test(`Theatre of Blood, ${mode}: a member who died and logged out joins the party in the vault`, async (t) => {
    const party = await clients(3, "fallen", TheatreShared.OUTSIDE);
    const group = TheatreParties.create(party[0].player);
    group.mode = mode;
    for (const { player } of party.slice(1)) { group.apply(player); group.accept(player); }
    const raid = Theatre.begin(party[0].player);
    t.after(() => raid.dispose());
    raid.buildRoom("VERZIK");
    for (const { player } of party) raid.enter(player);
    ticks(6);
    raid.room.start();
    raid.jail(party[2].player, raid.room);
    await logout(party[2]);
    raid.room.complete();
    ticks(6);
    for (const client of party.slice(0, 2)) place(client, { x: DOOR.x + 1, y: DOOR.y - 3 });
    await openDoor(party[0]);
    const vault = raid.room;
    const back = login(party[2].name);
    ticks(8);
    assert.equal(raid.over, false);
    assert.equal(raid.room === vault, true, "in the same vault");
    assert.equal(inRoom(raid, back), "REWARDS");
    assert.equal(raid.member(back.player).jailed, false);
    assert.equal(sharks(back), 3);
  });
}

test("Theatre of Blood: the vault is settled once", async (t) => {
  const { raid, party } = await beatVerzik(t, 3);
  await openDoor(party[0]);
  await openDoor(party[1]);
  const { x, y, id } = chestTile(0);
  place(party[0], { x: x + 1, y: y - 1 });
  await clickObject(party[0], id, { x, y }, "Open");
  party[0].player.setAttribute("tob:loot", null);
  const before = party.map(theatreLoot);
  raid.buildRoom("REWARDS");
  assert.deepEqual(party.map(theatreLoot), before);
  assert.deepEqual(party.map(({ player }) => raid.room.slotOf(player)), [0, 1, 2]);
  assert.equal(raid.room.opened.has(0), true, "an opened chest stays open");
  assert.equal([32994, 41746].includes(raid.room.chests[0].getId()), true);
});

test("Theatre of Blood: a member who dies in the arena after the party went on is in the vault with them", async (t) => {
  const { raid, party } = await beatVerzik(t, 2);
  await openDoor(party[0]);
  party[1].player.setHitpoints(0);
  ticks(16);
  assert.equal(inRoom(raid, party[1]), "REWARDS");
  const { x, y, id } = chestTile(1);
  place(party[1], { x: x + 1, y: y - 1 });
  assert.equal(await clickObject(party[1], id, { x, y }, "Open"), true);
  assert.equal(party[1].player.getInterfaceId(), 23, "their chest opens");
});

test("Theatre of Blood: a logout in a fight is still a death", async (t) => {
  const { raid, party } = await beatVerzik(t, 2);
  raid.buildRoom("VERZIK");
  for (const { player } of party) raid.arrive(player, raid.room);
  raid.room.start();
  const back = await relog(party[1]);
  const { jailed, deaths } = raid.member(back.player);
  assert.deepEqual([jailed, deaths], [true, 1]);
});

const answer = async (client, option) => {
  const choice = (core.MultiChatboxPrompt.getPending(client.player)?.options ?? []).indexOf(option) + 1;
  assert.ok(choice > 0, `asked: ${option}`);
  await client.connection.dispatch([{ type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: choice }]);
  ticks(12);
};
/** A move ends the question: a late press of its first option reaches nothing. */
const answerAfterMove = async (client) => {
  assert.equal(core.MultiChatboxPrompt.getPending(client.player), null, "the question ended with the move");
  await client.connection.dispatch([{ type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: 1 }]);
  ticks(12);
};

/** The entrance's warning, up to its question. */
async function askedAtTheTombs(client) {
  place(client, { x: 3359, y: 9113, z: 0 });
  loadMap(client);
  ticks(5);
  await client.connection.dispatch([{ type: "object_option", id: 46089, x: 3357, y: 9112, clickType: 1 }]);
  ticks(15);
  await client.connection.dispatch([{ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 }]);
  ticks(1);
}

test("Tombs of Amascut: the entrance's question lets a waiting member in", async (t) => {
  const { raid, party: [, waiting] } = await tombs(t, 2, { waiting: 1 });
  await askedAtTheTombs(waiting);
  await answer(waiting, "Yes.");
  assert.equal(roomOf(raid, waiting), "MAIN_HALL");
});

test("Tombs of Amascut: the entrance's question is void once the party has moved on or the player has left the lobby", async (t) => {
  for (const leaves of [false, true]) {
    const { raid, party: [leader, second, waiting] } = await tombs(t, 3, { waiting: 1 });
    await askedAtTheTombs(waiting);
    if (leaves) waiting.player.moveTo(new core.Location(VARROCK.x, VARROCK.y, 0));
    else await abandon(raid, leader);
    ticks(2);
    const room = begin(raid, [leader, second], "HET_PUZZLE");
    const from = at(waiting);
    if (leaves) await answerAfterMove(waiting);
    else await answer(waiting, "Yes.");
    assert.equal(raid.room === room && !room.destroyed && room.isStarted(), true, "the party's room stands");
    assert.equal(raid.players.includes(waiting.player), false);
    assert.deepEqual(at(waiting), from);
    raid.dispose();
  }
});

test("Tombs of Amascut: a question about going on is void for a member the party has left behind", async (t) => {
  const { raid, party: [leader, other] } = await tombs(t, 2);
  begin(raid, [leader, other], "HET_PUZZLE").complete();
  raid.advance(other.player, false);
  raid.advance(leader.player, true);
  ticks(8);
  await abandon(raid, leader);
  const room = raid.room;
  room.start();
  await answerAfterMove(other);
  assert.equal(raid.players.includes(other.player), false);
  assert.equal(raid.room === room && !room.destroyed, true);
  assert.equal(TombsShared.inLobby(other.player.getLocation()), true);
});

test("Tombs of Amascut: a member who dies in a beaten room after the party went on is in the Nexus with them", async (t) => {
  const { raid, party } = await tombs(t, 3);
  begin(raid, party, "HET_BOSS").complete();
  ticks(2);
  for (const client of party.slice(0, 2)) assert.equal(await clickNpc(client, "Osmumten", "Talk-to"), true);
  const [leader, , dead] = party;
  dead.player.setHitpoints(0);
  ticks(16);
  assert.equal(roomOf(raid, dead), "MAIN_HALL");
  assert.equal(raid.hasStragglers(), false);
  const path = TombsShared.PATHS.find(({ key }) => !raid.pathsCompleted.includes(key));
  raid.room.choosePath(leader.player, path, true);
  ticks(8);
  assert.equal(roomOf(raid, leader), path.first);
  assert.equal(raid.players.includes(dead.player), true);
});

test("Tombs of Amascut: quitting for another party is void once their own has gone in", async (t) => {
  const party = await clients(2, "quit", LOBBY);
  const [other] = await clients(1, "quit", LOBBY);
  const lobby = TombsParties.createParty(party[0].player);
  lobby.addPlayer(party[1].player);
  const elsewhere = TombsParties.createParty(other.player);
  const { PARTY_OVERVIEW, PARTY_MANAGEMENT } = TombsShared.INTERFACE;
  const click = (group, child, slot) => party[1].connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: slot }]);
  TombsParties.stateOf(party[1].player).listed = [elsewhere];
  await click(PARTY_OVERVIEW, 16, 0);
  await click(PARTY_MANAGEMENT, 1, 4);
  ticks(1);
  const raid = Tombs.begin(party[0].player);
  t.after(() => { raid.dispose(); elsewhere.disband(); });
  await answer(party[1], "Quit that one and apply to this one.");
  assert.equal(lobby.players.includes(party[1].player), true);
  assert.equal(elsewhere.applicants.includes(party[1].player), false);
});

test("Theatre of Blood: the entrance's question is void away from it, or out of the party", async (t) => {
  for (const change of ["none", "away", "left"]) {
    const party = await clients(2, "gate", TheatreShared.OUTSIDE);
    const group = TheatreParties.create(party[0].player);
    group.apply(party[1].player);
    group.accept(party[1].player);
    const raid = Theatre.begin(party[0].player);
    t.after(() => raid.dispose());
    raid.enter(party[0].player);
    ticks(4);
    const [, waiting] = party;
    waiting.player.setAttribute("tob:death-warning", true);
    askAtTheTheatre(waiting);
    if (change === "away") { waiting.player.moveTo(new core.Location(VARROCK.x, VARROCK.y, 0)); }
    if (change === "left") raid.letGo(waiting.player);
    const from = change === "none" ? null : at(waiting);
    if (change === "away") await answerAfterMove(waiting);
    else await answer(waiting, "Enter the Theatre without any escape crystals.");
    assert.equal(waiting.player.getArea?.() === raid.area, change === "none", change);
    if (from) assert.deepEqual(at(waiting), from);
    raid.dispose();
    ticks(2);
  }
});

function askAtTheTheatre({ player }) {
  require("../plugins/minigames/tob/Lobby.TheatreOfBlood").useEntrance({ player });
  ticks(1);
}

test("Chambers of Xeric: the entrance's warning is void away from it", async (t) => {
  const CoxLobby = require("../plugins/minigames/cox/Lobby.ChambersOfXeric");
  const CoxShared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
  const CoxParties = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
  const CoxRaid = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  const [client] = await clients(1, "xeric", CoxShared.OUTSIDE);
  const { player } = client;
  const { FriendsChatManager, FriendsChatRank } = require("../plugins/interface/FriendsChatManager");
  FriendsChatManager.registerSystemChannel("xeric test", { ownerName: "xeric test", channelName: "xeric test", rankOf: () => FriendsChatRank.Owner });
  CoxShared.joinChannel(player, "xeric test");
  ticks(3);
  for (const away of [true, false]) {
    if (!CoxParties.partyOf(player)) CoxParties.create(player, CoxShared.channelOf(player));
    player.setAttribute(CoxShared.ATTR.WARNED, null);
    place(client, CoxShared.OUTSIDE);
    CoxLobby.enterChambers({ player });
    ticks(1);
    await client.connection.dispatch([{ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 }]);
    ticks(1);
    if (away) place(client, VARROCK);
    if (away) await answerAfterMove(client);
    else await answer(client, "Accept warning and proceed.");
    assert.equal(!!CoxRaid.raidOf(player), !away);
  }
  CoxParties.disband(CoxParties.partyOf(player));
  ticks(12);
});

// ---------------------------------------------------------------- logged out as the loot is settled

/** The same draws every time. */
function seeded(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const lootLines = (items) => (items ?? []).map(({ id, amount }) => `${id}x${amount}`).join();

/** Each member's loot of the Theatre by name, over a run of raids, and how many of them had a unique. */
function theatreRolls(raid) {
  const random = seeded(7);
  const rolls = [];
  for (let i = 0; i < 60; i++) {
    const { loot, uniqueWinner } = TheatreRewards.rollRaid(raid, random);
    rolls.push([...loot].map(([player, items]) => `${player.getUsername()}:${lootLines(items)}`).join("|") + (uniqueWinner ? `*${uniqueWinner.getUsername()}` : ""));
  }
  return rolls;
}

for (const mode of ["entry", "normal", "hard"]) {
  for (const size of [2, 3, 4, 5]) {
    test(`Theatre of Blood, ${mode}, ${size} players: members logged out as the party reaches the vault have their chests on returning`, async (t) => {
      const { raid, party } = await beatVerzik(t, size, mode);
      party.forEach(({ player }, index) => {
        Object.assign(raid.member(player), { deaths: index % 2, rooms: { VERZIK: { damage: 500 * (index + 1) } } });
      });
      const everyone = theatreRolls(raid);
      const gone = party.slice(size > 3 ? -2 : -1);
      for (const client of gone) await logout(client);
      assert.deepEqual(theatreRolls(raid), everyone, "the raid's loot is what it is with everyone there");
      await openDoor(party[0]);
      const others = party.slice(0, -gone.length).map(theatreLoot);
      assert.equal(others.every(Boolean), true);
      assert.equal(raid.room.chests.filter(Boolean).length, size);

      const back = login(gone[0].name);
      ticks(8);
      assert.equal(inRoom(raid, back), "REWARDS");
      const slot = raid.room.slotOf(back.player);
      assert.equal(slot, size - gone.length);
      const mine = theatreLoot(back);
      assert.notEqual(mine, "");
      const { x, y, id } = chestTile(slot);
      place(back, { x: x + 1, y: y - 1 });
      assert.equal(await clickObject(back, id, { x, y }, "Open"), true);
      assert.equal(back.lines.includes("This isn't your chest!"), false);
      assert.equal(back.player.getInterfaceId(), 23, "it shows their loot");
      assert.deepEqual(party.slice(0, -gone.length).map(theatreLoot), others, "nobody else's changes");

      const again = await relog(back);
      assert.equal(theatreLoot(again), "", "unclaimed loot is lost on logging out, as anyone's");
    });
  }
}

// Not the last of the party: their draws and their chest are still those of their place in it.
for (const [mode, size, index] of [["entry", 3, 1], ["normal", 4, 1], ["hard", 5, 2], ["normal", 3, 0]]) {
  test(`Theatre of Blood, ${mode}, member ${index + 1} of ${size} logged out: the loot and the chests are in party order`, async (t) => {
    const { raid, party } = await beatVerzik(t, size, mode);
    party.forEach(({ player }, i) => Object.assign(raid.member(player), { deaths: i % 2, rooms: { VERZIK: { damage: 500 * (i + 1) } } }));
    const everyone = theatreRolls(raid);
    await logout(party[index]);
    assert.deepEqual(theatreRolls(raid), everyone);
    await openDoor(party[index === 0 ? 1 : 0]);
    assert.deepEqual([...raid.room.slots], party.map(({ name }, slot) => [name, slot]));
    const back = login(party[index].name);
    ticks(8);
    assert.equal(raid.room.slotOf(back.player), index);
    assert.notEqual(theatreLoot(back), "");
    // Back at the end of the raid's own list, they keep their place.
    assert.deepEqual(raid.roll().map(([player]) => player.getUsername()), party.map(({ name }) => name));
  });
}

test("Theatre of Blood: a member who left for good has no chest, logged out or not", async (t) => {
  const { raid, party } = await beatVerzik(t, 4);
  raid.leave(party[1].player, "");
  ticks(6);
  await logout(party[2]);
  raid.forget(party[2].player);
  await openDoor(party[0]);
  assert.deepEqual([...raid.room.slots.keys()], [party[0].name, party[3].name]);
  assert.equal(theatreLoot(party[1]), "");
  const back = login(party[2].name);
  ticks(8);
  assert.equal(back.player.getArea() === raid.area, false);
  assert.equal(theatreLoot(back), "");
});

const VAULT_LEVELS = { entry: 100, normal: 250, expert: 450 };
const tombsLoot = ({ player }) => lootLines(TombsRewards.lootOf(player));

/** The party in the Wardens' last fight, each with points of their own. */
async function atTheWardens(t, size, level) {
  const { raid, party } = await tombs(t, size);
  Object.defineProperty(raid.settings, "raidLevel", { value: level, configurable: true });
  begin(raid, party, "WARDENS_P3");
  party.forEach(({ player }, index) => {
    raid.member(player).points = 12000 + 3000 * index;
    raid.addPoints(player, 2000 + 1000 * index);
  });
  return { raid, party };
}

/** The Tombs' loot by member over a run of seeded raids, with the unique's and the pet's finder. */
function tombsRolls(t, raid) {
  const players = raid.roll();
  const draw = t.mock.method(Math, "random", Math.random);
  // Not the pet's delivery, which draws by what its finder has already.
  const api = TombsShared.api();
  const emit = api.emitCustomEvent.bind(api);
  const events = t.mock.method(api, "emitCustomEvent", (name, event) => name !== "npc-drops:roll" && emit(name, event));
  const line = (_, seed) => {
    draw.mock.mockImplementation(seeded(seed));
    for (const player of players) player.setAttribute(TombsRewards.ATTR_THREAD, null);
    const { uniqueWinner, uniqueId, petWinner } = TombsRewards.rollRaidLoot({ ...raid, players: [...players], roll: () => players, raidLevel: raid.raidLevel, lootPoints: (player) => raid.lootPoints(player) });
    return `${players.map((player) => lootLines(TombsRewards.lootOf(player))).join("|")}*${uniqueWinner?.getUsername()}:${uniqueId}:${petWinner?.getUsername()}`;
  };
  const lines = Array.from({ length: 40 }, line);
  draw.mock.restore();
  events.mock.restore();
  return lines;
}

for (const [mode, level] of Object.entries(VAULT_LEVELS)) {
  for (const size of [2, 3, 4, 5]) {
    test(`Tombs of Amascut, ${mode}, ${size} players: a member logged out as the Wardens fall has their chest on returning`, async (t) => {
      const { raid, party } = await atTheWardens(t, size, level);
      const last = party[size - 1];
      const stay = party.slice(0, -1);
      await logout(last);
      const away = raid.absent.get(last.name).player;
      const { points } = raid.member(away);
      raid.room.complete();
      // The room's points, and the bonus for the most, as with everyone there.
      assert.equal(raid.member(away).points, points + 2000 + 1000 * (size - 1) + 300 * size);
      ticks(20);
      for (const client of stay) raid.enterRoom(client.player, "REWARD", { leaderOnly: false });
      ticks(8);
      const others = stay.map(tombsLoot);
      assert.equal(raid.chestSlots.size, size);

      const back = login(last.name);
      ticks(8);
      assert.equal(roomOf(raid, back), "REWARD");
      assert.equal(raid.chestSlots.get(back.player), size - 1);
      assert.equal(TombsRewards.hasRewards(back.player), true);
      assert.deepEqual(stay.map(tombsLoot), others, "nobody else's changes");
      const mine = tombsLoot(back);
      const again = await relog(back);
      assert.deepEqual([tombsLoot(again), raid.chestSlots.get(again.player)], [mine, size - 1], "kept over another relog, once");

      // The same draws give the same raid, whether a member is there or logged out.
      const together = tombsRolls(t, raid);
      await logout(again);
      assert.deepEqual(tombsRolls(t, raid), together);
    });
  }
}

for (const [mode, size, index] of [["entry", 3, 1], ["normal", 4, 1], ["expert", 5, 2], ["normal", 3, 0]]) {
  test(`Tombs of Amascut, ${mode}, member ${index + 1} of ${size} logged out: the loot and the chests are in party order`, async (t) => {
    const { raid, party } = await atTheWardens(t, size, VAULT_LEVELS[mode]);
    const everyone = tombsRolls(t, raid);
    const { points, roomPoints } = raid.member(party[index].player);
    await logout(party[index]);
    // Logging out in the fight is a death, which costs points and a deathless raid's kits: not what is asked here.
    raid.totalDeaths = 0;
    Object.assign(raid.member(raid.absent.get(party[index].name).player), { points, roomPoints });
    assert.deepEqual(tombsRolls(t, raid), everyone);
    raid.room.complete();
    ticks(20);
    assert.deepEqual([...raid.chestSlots].map(([player, slot]) => [player.getUsername(), slot]), party.map(({ name }, slot) => [name, slot]));
    for (const client of party) if (client !== party[index]) raid.enterRoom(client.player, "REWARD", { leaderOnly: false });
    ticks(8);
    const back = login(party[index].name);
    ticks(8);
    assert.equal(raid.chestSlots.get(back.player), index);
    assert.equal(TombsRewards.hasRewards(back.player), true);
    assert.deepEqual(raid.roll().map((player) => player.getUsername()), party.map(({ name }) => name));
  });
}

test("Tombs of Amascut: a unique and a pet found by a member who is logged out wait for them", async (t) => {
  const { raid, party: [first, finder] } = await atTheWardens(t, 2, 250);
  await logout(finder);
  const FANG = core.ItemIdentifiers.OSMUMTENS_FANG;
  const pets = [];
  const api = TombsShared.api();
  const emit = api.emitCustomEvent.bind(api);
  t.mock.method(api, "emitCustomEvent", (name, event) => {
    if (name === "npc-drops:roll" && event.drops.some(({ id }) => id === core.ItemIdentifiers.TUMEKENS_GUARDIAN)) {
      pets.push([event.player.getUsername(), event.player.isRegistered()]);
    }
    return emit(name, event);
  });
  raid.forcedLoot = { player: raid.absent.get(finder.name).player, unique: FANG, pet: true };
  raid.room.complete();
  ticks(20);
  raid.enterRoom(first.player, "REWARD", { leaderOnly: false });
  ticks(8);
  assert.deepEqual(pets, []);
  const back = login(finder.name);
  ticks(8);
  assert.equal(raid.sarcophagusOwner === back.player, true);
  assert.equal(TombsRewards.sealedUnique(back.player), FANG);
  assert.deepEqual(pets, [[finder.name, true]]);
  const again = await relog(back);
  assert.deepEqual([TombsRewards.sealedUnique(again.player), pets.length], [FANG, 1]);
});

test("Tombs of Amascut: a member who won't come back has no place in the vault, and their points count as anyone's who left", async (t) => {
  const { raid, party: [first, gone] } = await atTheWardens(t, 2, 250);
  await logout(gone);
  const points = raid.lootPoints(raid.absent.get(gone.name).player);
  raid.forget(gone.name);
  assert.equal(raid.departedPoints, points);
  raid.room.complete();
  assert.deepEqual([...raid.chestSlots.keys()].map((player) => player.getUsername()), [first.name]);
  const back = login(gone.name);
  ticks(8);
  assert.equal(TombsRewards.hasRewards(back.player), false);
  assert.equal(back.player.getArea() === raid.area, false);
});

test("Chambers of Xeric: beginning or reloading the raid is for its leader as they answer", async (t) => {
  const CoxShared = require("../plugins/minigames/cox/Shared.ChambersOfXeric");
  const CoxParties = require("../plugins/minigames/cox/Parties.ChambersOfXeric");
  const CoxRaid = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  const CoxObjects = require("../plugins/minigames/cox/Raid.ChambersOfXeric");
  const party = await clients(2, "leads", CoxShared.OUTSIDE);
  const { FriendsChatManager, FriendsChatRank } = require("../plugins/interface/FriendsChatManager");
  FriendsChatManager.registerSystemChannel("leads test", { ownerName: "leads test", channelName: "leads test", rankOf: () => FriendsChatRank.Owner });
  for (const { player } of party) CoxShared.joinChannel(player, "leads test");
  ticks(3);
  const [leader, other] = party;
  const group = CoxParties.create(leader.player, CoxShared.channelOf(leader.player));
  const raid = new CoxRaid.Raid(group);
  group.raid = raid;
  t.after(() => { CoxParties.disband(group); ticks(12); });
  for (const { player } of party) raid.enter(player);
  ticks(12);
  for (const [ask, option] of [[CoxObjects.reloadRaid, "Yes, reload the raid."], [CoxObjects.startRaid, "Begin the raid."]]) {
    ask({ player: leader.player });
    ticks(1);
    group.leader = other.player.getUsername();
    await answer(leader, option);
    assert.deepEqual([group.raid === raid, raid.destroyed === true, raid.stage === CoxRaid.STAGE.WAITING], [true, false, true]);
    group.leader = leader.player.getUsername();
  }
  CoxObjects.startRaid({ player: leader.player });
  ticks(1);
  await answer(leader, "Begin the raid.");
  assert.equal(raid.stage === CoxRaid.STAGE.STARTED, true);
});
