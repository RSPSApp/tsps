// Run after `yarn build`: node --test tests/boss-scene-payouts.test.cjs
// The Nightmare, Phosani's Nightmare and Nex reward everyone present when the boss dies (Wiki, The Nightmare,
// 14 April 2021: drops "factor in the total contribution that is present when the boss dies"), although the
// reward itself comes as her death scene ends. A logout waits for it (the fight's task `owes` the player, which
// Player.heldByRewards honours); one who has left the world even so gets their kill count and best time in their
// save, their loot on the floor as theirs where they logged out and a pet insured. Loot for a payee no longer in the
// dream or chamber lands where they now stand, where they can pick it up. Real engine: every plugin loaded, real logins through
// ClientConnection, a real dream or private chamber, the real persistence and World.process; only the socket is fake.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const { GameConstants } = require("../dist/game/GameConstants");
const NightmareCommon = require("../plugins/bosses/nightmare/Common.Nightmare");
const NexCommon = require("../plugins/bosses/nex/Common.Nex");
const NIGHTMARE_DATA = require("../plugins/bosses/data/nightmare.json");
const NEX_DATA = require("../plugins/bosses/data/nex.json");

const REFUSAL = "You need to wait a few moments before you can log out.";
const NIGHTMARE_PET = 24491;
const RUN = Math.random().toString(36).slice(2, 6);
let core;
let Dream;
let NightmareFight;
let NightmareLoot;
let NexFight;
let NexInstance;
let next = 0;
const names = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("./helpers/without-tutorial-island.cjs")();
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  Dream = require("../plugins/bosses/nightmare/Dream.Nightmare");
  NightmareFight = require("../plugins/bosses/nightmare/Fight.Nightmare");
  NightmareLoot = require("../plugins/bosses/nightmare/Loot.Nightmare");
  NexFight = require("../plugins/bosses/nex/Fight.Nex");
  NexInstance = require("../plugins/bosses/nex/Instance.Nex");
});
after(async () => {
  for (const player of [...World.getPlayers()]) if (names.includes(player.getUsername())) World.getPlayers().remove(player);
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  await persistence.flush();
  for (const name of names) await persistence.delete(name).catch(() => {});
  PM.emitServerShutdown({});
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

/** Enters the world on the saved character (a new one the first time). */
function login(name = `sp${RUN}${next++}`) {
  if (!names.includes(name)) names.push(name);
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
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  const lines = [];
  const session = player.getSession();
  const refuse = session.refuseLogout.bind(session);
  session.refuseLogout = (reason) => { lines.push(reason); return refuse(reason); };
  return { name, socket, connection, player, lines };
}

const tick = (n = 1) => { for (let i = 0; i < n; i++) World.process(); };
const online = (client) => World.getPlayerByName(client.name) === client.player;
const settle = async () => {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setImmediate(resolve));
  await GameConstants.PLAYER_PERSISTENCE.flush();
};
const savedAttribute = (name, key) => GameConstants.PLAYER_PERSISTENCE.load(name)?.attributes?.[key];

/** What the kill handed out: rolls (npc-drops:roll) and ground loot, by player name. */
function watch(t, common) {
  const rolls = [];
  const ground = [];
  const rollCycles = new Set();
  const pets = new Set();
  const emit = common.api.emitCustomEvent.bind(common.api);
  t.mock.method(common.api, "emitCustomEvent", (name, payload) => {
    if (name === "npc-drops:roll-table" && pets.has(payload.player?.getUsername?.())) {
      emit(name, payload);
      payload.drops.push({ itemId: NIGHTMARE_PET, amount: 1 });
      return;
    }
    if (name === "npc-drops:roll") {
      rolls.push({ name: payload.player.getUsername(), damagers: payload.damagers.map((p) => p.getUsername()) });
      rollCycles.add(World.getProcessCycle());
    }
    emit(name, payload);
  });
  const manager = common.api.getItemOnGroundManager();
  const register = manager.registerLocation.bind(manager);
  t.mock.method(manager, "registerLocation", (player, item, where, ...rest) => {
    const placed = register(player, item, where, ...rest);
    // The kill's loot is placed on the tick of its rolls (a death's own drop, the bones, comes on another).
    if (rollCycles.has(World.getProcessCycle())) ground.push({ name: player.getUsername(), x: where.getX(), y: where.getY(), item: placed });
    return placed;
  });
  return { rolls, ground, pets, of: (name) => rolls.filter((roll) => roll.name === name) };
}

/** Out by a teleport, still in the world: moved first, then out of the area, as a teleport goes. */
function teleportOut(area, player) {
  player.moveTo(new core.Location(3222, 3218, 0));
  area.leave(player, false);
  player.setArea(null);
}

/** The kill's loot for `name` still on the floor; what `player` (where they stand now) could pick up of it, taken. */
function pickUpAll(watched, player, name) {
  const manager = core.ItemOnGroundManager;
  const mine = watched.ground.filter((drop) => drop.name === name).map((drop) => drop.item)
    .filter((item) => World.getItems().includes(item) && !item.isPendingRemoval());
  let taken = 0;
  for (const item of mine) {
    // A big roll can be more items than an inventory holds; what is checked is that each one is within reach.
    if (player.getInventory().isFull()) player.getInventory().resetItems();
    manager.pickup(player, item);
    if (!World.getItems().includes(item) || item.isPendingRemoval()) taken++;
  }
  return { total: mine.length, taken };
}

/** Logged in again after leaving: every item of the kill's loot is still on the floor and comes up where they are. */
async function pickUpOnReturn(t, watched, name) {
  const back = login(name);
  t.after(() => { if (online(back)) removeNow(back); });
  tick(1);
  assertAllPickedUp(watched, back.player, name, "on their next login");
}

/** Every item of theirs reached: there was some, and all of it came up. */
function assertAllPickedUp(watched, player, name, label) {
  const { total, taken } = pickUpAll(watched, player, name);
  assert.ok(total > 0, `${label}: their loot is on the floor`);
  assert.equal(taken, total, `${label}: they can pick all of it up`);
}

/** Out of the world without waiting, as when a hold has run out: the same removal as any logout. */
const removeNow = (client) => World.getPlayers().remove(client.player);

/** The four ways out that every logout takes. Each should wait for what the kill owes. */
const WAYS = {
  "the logout button": async (client) => { await client.connection.dispatch([{ type: "logout" }]); },
  "a lost connection": async (client) => client.socket.close(),
  "a kick": async (client) => client.player.requestLogout(),
  "a server update": async (client, t) => {
    t.after(() => Server.setUpdating(false));
    Server.setUpdating(true);
    client.player.requestLogout();
  },
};

// ------------------------------------------------------------------ The Nightmare and Phosani's

/** A dream mid-fight: `team` players, each having hurt her shield and the totems, as she is about to die. */
function nightmare(t, { phosani = false, team = 3 } = {}) {
  const dream = new Dream.Dream(phosani);
  t.after(() => dream.end());
  const fight = NightmareFight.open(dream);
  const clients = [];
  const centre = NightmareCommon.data.arena.centre;
  for (let i = 0; i < team; i++) {
    const client = login();
    const { player } = client;
    dream.addPlayer(player);
    player.moveTo(dream.tile([centre[0] + 3 + i, centre[1], centre[2]]));
    player.setArea(dream.area);
    dream.area.enter(player);
    NightmareLoot.credit(fight, player, "shield", 100 * (i + 1));
    NightmareLoot.credit(fight, player, "totems", 100 * (i + 1));
    clients.push(client);
  }
  fight.state = "fighting";
  fight.teamSize = team;
  fight.startTick = 0;
  fight.tick = 100;
  t.after(() => { for (const client of clients) if (online(client)) removeNow(client); });
  return { dream, fight, clients };
}

/** Ticks from her death to her reward: The Nightmare's 12, Phosani's 10 (nightmare.json kill and totems). */
function nightmareScene(phosani) {
  const { kill, totems } = NIGHTMARE_DATA;
  const deathAt = phosani ? 1 : kill.deathTicks - totems.hitTicks;
  return deathAt + kill.lootTicks - kill.deathTicks;
}

const killsKey = (phosani) => (phosani ? NightmareCommon.PHOSANI_KILLS_ATTRIBUTE : NightmareCommon.KILLS_ATTRIBUTE);
const bestKey = (phosani) => (phosani ? NightmareCommon.PHOSANI_BEST_ATTRIBUTE : NightmareCommon.BEST_ATTRIBUTE);
const nightmareKills = (player, phosani) => player.getAttribute(killsKey(phosani)) ?? 0;

for (const phosani of [false, true]) {
  const boss = phosani ? "Phosani's Nightmare" : "The Nightmare";
  const scene = nightmareScene(phosani);
  const team = phosani ? 1 : 3;

  test(`${boss}: the reward comes ${scene} ticks after she dies, to everyone there`, (t) => {
    const watched = watch(t, NightmareCommon);
    const { fight, clients } = nightmare(t, { phosani, team });
    fight.dying();
    tick(scene - 1);
    assert.equal(watched.rolls.length, 0, "nothing before the scene ends");
    tick(1);
    assert.deepEqual(watched.rolls.map((roll) => roll.name).sort(), clients.map((c) => c.name).sort());
    for (const { player } of clients) assert.equal(nightmareKills(player, phosani), 1, "the kill is counted");
  });

  for (let leaveAt = 0; leaveAt < scene; leaveAt++) {
    test(`${boss}: a player who teleports out ${leaveAt} ticks into her death is still paid, their loot where they stand`, (t) => {
      const watched = watch(t, NightmareCommon);
      const { dream, fight, clients } = nightmare(t, { phosani, team });
      const gone = clients[0];
      fight.dying();
      tick(leaveAt);
      teleportOut(dream.area, gone.player);
      tick(scene - leaveAt);
      const all = clients.map((c) => c.name).sort();
      assert.deepEqual(watched.rolls.map((roll) => roll.name).sort(), all, "one roll each, the one who left included");
      for (const roll of watched.rolls) assert.deepEqual([...roll.damagers].sort(), all, "the damage weighting counts everyone present at her death");
      assert.equal(nightmareKills(gone.player, phosani), 1, "their kill is counted");
      for (const drop of watched.ground.filter((each) => each.name === gone.name)) {
        assert.deepEqual([drop.x, drop.y], [3222, 3218], "where they now stand");
      }
      assertAllPickedUp(watched, gone.player, gone.name, "after a teleport");
      for (const other of clients.slice(1)) assertAllPickedUp(watched, other.player, other.name, "those still in the dream");
    });
  }

  for (const [way, leave] of Object.entries(WAYS)) {
    test(`${boss}: leaving by ${way} during her death waits for the reward, which their save keeps`, async (t) => {
      const watched = watch(t, NightmareCommon);
      const { fight, clients } = nightmare(t, { phosani, team });
      const leaving = clients[clients.length - 1];
      fight.dying();
      tick(2);
      await leave(leaving, t);
      for (let i = 2; i < scene; i++) {
        assert.ok(online(leaving), `still in the world ${i} ticks into her death`);
        tick(1);
      }
      if (way === "the logout button") assert.ok(leaving.lines.includes(REFUSAL), "the button is refused meanwhile");
      assert.equal(watched.of(leaving.name).length, 1, "paid once");
      assert.equal(nightmareKills(leaving.player, phosani), 1);
      // The button is refused until the reward comes, so they can take their loot in the dream before they go.
      if (way === "the logout button") assertAllPickedUp(watched, leaving.player, leaving.name, "before logging out");
      if (way === "the logout button") await leave(leaving, t);
      for (let i = 0; i < 3 && online(leaving); i++) tick(1);
      assert.equal(online(leaving), false, "then they leave");
      await settle();
      assert.equal(savedAttribute(leaving.name, killsKey(phosani)), 1, "their save has the kill");
      if (way !== "the logout button") await pickUpOnReturn(t, watched, leaving.name);
    });
  }

  test(`${boss}: a second login is refused while the first copy is owed her kill`, async (t) => {
    const watched = watch(t, NightmareCommon);
    const { fight, clients } = nightmare(t, { phosani, team });
    const leaving = clients[0];
    fight.dying();
    tick(1);
    leaving.socket.close();
    tick(1);
    const second = new ClientConnection(channel());
    const failures = [];
    second.failLogin = (code) => failures.push(code);
    await second.login(leaving.name, "password", CachePipeline.getActive().revision);
    assert.deepEqual(failures, [5], "already logged in");
    assert.ok(online(leaving), "the first copy keeps its place");
    tick(scene);
    assert.equal(watched.of(leaving.name).length, 1, "paid once");
    for (let i = 0; i < 3 && online(leaving); i++) tick(1);
    assert.equal(online(leaving), false, "the first copy leaves once paid");
    await settle();
    assert.equal(savedAttribute(leaving.name, killsKey(phosani)), 1, "and the next login finds the kill");
  });

  test(`${boss}: someone out of the world before the payout gets the kill and best time in their save, not over it`, async (t) => {
    const watched = watch(t, NightmareCommon);
    const { fight, clients } = nightmare(t, { phosani, team });
    const gone = clients[0];
    fight.dying();
    tick(2);
    removeNow(gone);
    assert.equal(gone.player.hasLeftWorld(), true);
    await settle();
    if (team === 1) {
      // Alone in the dream, leaving it ends the dream, and the kill is paid then, before the logout's own save.
      assert.equal(watched.of(gone.name).length, 1, "paid as they left");
      assert.equal(savedAttribute(gone.name, killsKey(phosani)), 1, "in the save they left with");
      const loot = watched.ground.filter((drop) => drop.name === gone.name).map((drop) => drop.item);
      assert.ok(loot.length > 0 && loot.every((item) => item.getPrivateArea() === null && World.getItems().includes(item)),
        "their loot is in the open world, where they logged out");
      return;
    }
    assert.equal(savedAttribute(gone.name, killsKey(phosani)) ?? 0, 0, "saved as they left, before the kill");
    const warnings = t.mock.method(console, "warn", () => {});
    tick(scene);
    await settle();
    assert.equal(watched.of(gone.name).length, 1, "their roll");
    const spot = gone.player.getLocation();
    const theirs = World.getItems().filter((item) => item.getOwner() === gone.name && !item.isPendingRemoval());
    assert.ok(theirs.length > 0, "their loot on the floor as theirs");
    for (const item of theirs) {
      assert.ok(item.getPrivateArea() === null, "in the open world, not the dream");
      assert.deepEqual([item.getPosition().getX(), item.getPosition().getY()], [spot.getX(), spot.getY()], "where they logged out");
    }
    assert.equal(savedAttribute(gone.name, killsKey(phosani)), 1, "the kill count in their save");
    assert.equal(savedAttribute(gone.name, bestKey(phosani)), fight.deathTick - fight.startTick, "and the time");
    assert.equal(nightmareKills(gone.player, phosani), 0, "nothing set on the object that left");
    assert.equal(warnings.mock.calls.filter(({ arguments: [line] }) => String(line).includes("not saved again")).length, 0, "no save of it is tried");
  });

  test(`${boss}: someone out of the world who logs in again before the payout is paid on the new login`, async (t) => {
    const watched = watch(t, NightmareCommon);
    const { fight, clients } = nightmare(t, { phosani, team });
    const gone = clients[0];
    fight.dying();
    tick(1);
    removeNow(gone);
    await settle();
    const back = login(gone.name);
    t.after(() => { if (online(back)) removeNow(back); });
    tick(scene);
    assert.equal(watched.of(gone.name).length, 1, "one roll, not two");
    assert.equal(nightmareKills(back.player, phosani), 1, "counted on the new login");
    assertAllPickedUp(watched, back.player, gone.name, "on the new login");
    removeNow(back);
    await settle();
    assert.equal(savedAttribute(gone.name, killsKey(phosani)), 1, "once in their save");
  });

  test(`${boss}: a player who dies during her death scene is still paid`, (t) => {
    const watched = watch(t, NightmareCommon);
    const { fight, clients } = nightmare(t, { phosani, team });
    const dead = clients[0].player;
    fight.dying();
    tick(1);
    dead.setHitpoints(0);
    dead.appendDeath();
    tick(scene + 8);
    assert.ok(!Dream.dreamOf(dead), "the death took them out of the dream");
    assert.equal(watched.of(clients[0].name).length, 1, "their roll");
    assert.equal(nightmareKills(dead, phosani), 1, "their kill is counted");
    assertAllPickedUp(watched, dead, clients[0].name, "after the death, by the pool");
  });

  test(`${boss}: when the last player leaves during her death, the kill is paid as the dream ends`, (t) => {
    const watched = watch(t, NightmareCommon);
    const { dream, fight, clients } = nightmare(t, { phosani, team });
    fight.dying();
    tick(2);
    for (const { player } of clients) teleportOut(dream.area, player);
    assert.equal(dream.ended, true, "the dream is over");
    assert.equal(watched.rolls.length, clients.length, "everyone's roll");
    for (const { player } of clients) assert.equal(nightmareKills(player, phosani), 1);
    tick(scene);
    assert.equal(watched.rolls.length, clients.length, "and only once");
    for (const { player, name } of clients) assertAllPickedUp(watched, player, name, "after the dream has gone");
  });
}

test("The Nightmare: a pet won by someone out of the world is insured in their save", async (t) => {
  const watched = watch(t, NightmareCommon);
  const { fight, clients } = nightmare(t, { team: 2 });
  const gone = clients[1];
  watched.pets.add(gone.name);
  t.mock.method(Math, "random", () => 0); // the shared pet roll lands
  fight.dying();
  tick(1);
  removeNow(gone);
  tick(nightmareScene(false));
  await settle();
  assert.ok((savedAttribute(gone.name, "pets.owned") ?? []).includes(NIGHTMARE_PET), "insured, for Probita to return");
});

// ------------------------------------------------------------------ Nex

/** A private chamber mid-fight: `team` players with damage on her, out of Wrath's reach, as she is about to die. */
function nex(t, team = 3) {
  const clients = [];
  for (let i = 0; i < team; i++) clients.push(login());
  const instance = new NexInstance.Instance(clients[0].name);
  t.after(() => instance.end());
  const { box } = NexCommon.data.chamber;
  clients.forEach(({ player }, i) => {
    instance.addPlayer(player);
    player.moveTo(instance.tile([box.minX + 2 + i, box.minY + 2, 0]));
    player.setArea(instance.area);
    instance.area.enter(player);
  });
  const fight = NexFight.open(instance.arena());
  instance.fight = fight;
  assert.ok(fight.boss, "Nex is up");
  clients.forEach(({ player }, i) => fight.credit(player, 1000 * (i + 1)));
  fight.stage = "fighting";
  t.after(() => { for (const client of clients) if (online(client)) removeNow(client); });
  return { instance, fight, clients };
}

const NEX_SCENE = NEX_DATA.wrath.damageTick;
const nexKills = (player) => player.getAttribute(NexCommon.KILLS_ATTRIBUTE) ?? 0;

test("Nex: the reward comes as Wrath lands, to everyone there", (t) => {
  const watched = watch(t, NexCommon);
  const { fight, clients } = nex(t);
  fight.dying();
  tick(NEX_SCENE - 1);
  assert.equal(watched.rolls.length, 0, "nothing before Wrath");
  tick(1);
  assert.deepEqual(watched.rolls.map((roll) => roll.name).sort(), clients.map((c) => c.name).sort());
  for (const { player } of clients) assert.equal(nexKills(player), 1);
});

for (let leaveAt = 0; leaveAt < NEX_SCENE; leaveAt++) {
  test(`Nex: a player who teleports out ${leaveAt} ticks into her death is still paid, and the shares stay as they were`, (t) => {
    const watched = watch(t, NexCommon);
    const { instance, fight, clients } = nex(t);
    const gone = clients[2];
    fight.dying();
    tick(leaveAt);
    teleportOut(instance.area, gone.player);
    tick(NEX_SCENE - leaveAt);
    const all = clients.map((c) => c.name).sort();
    assert.deepEqual(watched.rolls.map((roll) => roll.name).sort(), all, "one roll each, the one who left included");
    for (const roll of watched.rolls) assert.deepEqual([...roll.damagers].sort(), all, "everyone's damage still counts");
    assert.equal(nexKills(gone.player), 1, "their kill is counted");
    assertAllPickedUp(watched, gone.player, gone.name, "after a teleport out of her chamber");
  });
}

for (const [way, leave] of Object.entries(WAYS)) {
  test(`Nex: leaving by ${way} during her death waits for the reward, which their save keeps`, async (t) => {
    const watched = watch(t, NexCommon);
    const { fight, clients } = nex(t);
    const leaving = clients[1];
    fight.dying();
    tick(2);
    await leave(leaving, t);
    for (let i = 2; i < NEX_SCENE; i++) {
      assert.ok(online(leaving), `still in the world ${i} ticks into her death`);
      tick(1);
    }
    if (way === "the logout button") assert.ok(leaving.lines.includes(REFUSAL), "the button is refused meanwhile");
    assert.equal(watched.of(leaving.name).length, 1, "paid once");
    // The button is refused until Wrath lands; they reach their loot under her before they go.
    if (way === "the logout button") {
      leaving.player.moveTo(fight.dyingCentre.clone());
      assertAllPickedUp(watched, leaving.player, leaving.name, "before logging out");
      await leave(leaving, t);
    }
    for (let i = 0; i < 3 && online(leaving); i++) tick(1);
    assert.equal(online(leaving), false, "then they leave");
    await settle();
    assert.equal(savedAttribute(leaving.name, NexCommon.KILLS_ATTRIBUTE), 1, "their save has the kill");
    if (way !== "the logout button") await pickUpOnReturn(t, watched, leaving.name);
  });
}

test("Nex: someone out of the world before Wrath lands gets the kill in their save, and their loot where they logged out", async (t) => {
  const watched = watch(t, NexCommon);
  const { fight, clients } = nex(t);
  const gone = clients[1];
  fight.dying();
  tick(3);
  removeNow(gone);
  tick(NEX_SCENE);
  await settle();
  assert.equal(watched.of(gone.name).length, 1, "their roll");
  const theirs = World.getItems().filter((item) => item.getOwner() === gone.name && !item.isPendingRemoval());
  assert.ok(theirs.length > 0, "their loot");
  for (const item of theirs) assert.ok(item.getPrivateArea() === null, "in the open world, not the chamber");
  assert.equal(savedAttribute(gone.name, NexCommon.KILLS_ATTRIBUTE), 1, "the kill count in their save");
  assert.equal(savedAttribute(gone.name, NexCommon.BEST_ATTRIBUTE), fight.endTick - fight.startedTick(), "and the time");
  assert.equal(nexKills(gone.player), 0, "nothing set on the object that left");
});

test("Nex: someone out of the world who logs in again before Wrath lands is paid once, on the new login", async (t) => {
  const watched = watch(t, NexCommon);
  const { fight, clients } = nex(t);
  const gone = clients[1];
  fight.dying();
  tick(2);
  removeNow(gone);
  await settle();
  const back = login(gone.name);
  t.after(() => { if (online(back)) removeNow(back); });
  tick(NEX_SCENE);
  assert.equal(watched.of(gone.name).length, 1, "one roll, not two");
  assert.equal(nexKills(back.player), 1, "counted on the new login");
  assertAllPickedUp(watched, back.player, gone.name, "on the new login");
});

test("Nex: a player who dies during her death scene is still paid", (t) => {
  const watched = watch(t, NexCommon);
  const { fight, clients } = nex(t);
  const dead = clients[1].player;
  fight.dying();
  tick(1);
  dead.setHitpoints(0);
  dead.appendDeath();
  tick(NEX_SCENE);
  assert.equal(watched.of(clients[1].name).length, 1, "their roll");
  assert.equal(nexKills(dead), 1, "their kill is counted");
  tick(8);
  // Her loot fell as their death was over on main's five ticks, so it is theirs to pick up where they respawned, laid after
  // the respawn (the harness only sees what is placed on the tick of the rolls).
  // (Their own death's drop lies in the chamber where they died; the loot is what lies at their respawn.)
  const mine = World.getItems().filter((item) => item.getOwner() === clients[1].name && !item.isPendingRemoval() && item.getPosition().equals(dead.getLocation()));
  assert.ok(mine.length > 0, "their loot is on the floor, where they stand");
  for (const item of mine) core.ItemOnGroundManager.pickup(dead, item);
  assert.ok(mine.every((item) => !World.getItems().includes(item) || item.isPendingRemoval()), "and they can pick it up");
});

for (const [when, blowAt] of [["with her", 0], ["a tick after her", 1]]) {
  for (const first of [false, true]) {
    test(`Nex: a player who dies ${when} and loses connection has the loot where they can reach it${first ? ", after a first death too" : ""}`, async (t) => {
      const watched = watch(t, NexCommon);
      const { fight, clients } = nex(t);
      const dead = clients[1];
      const before = new Set(World.getItems());
      if (first) for (const id of [4151, 11832, 11834, 11785, 12006]) dead.player.getInventory().adds(id, 1);
      dead.player.setHitpoints(99);
      fight.dying();
      tick(blowAt);
      dead.player.setHitpoints(0);
      dead.player.appendDeath();
      dead.socket.close();
      for (let i = 0; i < 40 && online(dead); i++) tick(1);
      assert.equal(online(dead), false, "they have left");
      tick(3);
      assert.equal(watched.of(dead.name).length, 1, "their roll");
      assert.equal(dead.player.getAttribute("deaths-office:inside") === true, first, "a first death leaves them in Death's Office");
      await settle();
      const loot = World.getItems().filter((item) => !before.has(item) && item.getOwner() === dead.name && item.loot && !item.isPendingRemoval());
      assert.ok(loot.length > 0, "their loot is on the floor");
      const outside = loot[0].getPosition();
      const back = login(dead.name);
      t.after(() => { if (online(back)) removeNow(back); });
      tick(1);
      if (first) { // out of the office by its portal
        const query = { player: back.player, tile: null };
        PM.emitCustomEvent("deaths-office:outside", query);
        back.player.moveTo(query.tile);
        tick(1);
      }
      assert.ok(loot.every((item) => item.getPrivateArea() === null && item.getPosition().equals(outside)));
      assert.ok(back.player.getLocation().equals(outside), "where they come out");
      for (const item of loot) {
        if (back.player.getInventory().isFull()) back.player.getInventory().resetItems();
        assert.ok(core.ItemOnGroundManager.transferToInventory(back.player, item) > 0, "theirs to take");
      }
    });
  }
}

test("Nex: someone who comes in after she died is not paid for her", (t) => {
  const watched = watch(t, NexCommon);
  const { instance, fight } = nex(t, 2);
  fight.dying();
  tick(1);
  const late = login();
  t.after(() => { if (online(late)) removeNow(late); });
  instance.addPlayer(late.player);
  const { box } = NexCommon.data.chamber;
  late.player.moveTo(instance.tile([box.maxX - 2, box.minY + 2, 0]));
  late.player.setArea(instance.area);
  instance.area.enter(late.player);
  tick(NEX_SCENE);
  assert.equal(watched.of(late.name).length, 0);
  assert.equal(nexKills(late.player), 0);
});

test("Nex: when everyone leaves the private chamber during her death, the kill is paid as it closes", (t) => {
  const watched = watch(t, NexCommon);
  const { instance, fight, clients } = nex(t);
  fight.dying();
  tick(2);
  for (const { player } of clients) teleportOut(instance.area, player);
  assert.equal(instance.ended, true, "the chamber is closed");
  assert.equal(watched.rolls.length, clients.length, "everyone's roll");
  for (const { player } of clients) assert.equal(nexKills(player), 1);
  tick(NEX_SCENE);
  assert.equal(watched.rolls.length, clients.length, "and only once");
  for (const { player, name } of clients) assertAllPickedUp(watched, player, name, "after her chamber has closed");
});
