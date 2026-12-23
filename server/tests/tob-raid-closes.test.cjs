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
// Assertions compare names, ids and booleans: printing a player or a raid that differs takes gigabytes.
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
const saved = () => GameConstants.PLAYER_PERSISTENCE.flush();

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
const chest = (player) => count((Retrieval.held(player)?.items ?? []).map(({ id, amount }) => [id, amount]));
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
  assert.ok(Raid.raidOf(player) === null, `${label}: in no raid`);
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
      assert.equal(!!Retrieval.held(back).paid, mode === "entry", "the fee, Entry Mode's none");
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
      else assert.ok(Raid.raidOf(back) === raid, "in the raid");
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
  assert.ok(Raid.raidOf(back) === raid, "in the raid");
  assert.equal(raid.member(back).jailed, false);
  assert.ok(raid.area.canAttack(back) === null, "can fight");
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
  assert.ok(raid.players.length === 1 && raid.players[0] === inside, "only the one inside");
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

for (const way of ["resigns", "logs out"]) {
  test(`a raid ends when the last one inside ${way}, though a member never went in`, async (t) => {
    const { raid, players: [inside, outside] } = party(t, "normal", 2, { waiting: 1 });
    const name = inside.getUsername();
    const at = tile(outside);
    fight(raid, [inside]);
    raid.room.complete();
    if (way === "resigns") raid.leave(inside, "");
    else await logout(inside);
    ticks(3);
    assert.equal(closed(raid), true);
    assert.ok(Raid.raidOf(outside) === null, "in no raid");
    assert.ok(Parties.partyOf(outside) === null, "in no party");
    assert.deepEqual([tile(outside), carried(outside)], [at, LOAD], "still where they were");
    if (way === "logs out") assertOutside(comeBack(name), { stored: false }, "the one who was inside");
  });
}

test("a raid stays open for a member in the entrance's fade", async (t) => {
  const { raid, players: [first, second] } = party(t, "normal", 2, { waiting: 1 });
  raid.enter(second);
  raid.remove(first);
  assert.equal(raid.over, false);
  ticks(3);
  assert.ok(Raid.raidOf(second) === raid, "in the raid");
  assert.equal(Shared.inTheatre(second.getLocation()), true);
  await logout(second);
  assert.equal(closed(raid), true);
});

/** Goes through the Maiden's barrier, saying yes to its question: what the player is told otherwise. */
function startRoom(t, raid, player) {
  const lines = [];
  const prompts = t.mock.method(Shared.api(), "sendMultiChatboxPrompt", (_player, _title, _yes, yes) => yes());
  const dialogues = t.mock.method(player.getDialogueManager(), "startDialogues", (chain) => lines.push(chain.getDialogues().get(0).getText?.()));
  player.moveTo(new core.Location(3186, 4446, 0));
  raid.room.passBarrier(player, { getLocation: () => new core.Location(3185, 4446, 0), getFace: () => 0 });
  prompts.mock.restore();
  dialogues.mock.restore();
  return lines.at(-1) ?? null;
}
for (const mode of MODES) {
  test(`${mode}: the next member inside starts the room while the leader is logged out`, async (t) => {
    const { raid, players: [leader, second, third] } = party(t, mode, 3);
    const name = leader.getUsername();
    const first = (player) => `Your leader, ${Shared.partyDisplayName(player)}, must go first.`;
    assert.equal(startRoom(t, raid, second), first(leader));
    await logout(leader);
    assert.equal(startRoom(t, raid, third), first(second));
    const back = login(name);
    ticks(3);
    assert.equal(startRoom(t, raid, second), first(back), "the leader leads again");
    await logout(back);
    assert.equal(raid.room.isStarted(), false);
    assert.equal(startRoom(t, raid, second), null);
    assert.equal(raid.room.isStarted(), true);
  });
}

test("when a raid fails, a member who never went in leaves it where they are", (t) => {
  const { raid, players: [inside, outside, entering] } = party(t, "normal", 3, { waiting: 2 });
  outside.moveTo(new core.Location(3650, 3219, 0));
  outside.setHitpoints(40);
  const foe = login(`closes${next++}`);
  fight(raid, [inside]);
  kill(raid, inside);
  raid.enter(entering);
  assert.equal(raid.isInside(entering), true, "on the way in as it fails");
  outside.getCombat().setTarget(foe);
  raid.fail();
  assert.ok(outside.getCombat().getTarget() === foe, "still in their fight");
  ticks(3);
  assert.equal(closed(raid), true);
  assert.deepEqual([tile(outside).x, tile(outside).y], [3650, 3219]);
  assert.equal(outside.getHitpoints(), 40);
  for (const player of [outside, entering]) {
    assert.ok(Raid.raidOf(player) === null, "in no raid");
    assert.equal(Shared.inTheatre(player.getLocation()), false);
    assert.deepEqual([carried(player), chest(player)], [LOAD, {}]);
  }
  assertOutside(inside, { stored: true }, "the one inside");
});

test("a member who hasn't gone in can leave the party, by the board or by leaving Ver Sinhaza", (t) => {
  const Lobby = require("../plugins/minigames/tob/Lobby.TheatreOfBlood");
  const { raid, players: [inside, byBoard, byWalking] } = party(t, "normal", 3, { waiting: 2 });
  const group = raid.party;
  Lobby.leaveParty(byBoard);
  byWalking.moveTo(new core.Location(3222, 3218, 0));
  ticks(2);
  Lobby.leaveParty(inside);
  const names = (players) => players.map((player) => player.getUsername());
  assert.deepEqual([names(group.members), names(raid.players), raid.over], [names([inside]), names([inside]), false]);
  for (const player of [byBoard, byWalking]) assert.ok(Raid.raidOf(player) === null, "in no raid");
});

test("an escape crystal works at a logout for a living member", async (t) => {
  const CRYSTAL = Shared.ITEM.ESCAPE_CRYSTAL;
  const has = (player) => player.getInventory().getAmount(CRYSTAL);
  const { raid, players: [living, dead, wiped, last] } = party(t, "normal", 4);
  const names = [living, dead, wiped].map((player) => player.getUsername());
  for (const player of [living, dead, wiped]) player.getInventory().adds(CRYSTAL, 1);
  fight(raid, [living, dead, wiped, last]);
  await logout(living);
  const out = comeBack(names[0]);
  assertOutside(out, { stored: false }, "living");
  assert.equal(has(out), 0, "used up");

  kill(raid, dead);
  await logout(dead);
  const back = comeBack(names[1]);
  assert.equal(raid.member(back).jailed, true, "among the dead");
  assert.equal(has(back), 1);

  kill(raid, wiped);
  await logout(wiped);
  kill(raid, last);
  ticks(8);
  const lost = comeBack(names[2]);
  assertOutside(lost, { stored: true }, "dead");
  assert.equal(has(lost), 0);
  assert.equal((Retrieval.held(lost)?.items ?? []).some(({ id }) => id === CRYSTAL), true, "in the chest too");
});

test("a dead member with an escape crystal out at any tick of a wipe has their items in the chest", async (t) => {
  for (let passed = 0; passed <= 4; passed++) {
    const { raid, players: [away, other] } = party(t, "normal", 2);
    const name = away.getUsername();
    away.getInventory().adds(Shared.ITEM.ESCAPE_CRYSTAL, 1);
    fight(raid, [away, other]);
    kill(raid, away);
    kill(raid, other);
    ticks(passed);
    await logout(away);
    ticks(6);
    assertOutside(comeBack(name), { stored: true }, `${passed} ticks in`);
  }
});

test("the party details screen leaves members inside the raid alone", (t) => {
  const Lobby = require("../plugins/minigames/tob/Lobby.TheatreOfBlood");
  const { raid, players: [inside, waiting] } = party(t, "normal", 2, { waiting: 1 });
  const group = raid.party;
  // First in party order, as once the members ahead of them have resigned.
  group.members = [waiting, inside];
  const states = [];
  t.mock.method(inside.getPacketSender(), "sendVarbit", (id, value) => { if (id === Shared.VARBIT.PARTY_STATE) states.push(value); return inside.getPacketSender(); });
  const lines = [];
  t.mock.method(inside, "sendMessage", (line) => lines.push(line));
  waiting.setAttribute(Lobby.ATTR.VIEWING, group.id);
  const click = (slot) => Lobby.clickInformation({ player: waiting, slot });
  click(7 + 1); // Remove the member inside.
  click(2); // Unblock.
  assert.ok(Raid.raidOf(inside) === raid && group.has(inside), "still in the raid and the party");
  assert.deepEqual(lines, []);
  assert.deepEqual(states, [], "the raid's HUD stays");
});

test("a raid waits for a death under way before it fails", async (t) => {
  const { raid, players: [first, second] } = party(t, "normal", 2);
  const name = first.getUsername();
  fight(raid, [first, second]);
  kill(raid, first);
  kill(raid, second);
  first.setHitpoints(0);
  ticks(2);
  assert.equal(first.isDyingReturn(), true, "dying again in the jail");
  ticks(12);
  assert.equal(closed(raid), true);
  await logout(first);
  assertOutside(comeBack(name), { stored: true }, "the one who was dying");
});
