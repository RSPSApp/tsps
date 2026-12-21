// Run after `yarn build`: node --test tests/raid-death-items.test.cjs
// What a raid death does with a member's items, whichever way the raid or the member goes:
// - Tombs of Amascut (Wiki, Death mechanics): a failed raid sends what a death wouldn't keep to the lobby's chest,
//   for everyone in it, also a member who logged out during an active encounter and can't rejoin; a member who
//   has died is still in the encounter, and an escape crystal turns a living member's logout into an eject.
// - Chambers of Xeric (Wiki): deaths in the raid are safe, however the member leaves afterwards.
// - The Fractured Archive: a member who has fallen in a fight stays for its end.
// Real engine: every plugin loaded, real logins and logouts through the connection, saves, World ticks and deaths.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("raid-death-items");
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

// Seven items of different values, one each: an unskulled death keeps the three most valuable.
const LOAD = [4151, 1333, 1187, 1127, 1079, 1163, 1201];
const ALL = Object.fromEntries(LOAD.map((id) => [id, 1]));
let core;
let next = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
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
  const socket = channel();
  const connection = new ClientConnection(socket);
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: !save, profile: "main",
    passwordHash: "x", save, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const player = connection.player;
  player.needsPlacement = false;
  const lines = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return sendMessage(line); };
  return { name, socket, player, lines };
}

/** A new character carrying the seven items, unskulled, at full health. */
function raider(prefix, [x, y, z]) {
  const client = login(`${prefix}${next++}`);
  const { player } = client;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  PM.emitCustomEvent("gravestones:met-death", { player });
  core.RegionManager.loadMapFiles(x, y, true);
  player.moveTo(new core.Location(x, y, z));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  for (const id of LOAD) player.getInventory().adds(id, 1);
  World.process();
  return client;
}

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const online = (client) => World.getPlayerByName(client.name) === client.player;
const saved = () => new Promise((resolve) => setImmediate(resolve));
const until = (check, most = 30) => { for (let i = 0; i < most && !check(); i++) World.process(); assert.ok(check(), "in time"); };

function count(entries) {
  const total = {};
  for (const [id, amount] of entries) if (ALL[id]) total[id] = (total[id] ?? 0) + amount;
  return total;
}
const carried = (player) => count([...player.getInventory().getValidItems(), ...player.getEquipment().getValidItems()]
  .map((item) => [item.getId(), item.getAmount()]));
const grave = (player) => count((player.getAttribute("gravestones:grave")?.items ?? []).map(({ id, amount }) => [id, amount]));
const floor = (player) => count([...World.getItems()]
  .filter((item) => item.getOwner() === player.getUsername() && !item.isPendingRemoval())
  .map((item) => [item.getItem().getId(), item.getItem().getAmount()]));
const sum = (...lots) => {
  const total = {};
  for (const lot of lots) for (const [id, amount] of Object.entries(lot)) total[id] = (total[id] ?? 0) + amount;
  return total;
};
const size = (lot) => Object.values(lot).reduce((a, b) => a + b, 0);

/** Logs out through a closed connection and waits for the save. */
async function logout(client) {
  client.socket.close();
  until(() => !online(client));
  await saved();
}

// ---------------------------------------------------------------- Tombs of Amascut

const Tombs = {
  get Parties() { return require("../plugins/minigames/toa/Parties.TombsOfAmascut"); },
  get State() { return require("../plugins/minigames/toa/RaidState.TombsOfAmascut"); },
  get Retrieval() { return require("../plugins/minigames/toa/Retrieval.TombsOfAmascut"); },
  get Shared() { return require("../plugins/minigames/toa/Shared.TombsOfAmascut"); },
};
const ROOM = "SCABARAS_PUZZLE";
const FLOOR = [3550, 5280, 0];

/** Two raiders (or `extra` more) in a Hardcore Run (one team death), the room's challenge started, all on its floor. */
function tombs(t, extra = 0) {
  const [a, b, ...others] = Array.from({ length: 2 + extra }, (_, i) => raider(`tombs${"abcdefgh"[i]}`, FLOOR));
  const party = Tombs.Parties.createParty(a.player);
  for (const { player } of [b, ...others]) party.addPlayer(player);
  party.settings.set("HARDCORE_RUN", true);
  const raid = Tombs.State.begin(a.player);
  assert.ok(raid, "the raid begins");
  assert.equal(raid.permittedTeamDeaths, 1);
  for (const { player } of [a, b, ...others]) raid.enterRoom(player, ROOM, { leaderOnly: false });
  ticks(4);
  const room = raid.room;
  room.start();
  for (const { player } of [a, b, ...others]) player.moveTo(new core.Location(...FLOOR));
  World.process();
  assert.ok(room.inChallenge(a.player) && room.inChallenge(b.player), "both on the floor");
  t.after(() => {
    raid.dispose();
    party.disband?.();
    for (const client of [a, b, ...others]) if (online(client)) client.socket.close();
    ticks(2);
  });
  return { a, b, others, raid, room };
}

/** What a raider of a failed run holds: carried, in the chest, and anything that went elsewhere. */
function tombsOutcome(player) {
  const chest = count((Tombs.Retrieval.held(player)?.items ?? []).filter(Boolean).map((item) => [item.id ?? item.getId(), item.amount ?? item.getAmount()]));
  return { carried: carried(player), chest, elsewhere: sum(grave(player), floor(player)) };
}

/** A failed run's share: three kept, four in the chest, every item once. */
function assertWiped(player, label) {
  const { carried: kept, chest, elsewhere } = tombsOutcome(player);
  assert.deepEqual([size(kept), size(chest), size(elsewhere)], [3, 4, 0], `${label}: three kept, four in the chest`);
  assert.deepEqual(sum(kept, chest), ALL, `${label}: every item once`);
  assert.ok(Tombs.State.raidOf(player) === null, `${label}: out of the raid`);
}

test("Tombs of Amascut: a dead member who logs out loses to the failed raid what one who stays does", async (t) => {
  for (const crystal of [false, true]) {
    const { a, b, raid } = tombs(t);
    if (crystal) a.player.getInventory().adds(Tombs.Shared.escapeCrystalId(), 1);
    a.player.setHitpoints(0);
    until(() => raid.member(a.player).ghost);
    ticks(3);
    await logout(a);
    assert.ok(Tombs.State.absentees.has(a.name), `crystal ${crystal}: may still rejoin`);
    b.player.setHitpoints(0);
    ticks(10);
    assertWiped(b.player, `crystal ${crystal}, the one who stayed`);
    const back = login(a.name);
    World.process();
    assertWiped(back.player, `crystal ${crystal}, the one who logged out`);
    if (crystal) {
      const crystals = back.player.getInventory().getAmount(Tombs.Shared.escapeCrystalId())
        + (Tombs.Retrieval.held(back.player)?.items ?? []).filter((item) => item && (item.id ?? item.getId()) === Tombs.Shared.escapeCrystalId()).length;
      assert.equal(crystals, 1, "the crystal did nothing for a ghost");
    }
    back.socket.close();
    ticks(2);
  }
});

test("Tombs of Amascut: a dead member who logs out rejoins a party still in the raid, as a ghost", async (t) => {
  const { a, b, raid } = tombs(t);
  a.player.setHitpoints(0);
  until(() => raid.member(a.player).ghost);
  await logout(a);
  const back = login(a.name);
  World.process();
  assert.ok(Tombs.State.raidOf(back.player) === raid, "back in the raid");
  assert.equal(raid.member(back.player).ghost, true);
  assert.equal(raid.member(back.player).deaths, 1, "the one death");
  assert.deepEqual(carried(back.player), ALL);
  assert.ok(online(b), "the other fights on");
});

test("Tombs of Amascut: deaths 0 to 8 ticks apart fail the raid with every member's items kept or in the chest", (t) => {
  for (let gap = 0; gap <= 8; gap++) {
    const { a, b } = tombs(t);
    a.player.setHitpoints(0);
    ticks(gap);
    b.player.setHitpoints(0);
    ticks(16);
    assertWiped(a.player, `${gap} ticks apart, the first`);
    assertWiped(b.player, `${gap} ticks apart, the last`);
  }
});

test("Tombs of Amascut: a teammate's logout or abandon while the last member is dying fails the raid after that death", async (t) => {
  for (const way of ["logout", "abandon"]) {
    const { a, b, raid } = tombs(t);
    b.player.setHitpoints(0);
    World.process();
    if (way === "logout") await logout(a);
    else raid.leave(a.player);
    ticks(14);
    assertWiped(b.player, `${way}: the dying member`);
  }
});

test("Tombs of Amascut: a death that finishes after the failure let its member go leaves the chest's lot alone", (t) => {
  // A third member outside the fight (in no room) whose death outlasts the failure's wait.
  const { a, b, others: [c], raid } = tombs(t, 1);
  raid.member(c.player).roomKey = null;
  c.player.setHitpoints(0);
  World.process();
  const death = c.player.deathTask;
  const execute = death.execute.bind(death);
  let stuck = true;
  death.execute = () => { if (!stuck) execute(); };
  a.player.setHitpoints(0);
  ticks(2);
  b.player.setHitpoints(0);
  ticks(24);
  assert.ok(Tombs.State.raidOf(c.player) === null, "the failure let the dying member go");
  assertWiped(c.player, "stored while dying");
  stuck = false;
  ticks(8);
  assert.equal(c.player.isFinishingDeath(), false, "the death is over");
  assertWiped(c.player, "after the death");
  const lobby = Tombs.Shared.LOBBY_RETURN;
  assert.deepEqual([c.player.getLocation().getX(), c.player.getLocation().getY()], [lobby.x, lobby.y], "up in the lobby");
  for (const { player } of [a, b]) assertWiped(player, "the others");
});

test("Tombs of Amascut: a death begun in the tombs after leaving keeps the items and the chest's lot", (t) => {
  const { a, raid } = tombs(t);
  const { Item } = core;
  Tombs.Retrieval.store(a.player, [new Item(4587, 1)]);
  raid.leave(a.player);
  assert.ok(Tombs.Shared.inTombs(a.player.getLocation()), "still in the tombs, fading out");
  a.player.setHitpoints(0);
  ticks(12);
  assert.equal(a.player.isFinishingDeath(), false);
  assert.deepEqual([carried(a.player), grave(a.player), floor(a.player)], [ALL, {}, {}], "everything carried");
  assert.equal(Tombs.Retrieval.held(a.player)?.items.length, 1, "the chest still holds its lot");
});

test("Tombs of Amascut: a living member's logout still wipes, and their escape crystal still ejects with everything", async (t) => {
  for (const crystal of [false, true]) {
    const { a, b } = tombs(t);
    if (crystal) a.player.getInventory().adds(Tombs.Shared.escapeCrystalId(), 1);
    await logout(a);
    b.player.setHitpoints(0);
    ticks(10);
    assertWiped(b.player, `crystal ${crystal}, the one who stayed`);
    const back = login(a.name);
    World.process();
    if (crystal) {
      assert.deepEqual(tombsOutcome(back.player), { carried: ALL, chest: {}, elsewhere: {} }, "the crystal ejects with everything");
      assert.equal(back.player.getInventory().getAmount(Tombs.Shared.escapeCrystalId()), 0, "used up");
    } else {
      assertWiped(back.player, "a living member's logout");
    }
    back.socket.close();
    ticks(2);
  }
});

// ---------------------------------------------------------------- Chambers of Xeric

const Cox = {
  get Parties() { return require("../plugins/minigames/cox/Parties.ChambersOfXeric"); },
  get Raid() { return require("../plugins/minigames/cox/RaidState.ChambersOfXeric"); },
  get Shared() { return require("../plugins/minigames/cox/Shared.ChambersOfXeric"); },
};
const MOUNT = [1233, 3567, 0];

/** A leader and a member inside a started raid. */
function chambers(t) {
  const [leader, member] = [raider("coxa", MOUNT), raider("coxb", MOUNT)];
  const party = Cox.Parties.create(leader.player, { key: leader.name });
  const raid = new Cox.Raid.Raid(party);
  party.raid = raid;
  raid.enter(leader.player);
  raid.enter(member.player);
  until(() => raid.players.size === 2 && raid.map.contains(member.player.getLocation()) && raid.map.contains(leader.player.getLocation()));
  raid.start();
  World.process();
  t.after(() => {
    raid.destroy("empty");
    Cox.Parties.disband(party);
    for (const client of [leader, member]) if (online(client)) client.socket.close();
    ticks(5);
  });
  return { leader, member, raid };
}

function assertSafe(player, raid, label) {
  assert.deepEqual([carried(player), grave(player), floor(player)], [ALL, {}, {}], `${label}: every item carried`);
  const out = Cox.Shared.OUTSIDE;
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [out.x, out.y], `${label}: on Mount Quidamortem`);
  assert.ok(raid.deaths.some((line) => line.startsWith(`${player.getUsername()}:`)), `${label}: the raid's death`);
}

const LEAVES = {
  "the steps": (raid, player) => raid.leave(player),
  "the escape crystal": (_raid, player) => PM.emitCustomEvent("escape-crystal:escape", { player, handled: false }),
  "leaving the chat-channel": (raid, player) => PM.emitCustomEvent("friends-chat:left", { player, channelKey: raid.party.channelKey }),
};

for (const [way, leave] of Object.entries(LEAVES)) {
  test(`Chambers of Xeric: a member who leaves by ${way} while dying finishes the raid's safe death first`, (t) => {
    for (let passed = 0; passed <= 4; passed++) {
      const { member, raid } = chambers(t);
      member.player.setHitpoints(0);
      ticks(passed);
      leave(raid, member.player);
      ticks(12);
      assertSafe(member.player, raid, `${passed} ticks into the death`);
      assert.ok(!raid.players.has(member.player), "out of the raid");
    }
  });
}

test("Chambers of Xeric: a raid ended by its leader leaving waits for a member's death", (t) => {
  const { leader, member, raid } = chambers(t);
  member.player.setHitpoints(0);
  World.process();
  raid.leave(leader.player);
  ticks(14);
  assert.equal(raid.destroyed, true, "no one left to lead it");
  assertSafe(member.player, raid, "the dying member");
});

test("Chambers of Xeric: a living member still leaves at once with everything", (t) => {
  const { member, raid } = chambers(t);
  raid.leave(member.player);
  ticks(3);
  assert.ok(!raid.players.has(member.player));
  assert.deepEqual(carried(member.player), ALL);
  const out = Cox.Shared.OUTSIDE;
  assert.deepEqual([member.player.getLocation().getX(), member.player.getLocation().getY()], [out.x, out.y]);
});

// ---------------------------------------------------------------- The Fractured Archive

const Archive = {
  get Parties() { return require("../plugins/minigames/tfa/Parties.FracturedArchive"); },
  get Raid() { return require("../plugins/minigames/tfa/RaidState.FracturedArchive"); },
};
const ARCHIVE = [4128, 5559, 0];
const FORCE = "A mysterious force prevents you from doing that.";

function archive(t) {
  const [a, b] = [raider("tfaa", ARCHIVE), raider("tfab", ARCHIVE)];
  const party = Archive.Parties.create(a.player);
  party.members.push(b.player);
  const raid = Archive.Raid.begin(a.player);
  for (const { player } of [a, b]) raid.enter(player);
  ticks(10);
  raid.room.start();
  for (const { player } of [a, b]) raid.member(player).fighting = true;
  assert.ok(raid.room.isStarted());
  t.after(() => {
    raid.dispose();
    for (const client of [a, b]) if (online(client)) client.socket.close();
    ticks(2);
  });
  return { a, b, raid };
}

test("the Fractured Archive: a fallen or falling member can't abandon the raid", (t) => {
  for (const when of ["fallen", "falling"]) {
    const { a, b, raid } = archive(t);
    a.player.setHitpoints(0);
    if (when === "fallen") until(() => raid.member(a.player).dead);
    else World.process();
    raid.abandon(a.player);
    ticks(when === "fallen" ? 4 : 8);
    assert.ok(raid.players.includes(a.player), `${when}: still in the raid`);
    assert.ok(!a.lines.includes("You abandon the raid and leave the Fractured Archive."), `${when}: not abandoned`);
    assert.deepEqual(carried(a.player), ALL, `${when}: carried until the fight ends`);
    assert.ok(online(b));
  }
});

test("the Fractured Archive: a living member still abandons the raid", (t) => {
  const { a, raid } = archive(t);
  raid.abandon(a.player);
  ticks(5);
  assert.ok(!raid.players.includes(a.player));
  assert.ok(a.lines.includes("You abandon the raid and leave the Fractured Archive."));
  assert.deepEqual(carried(a.player), ALL);
});

test("the Fractured Archive: deaths 0 to 8 ticks apart wipe the party once, as a death takes the items", (t) => {
  for (let gap = 0; gap <= 8; gap++) {
    const { a, b } = archive(t);
    a.player.setHitpoints(0);
    ticks(gap);
    b.player.setHitpoints(0);
    ticks(16);
    for (const [who, { player }] of [["first", a], ["last", b]]) {
      const kept = carried(player);
      assert.equal(size(kept), 3, `${gap} ticks apart, the ${who}: three kept`);
      assert.deepEqual(sum(kept, grave(player), floor(player)), ALL, `${gap} ticks apart, the ${who}: the rest in one place, once`);
    }
  }
});
