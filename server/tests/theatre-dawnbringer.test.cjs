// Run after `yarn build`: node --test tests/theatre-dawnbringer.test.cjs
// The Dawnbringer in the Theatre of Blood: the skeleton beside Xarpus' door holds one for every party (Wiki, Dawnbringer),
// for as long as somebody is still in his room, and it stays with the party when its holder drops out of Verzik's fight.
// Real engine: every plugin loaded, real logins, logouts and clicks through the connection, and World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("theatre-dawnbringer");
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
const Shared = require("../plugins/minigames/tob/Shared.TheatreOfBlood");

// Assertions compare names, ids and booleans: printing a player or a raid that differs takes gigabytes.
let core;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(Shared.OUTSIDE.x, Shared.OUTSIDE.y, true);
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

async function logout(client) {
  client.player.getForcedLogoutTimer().start(0);
  client.player.getSession().getChannel().close();
  for (let i = 0; i < 20 && World.getPlayerByName(client.name); i++) World.process();
  assert.ok(!World.getPlayerByName(client.name), "logged out");
  await GameConstants.PLAYER_PERSISTENCE.flush();
}

/** Logs in again: the same name, a new Player. */
function comeBack(client) {
  const back = login(client.name);
  ticks(8);
  return back;
}

/** A raid whose party stands in `room`, all but its last `waiting` members, who are still in Ver Sinhaza. */
async function startRaid(t, size, room, { mode = "normal", waiting = 0 } = {}) {
  const party = Array.from({ length: size }, () => {
    const client = login(`dawnb${next++}`);
    client.player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    place(client, Shared.OUTSIDE);
    return client;
  });
  await new Promise(setImmediate); // a new account's character designer and Ironman choice open after the login
  for (const { player } of party) PM.emitCustomEvent("account:skip-onboarding", { player });
  const group = Parties.create(party[0].player);
  group.mode = mode;
  for (const { player } of party.slice(1)) { group.apply(player); group.accept(player); }
  const raid = Raid.begin(party[0].player);
  raid.buildRoom(room);
  for (const { player } of party.slice(0, size - waiting)) raid.enter(player);
  ticks(6);
  t.after(() => {
    for (const player of World.getPlayers()) if (player) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
    ticks(3);
    raid.dispose();
  });
  return { raid, party };
}


const { DAWNBRINGER } = Shared.ITEM;
const SKELETON = { id: 32741, searched: 32742, x: 3171, y: 4397, z: 1 };
const NOT_YET = "You can't search this until the challenge is complete.";

const staffs = ({ player }) => player.getInventory().getAmount(DAWNBRINGER)
  + (player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT]?.getId() === DAWNBRINGER ? 1 : 0);
const skeletonTile = () => new core.Location(SKELETON.x, SKELETON.y, SKELETON.z);

/** The Search click, as the client sends it. */
async function search(client) {
  place(client, { x: SKELETON.x, y: SKELETON.y - 2, z: SKELETON.z });
  core.RegionManager.loadMapFiles(SKELETON.x, SKELETON.y);
  assert.equal(client.player.busy(), false, `${client.name} is free to click`);
  client.lines.length = 0;
  await client.connection.dispatch([{ type: "object_option", id: SKELETON.id, x: SKELETON.x, y: SKELETON.y, clickType: 1 }]);
  ticks(5);
  client.player.getPacketSender().sendInterfaceRemoval();
  ticks(1);
}

const searchedIn = (raid) => raid.area.getObjects().filter((object) => object.getId() === SKELETON.searched).length;

test("every party finds a Dawnbringer, one each: after another party's raid and beside it", async (t) => {
  const raids = [];
  for (let i = 0; i < 3; i++) {
    const { raid, party: [first, second] } = await startRaid(t, 2, "XARPUS");
    await search(first);
    assert.deepEqual([staffs(first), first.lines.includes(NOT_YET)], [0, true], "not before Xarpus is beaten");
    raid.room.complete();
    await search(first);
    assert.equal(staffs(first), 1, `party ${i + 1}`);
    assert.equal(searchedIn(raid), 1, "their skeleton is searched");
    await search(first);
    await search(second);
    assert.deepEqual([staffs(first), staffs(second)], [1, 0], "one for the party");
    assert.equal(searchedIn(raid), 1);
    raids.push(raid);
    if (i === 0) raid.dispose(); // the second party comes after the first, the third beside the second
  }
  assert.equal(!!core.MapObjects.get(SKELETON.id, skeletonTile(), null), true, "the map keeps its own");
});

test("the skeleton shows as searched to the party, and to a member who logs in again", async (t) => {
  const { raid, party: [first, second] } = await startRaid(t, 2, "XARPUS");
  raid.room.complete();
  const sent = [];
  const watch = ({ player }) => {
    const sender = player.getPacketSender();
    for (const name of ["sendObject", "sendObjectRemoval"]) {
      const send = sender[name].bind(sender);
      sender[name] = (object, ...rest) => {
        if (object.getLocation().equals(skeletonTile())) sent.push(`${name} ${object.getId()}`);
        return send(object, ...rest);
      };
    }
  };
  watch(second);
  await search(first);
  assert.equal(sent.at(-1), `sendObject ${SKELETON.searched}`);
  await logout(second);
  const back = comeBack(second);
  await search(back);
  assert.equal(staffs(back), 0);
  assert.equal(searchedIn(raid), 1);
});

test("a full inventory leaves the staff in the skeleton", async (t) => {
  const { raid, party: [first, second] } = await startRaid(t, 2, "XARPUS");
  raid.room.complete();
  for (let i = 0; i < 28; i++) first.player.getInventory().adds(385, 1);
  await search(first);
  assert.deepEqual([staffs(first), searchedIn(raid)], [0, 0]);
  await search(second);
  assert.equal(staffs(second), 1);
});

test("a member still in Xarpus' room can take the staff after the first has gone on to Verzik", async (t) => {
  const { raid, party: [ahead, behind, last] } = await startRaid(t, 3, "XARPUS");
  raid.room.complete();
  raid.advance(ahead.player);
  ticks(4);
  assert.equal(raid.room.key, "VERZIK");
  await search(behind);
  assert.deepEqual([staffs(behind), behind.lines.includes(NOT_YET)], [1, false]);
  await search(last);
  assert.deepEqual([staffs(last), searchedIn(raid)], [0, 1], "one for the party");
  raid.follow(behind.player);
  ticks(4);
  assert.equal(staffs(behind), 1, "it comes along to Verzik");
});

/** Verzik's first phase, everyone in it. */
function shielded(raid) {
  raid.room.start();
  ticks(1);
  raid.room.phase = 1;
}

test("a staff brought in after her shield has fallen falls apart as the others did", async (t) => {
  const { raid, party: [ahead, behind] } = await startRaid(t, 2, "XARPUS");
  raid.room.complete();
  raid.advance(ahead.player);
  ticks(4);
  shielded(raid);
  await search(behind);
  assert.equal(staffs(behind), 1);
  raid.room.phase = 2;
  raid.follow(behind.player);
  ticks(4);
  assert.equal(staffs(behind), 0);
});

for (const worn of [false, true]) {
  test(`the holder logs out in her first phase with the staff ${worn ? "wielded" : "in the inventory"}: it lies there for the others`, async (t) => {
    const { raid, party: [holder, mate, third] } = await startRaid(t, 3, "VERZIK");
    for (const client of [holder, mate, third]) {
      raid.room.joinFight(raid.member(client.player));
      place(client, { x: 3168, y: 4306 });
    }
    shielded(raid);
    if (worn) holder.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(DAWNBRINGER, 1));
    else holder.player.getInventory().adds(DAWNBRINGER, 1);
    await logout(holder);
    const loose = [...raid.room.looseDawnbringers];
    assert.equal(loose.length, 1, "on the floor");
    const { x, y } = Shared.tileOf({ getLocation: () => loose[0].getPosition() });
    for (let i = 0; i < 10 && staffs(mate) === 0; i++) {
      mate.player.setHitpoints(99);
      await mate.connection.dispatch([{ type: "ground_item_action", itemId: DAWNBRINGER, x, y, option: "Take" }]);
      ticks(2);
    }
    assert.equal(staffs(mate), 1, "a teammate takes it");
    const back = login(holder.name);
    ticks(3);
    assert.equal(raid.member(back.player).jailed, true, "the logout was a death");
    assert.deepEqual([staffs(back), staffs(third)], [0, 0], "there is only the one");
  });
}

test("a logout outside a fight keeps the staff with its holder", async (t) => {
  const { raid, party: [holder] } = await startRaid(t, 2, "XARPUS");
  raid.room.complete();
  await search(holder);
  await logout(holder);
  assert.equal(staffs(comeBack(holder)), 1);
});
