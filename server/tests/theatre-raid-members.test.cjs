// Run after `yarn build`: node --test tests/theatre-raid-members.test.cjs
// Who a Theatre of Blood raid is for: its rooms, its win and its loot are for the members who went in, also those who died
// or logged out on the way; one still in Ver Sinhaza has no part in it (docs/theatre-of-blood.md). And a spectator is an
// ordinary player again however they leave.
// Real engine: every plugin loaded, real logins, logouts and clicks through the connection, and World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("theatre-raid-members");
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
  const filtered = [];
  const sender = player.getPacketSender();
  const sendTypedMessage = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, line, ...rest) => { if (type === core.ChatType.SPAM) filtered.push(line); return sendTypedMessage(type, line, ...rest); };
  return { name, connection, player, lines, filtered };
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
    const client = login(`raider${next++}`);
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


const Stats = require("../plugins/minigames/tob/Stats.TheatreOfBlood");
const Spectate = require("../plugins/minigames/tob/Spectate.TheatreOfBlood");
const { CHESTS } = require("../plugins/minigames/tob/Rewards.TheatreOfBlood");

const OLD_LOOT = [{ id: 995, amount: 7 }];
const loot = ({ player }) => (player.getAttribute("tob:loot") ?? []).map(({ id, amount }) => `${id}x${amount}`).join();
const count = ({ player }, mode) => Stats.completionsOf(player, mode);
const hitpoints = ({ player }) => player.getHitpoints();
const restored = ({ filtered }) => filtered.includes("You feel refreshed as your health is replenished.");

/** Names on an event about one player, while the test runs. */
function listen(name) {
  const heard = [];
  PM.createApi("TheatreRaidMembersTest").onCustomEvent(name, ({ player }) => { heard.push(player.getUsername()); });
  return heard;
}

for (const mode of ["entry", "normal", "hard"]) {
  test(`${mode}: a raid is won by the members who went in`, async (t) => {
    const { raid, party: [first, second, waiting] } = await startRaid(t, 3, "VERZIK", { mode, waiting: 1 });
    const tasks = listen("combat-achievements:kill");
    for (const client of [first, second, waiting]) {
      client.player.setHitpoints(40);
      client.player.setAttribute("tob:loot", OLD_LOOT);
      client.lines.length = 0;
    }
    raid.room.start();
    ticks(1);
    raid.room.complete();
    ticks(6);
    for (const client of [first, second]) {
      assert.deepEqual([count(client, mode), hitpoints(client), restored(client)], [1, 99, true]);
    }
    assert.deepEqual([count(waiting, mode), hitpoints(waiting), restored(waiting)], [0, 40, false]);
    assert.deepEqual(waiting.lines.filter((line) => /complete|completion/i.test(line)), []);
    assert.deepEqual(tasks, [first.name, second.name], "Combat Achievements");
    assert.deepEqual(raid.roster.map(({ name }) => name), [first, second].map(({ player }) => Shared.displayName(player)), "the strategy table");

    raid.advance(first.player);
    ticks(4);
    assert.deepEqual([...raid.room.slots.keys()], [first.name, second.name], "a chest each");
    assert.equal(loot(waiting), "995x7", "what they had waiting is left alone");

    // Going in now is too late for this raid.
    raid.enter(waiting.player);
    ticks(6);
    assert.equal(count(waiting, mode), 0);
    const mine = CHESTS[0];
    waiting.lines.length = 0;
    raid.room.openChest(waiting.player, mine);
    assert.ok(waiting.lines.includes("This isn't your chest!"));
    raid.dispose();
  });

  test(`${mode}: going in between Verzik's defeat and the vault is too late as well`, async (t) => {
    const { raid, party: [first, waiting] } = await startRaid(t, 2, "VERZIK", { mode, waiting: 1 });
    raid.room.start();
    raid.room.complete();
    raid.enter(waiting.player);
    ticks(6);
    assert.equal(raid.member(waiting.player).roomKey, "VERZIK");
    raid.advance(first.player);
    ticks(4);
    raid.follow(waiting.player);
    ticks(4);
    assert.deepEqual([...raid.room.slots.keys()], [first.name]);
    assert.equal(loot(waiting), "");
  });

  test(`${mode}: members who died, or lost their connection dead or in the fight, still have their part`, async (t) => {
    const { raid, party } = await startRaid(t, 4, "VERZIK", { mode });
    const [alive, dead, deadAway, away] = party;
    for (const client of party) raid.room.joinFight(raid.member(client.player));
    raid.room.start();
    for (const client of [dead, deadAway]) {
      client.player.setHitpoints(0);
      for (let i = 0; i < 12 && !raid.members.get(client.player)?.jailed; i++) ticks(1);
      assert.equal(raid.member(client.player).jailed, true);
    }
    await logout(deadAway);
    await logout(away);
    raid.room.complete();
    ticks(4);
    assert.deepEqual([count(alive, mode), count(dead, mode)], [1, 1]);
    assert.deepEqual(raid.roster.map(({ name }) => name), party.map(({ player }) => Shared.displayName(player)), "the strategy table");
    raid.advance(alive.player);
    ticks(4);
    assert.deepEqual([...raid.room.slots.keys()], party.map(({ name }) => name), "a chest each, in party order");
    for (const client of [deadAway, away]) {
      const back = comeBack(client);
      assert.equal(raid.member(back.player).roomKey, "REWARDS");
      assert.notEqual(loot(back), "", "their loot waited for them");
      assert.equal(count(back, mode), 1, "and so did their completion");
      assert.equal(back.lines.filter((line) => /Theatre of Blood completion time/.test(line)).length, 1);
      await logout(back);
      assert.equal(count(comeBack(back), mode), 1, "once");
    }
  });
}

test("a member who logged out before the win and is back for it has a part in it", async (t) => {
  const { raid, party: [first, away] } = await startRaid(t, 2, "SOTETSEG");
  await logout(away);
  const back = comeBack(away);
  raid.buildRoom("VERZIK");
  for (const client of [first, back]) raid.follow(client.player);
  ticks(4);
  raid.room.start();
  raid.room.complete();
  assert.deepEqual([count(first, "normal"), count(back, "normal")], [1, 1]);
});

test("a member who goes in later on, before the win, has a part in it", async (t) => {
  const { raid, party: [first, late] } = await startRaid(t, 2, "SOTETSEG", { waiting: 1 });
  raid.room.start();
  raid.room.complete();
  assert.equal(raid.member(late.player).supplyPoints, 0, "not in this room's points");
  raid.advance(first.player);
  ticks(4);
  raid.enter(late.player);
  ticks(4);
  raid.buildRoom("VERZIK");
  raid.room.start();
  raid.room.complete();
  assert.deepEqual([count(first, "normal"), count(late, "normal")], [1, 1]);
});

test("supply points are given to, and judged against, the members who went in", async (t) => {
  const { raid, party: [first, second, waiting] } = await startRaid(t, 3, "BLOAT", { waiting: 1 });
  for (const client of [first, second]) raid.member(client.player).roomStats("BLOAT").damage = 500;
  assert.equal(Raid.supplyGrade(raid, first.player, ["MAIDEN", "BLOAT"]), 1, "both did their share");
  raid.room.start();
  raid.room.complete();
  for (const client of [first, second]) {
    const points = raid.member(client.player).supplyPoints;
    assert.equal(points >= Raid.SUPPLY_BANDS[1][0] && points <= Raid.SUPPLY_BANDS[1][1], true, `${points}`);
  }
  assert.equal(raid.member(waiting.player).supplyPoints, 0);
});

test("what a member in Ver Sinhaza wields doesn't fail the party's tasks", async (t) => {
  const { raid, party: [inside, waiting] } = await startRaid(t, 2, "MAIDEN", { waiting: 1 });
  const wield = ({ player }, id) => player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, 1));
  wield(waiting, core.ItemIdentifiers.SCYTHE_OF_VITUR);
  ticks(3);
  assert.equal(raid.taskLive("Back in My Day..."), true);
  wield(inside, core.ItemIdentifiers.SCYTHE_OF_VITUR);
  ticks(3);
  assert.equal(raid.taskLive("Back in My Day..."), false);
});

// ---------------------------------------------------------------- spectators

async function spectating(t) {
  const { raid, party } = await startRaid(t, 1, "MAIDEN");
  const viewer = login(`viewer${next++}`);
  place(viewer, Shared.OUTSIDE);
  await new Promise(setImmediate);
  PM.emitCustomEvent("account:skip-onboarding", { player: viewer.player });
  viewer.player.getInventory().resetItems();
  viewer.player.getEquipment().resetItems();
  Spectate.observe({ player: viewer.player, recent: true });
  ticks(2);
  assert.equal(raid.isSpectator(viewer.player), true, "watching");
  assert.equal(viewer.player.isUntargetable(), true);
  return { raid, party, viewer };
}

function assertOrdinary(raid, { player }) {
  assert.equal(raid.isSpectator(player), false);
  assert.equal(player.getArea() === raid.area, false);
  assert.equal(player.isUntargetable(), false, "an ordinary player");
  assert.equal(player.getPacketSender().getVarbit(Shared.VARBIT.PARTY_STATE) ?? 0, 0, "the raid's HUD is gone");
}

for (const name of ["Lumbridge Home Teleport", "Varrock Teleport"]) {
  test(`a spectator who leaves by ${name} is an ordinary player again`, async (t) => {
    const { raid, viewer } = await spectating(t);
    const { player, connection } = viewer;
    player.getSkillManager().setMaxLevels(core.Skill.MAGIC, 99, false).setCurrentLevel(core.Skill.MAGIC, 99, false);
    for (const rune of [554, 556, 563]) player.getInventory().adds(rune, 50);
    const { widgetId } = core.CacheDefinitions.getSpellByName(name);
    await connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 65535, slot: -1, buttonNum: 1 }]);
    ticks(40);
    assert.equal(Shared.inTheatre(player.getLocation()), false, "gone");
    assertOrdinary(raid, viewer);
  });
}

test("a spectator moved out of the Theatre any other way is too", async (t) => {
  const { raid, viewer } = await spectating(t);
  place(viewer, { x: 3222, y: 3218 });
  ticks(2);
  assertOrdinary(raid, viewer);
});

test("a spectator stays one while the party goes on, and leaves with the raid's end", async (t) => {
  const { raid, viewer } = await spectating(t);
  raid.buildRoom("BLOAT");
  ticks(3);
  assert.deepEqual([raid.isSpectator(viewer.player), viewer.player.isUntargetable()], [true, true]);
  raid.dispose();
  ticks(3);
  assertOrdinary(raid, viewer);
});

/** The Combat Achievements the raid completes, as "name:task". */
function tasksHeard() {
  const got = [];
  PM.createApi("TheatreRaidDeathsTest").onCustomEvent("combat-achievements:complete", ({ player, task }) => { got.push(`${player.getUsername()}:${task}`); });
  return got;
}

for (const [mode, task] of [["normal", "Perfect Theatre"], ["hard", "Pack Like a Yak"]]) {
  for (const [what, died] of [["nobody has died", null], ["a member logged out in the fight, and is not back", "logout"], ["a member died, then logged out", "dead"]]) {
    test(`${mode}: ${task} when ${what}`, async (t) => {
      const got = tasksHeard();
      const { raid, party } = await startRaid(t, 2, "VERZIK", { mode });
      const [alive, other] = party;
      for (const client of party) raid.room.joinFight(raid.member(client.player));
      raid.room.start();
      raid.startCycle = Shared.cycle();
      if (died === "dead") {
        other.player.setHitpoints(0);
        for (let i = 0; i < 12 && !raid.members.get(other.player)?.jailed; i++) ticks(1);
      }
      if (died) await logout(other);
      raid.room.complete();
      ticks(4);
      assert.equal(got.includes(`${alive.player.getUsername()}:${task}`), died === null, `${task} for the one who stayed`);
    });
  }
}
// Sotetseg's own tasks: the jail's places are no count of the dead when a member who died or logged out in the fight is away.
for (const [mode, task] of [["normal", "A Timely Snack"], ["hard", "Harder Mode I"]]) {
  for (const [what, died, sameTick] of [["nobody has died", null, false], ["a member logged out in the fight, and is not back", "logout", false], ["a member logged out on the tick Sotetseg dies", "logout", true], ["a member died, then logged out", "dead", false]]) {
    test(`${mode}: ${task} when ${what}`, async (t) => {
      const got = tasksHeard();
      const { raid, party } = await startRaid(t, 2, "SOTETSEG", { mode });
      const [alive, other] = party;
      raid.room.start();
      for (const client of party) raid.member(client.player).inFight = true;
      raid.startCycle = Shared.cycle();
      raid.room.snacks = 99;
      ticks(2);
      if (died === "dead") {
        other.player.setHitpoints(0);
        for (let i = 0; i < 12 && !raid.members.get(other.player)?.jailed; i++) ticks(1);
      }
      // The raid hears the logout and the room completes in the same tick: no room tick in between to note it.
      if (sameTick) raid.onLogout(other.player);
      else if (died) await logout(other);
      if (!sameTick) ticks(2);
      raid.room.complete();
      ticks(4);
      assert.equal(got.includes(`${alive.player.getUsername()}:${task}`), died === null, `${task} for the one who stayed`);
    });
  }
}
