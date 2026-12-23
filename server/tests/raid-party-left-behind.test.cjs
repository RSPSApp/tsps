// Run after `yarn build`: node --test tests/raid-party-left-behind.test.cjs
// A raid party doesn't move as one: somebody goes first, somebody is away, somebody never went in.
// - Tombs of Amascut: the way out of a beaten room works for the second player as for the first; a member who died and
//   logged out stands up if the party has won meanwhile; one who never went in leaves the raid where they stand.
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

/** Every plugin, in a world where a new account starts on the mainland: these raiders have never logged in before. */
function loadPluginsWithoutTutorialIsland() {
  const WorldDefinition = require("../dist/game/definition/WorldDefinition");
  const read = WorldDefinition.readWorldConfig;
  WorldDefinition.readWorldConfig = (...args) => {
    const world = read(...args) ?? {};
    return { ...world, plugins: { ...(world.plugins ?? {}), TutorialIsland: false } };
  };
  try {
    PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  } finally {
    WorldDefinition.readWorldConfig = read;
  }
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  loadPluginsWithoutTutorialIsland();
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
