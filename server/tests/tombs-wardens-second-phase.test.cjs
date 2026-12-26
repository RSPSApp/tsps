// Run after `yarn build`: node --test tests/tombs-wardens-second-phase.test.cjs
// Tombs of Amascut, the Wardens' second phase.
// - Penetration: a hit from the obelisk turns the protection prayers off and takes 30% of the current Defence (rsprox
//   227/00553, 01753, 01759, 01852, all Leagues V).
// - A Warden killed as its core goes back into it stays down: the other one has already been restored.
// Real engine: every plugin loaded, real logins, the raid's own rooms and World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("tombs-wardens-second-phase");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { World } = require("../dist/game/World");
const Tombs = require("../plugins/minigames/toa/RaidState.TombsOfAmascut");
const TombsParties = require("../plugins/minigames/toa/Parties.TombsOfAmascut");
const TombsShared = require("../plugins/minigames/toa/Shared.TombsOfAmascut");
const { WHEELS } = require("../plugins/minigames/toa/WardensData.TombsOfAmascut");

const LOBBY = TombsShared.LOBBY_RETURN;
const OBELISK = { x: 3808, y: 5154 };
const INJURED = "You've been injured and can't use protection prayers!";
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

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
const place = ({ player }, x, y, z = 1) => { player.moveTo(new core.Location(x, y, z)); ticks(1); };

async function raider() {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen: () => true, send: () => true, onData() {}, onError() {}, onClose() {}, close() {}, disconnect() {},
  };
  const connection = new ClientConnection(channel);
  const name = `toaward${next++}`;
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  await new Promise(setImmediate); // a new account's character designer and Ironman choice open after the login
  PM.emitCustomEvent("account:skip-onboarding", { player });
  place({ player }, LOBBY.x, LOBBY.y, LOBBY.z ?? 0);
  const lines = [];
  const sendMessage = player.sendMessage.bind(player);
  player.sendMessage = (line) => { lines.push(line); return sendMessage(line); };
  const skills = player.getSkillManager();
  for (const skill of ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "PRAYER", "HITPOINTS"]) skills.setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
  return { player, lines };
}

/** The Wardens' room as the first Warden rises, `size` raiders in it. Neither the Warden nor the obelisk acts by itself. */
async function secondPhase(t, size, invocations = []) {
  const party = [];
  for (let i = 0; i < size; i++) party.push(await raider());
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
  for (const { player } of party) raid.enterRoom(player, "WARDENS_P1", { leaderOnly: false });
  ticks(8);
  const { room } = raid;
  assert.equal(room.key, "WARDENS_P1");
  room.start();
  for (const client of party) place(client, room.def.challenge.x, room.def.challenge.y);
  room.pursue = () => {};
  room.movingAttack = () => {};
  room.openObelisk = () => {};
  room.startWardenPhase();
  ticks(27);
  assert.ok(room.phase === 1 && room.moving && room.movingCanAttack, "a Warden has risen");
  t.after(() => {
    for (const { player } of party) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
    ticks(3);
    raid.dispose();
  });
  return { raid, room, party };
}

const level = ({ player }, name) => player.getSkillManager().getCurrentLevel(core.Skill[name]);
const praying = ({ player }) => TombsShared.isProtected(player, "magic");

/** Full hitpoints and prayer, `defence` as it stands, protected from magic. */
function ready(client, defence) {
  const { player, lines } = client;
  const { PrayerHandler, Skill } = core;
  player.getCombat().getPrayerBlockTimer().stop();
  player.setHitpoints(99);
  player.getSkillManager().setCurrentLevel(Skill.PRAYER, 99, false).setCurrentLevel(Skill.DEFENCE, defence, false);
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.PROTECT_FROM_MAGIC);
  assert.ok(praying(client), "prays");
  lines.length = 0;
}

/** Each of the obelisk's four ways to hit, on a raider standing where it lands. */
const ATTACKS = {
  lightning: (room, client) => { place(client, OBELISK.x + 2, OBELISK.y); return () => room.sendWarnLightning(2199, 16); },
  beam: (room, client) => { place(client, OBELISK.x, OBELISK.y + 11); return () => { room.sendBeam(true, () => true); ticks(2); }; },
  skull: (room, client) => { place(client, OBELISK.x, OBELISK.y - 6); return () => room.explodeSkullBomb(client.player.getLocation()); },
  windmill: (room, client) => {
    let turning = true;
    place(client, ...WHEELS[0][8]);
    return () => { room.sendWheel(() => turning); ticks(3); turning = false; };
  },
};

for (const [name, aim] of Object.entries(ATTACKS)) {
  test(`Penetration: the obelisk's ${name} takes 30% of the Defence and the protection prayers`, async (t) => {
    const { room, party: [client] } = await secondPhase(t, 1, ["PENETRATION"]);
    // 99 is ours; the others are live's, on the tick of the hit.
    for (const [from, to] of [[124, 87], [117, 82], [116, 82], [107, 75], [99, 70]]) {
      const attack = aim(room, client);
      ready(client, from);
      attack();
      assert.deepEqual([level(client, "DEFENCE"), praying(client)], [to, false], `${from} to ${to}`);
      assert.deepEqual(client.lines.filter((line) => /protection prayers/.test(line)), [INJURED], "the line, once");
      assert.deepEqual(["ATTACK", "STRENGTH", "RANGED", "MAGIC"].map((skill) => level(client, skill)), [99, 99, 99, 99], "and nothing else");
      ticks(4);
      assert.ok(client.player.getHitpoints() < 99, "it hurts as well");
    }
  });
}

/** A bomb on the raider's own tile, and what the hit did to the Defence. */
const bomb = (room, client) => { room.explodeSkullBomb(client.player.getLocation()); return level(client, "DEFENCE"); };
const said = ({ lines }) => lines.filter((line) => /protection prayers/.test(line)).length;

test("Penetration: a Defence already taken down falls no further until it is restored", async (t) => {
  const { room, party: [client] } = await secondPhase(t, 1, ["PENETRATION"]);
  const { player } = client;
  place(client, OBELISK.x, OBELISK.y - 6);
  ready(client, 117);
  assert.deepEqual([bomb(room, client), said(client)], [82, 1]);
  ticks(1);
  assert.deepEqual([bomb(room, client), said(client)], [82, 1], "a hit on the next tick has no line (227/01753 7127)");
  player.setHitpoints(99);
  ticks(4);
  assert.deepEqual([bomb(room, client), said(client)], [82, 2], "five ticks after the first it has (227/01852 19994)");
  // Something that raises it (82 to 107 in the recordings) puts it in reach again.
  player.getSkillManager().setCurrentLevel(core.Skill.DEFENCE, 107, false);
  ticks(3);
  assert.deepEqual([bomb(room, client), said(client)], [75, 3], "227/01852 24587");
});

test("Penetration: each raider loses only their own, from whatever Defence they have", async (t) => {
  const { room, party: [first, second, away] } = await secondPhase(t, 3, ["PENETRATION"]);
  for (const client of [first, second]) place(client, OBELISK.x, OBELISK.y - 6);
  place(away, OBELISK.x, OBELISK.y + 11);
  second.player.getSkillManager().setMaxLevels(core.Skill.DEFENCE, 1, false);
  ready(first, 117);
  ready(second, 1);
  ready(away, 117);
  room.explodeSkullBomb(first.player.getLocation());
  assert.deepEqual([first, second, away].map((client) => [level(client, "DEFENCE"), praying(client), said(client)]), [[82, false, 1], [1, false, 1], [117, true, 0]]);
  // The one beside the blast walks into the next one: their first, with a line of its own.
  ticks(1);
  place(away, OBELISK.x, OBELISK.y - 6);
  room.explodeSkullBomb(away.player.getLocation());
  assert.deepEqual([level(away, "DEFENCE"), said(away)], [82, 1]);
});

test("Penetration off: an obelisk hit only hurts", async (t) => {
  const { room, party: [client] } = await secondPhase(t, 1);
  place(client, OBELISK.x, OBELISK.y - 6);
  ready(client, 117);
  assert.deepEqual([bomb(room, client), said(client), praying(client)], [117, 0, true]);
  ticks(1);
  assert.ok(client.player.getHitpoints() < 99);
});

/** The risen Warden kneels at `hitpoints`, and a hit of 50 from `player` lands on its core on the tick that turns back. */
function strikeReturningCore(room, { player }, hitpoints) {
  const { CombatFactory, CombatMethod, CombatType, PendingHit } = core;
  const method = new (class extends CombatMethod { type() { return CombatType.MELEE; } })();
  let returned = false;
  const { coreReturns } = room;
  room.coreReturns = (...args) => { returned = true; return coreReturns.apply(room, args); };
  room.wardenDown();
  for (let i = 0; i < 10 && !room.core; i++) ticks(1);
  assert.ok(room.down && room.core, "the Warden kneels and its core is out");
  const out = room.coreTicks();
  room.moving.setHitpoints(hitpoints);
  ticks(out);
  assert.equal(returned, false, "the core is still out");
  CombatFactory.addPendingHit(new PendingHit(player, room.core, method, { delay: 0, damage: 50, rollAccuracy: false, experience: false }));
  ticks(1);
  assert.equal(returned, true, "and turns back on the tick of the hit");
}

test("a Warden killed as its core goes back into it doesn't rise again", async (t) => {
  const { raid, room, party: [client] } = await secondPhase(t, 1);
  strikeReturningCore(room, client, 250);
  const { moving, forms } = room;
  // The final phase takes over 12 ticks after the kill.
  for (let i = 0; i < 12; i++) {
    assert.deepEqual([room.phase, moving.getHitpoints(), moving.getId(), moving.isUntargetable(), room.down], [2, 1, forms.down, true, true], `${i} ticks after it died`);
    ticks(1);
  }
  ticks(2);
  assert.equal(raid.room.key, "WARDENS_P3", "and the final phase begins");
});

test("a Warden that lives through it rises in its other form, as before", async (t) => {
  const { room, party: [client] } = await secondPhase(t, 1);
  const before = room.moving.getId();
  strikeReturningCore(room, client, 251);
  assert.deepEqual([room.phase, room.moving.getHitpoints()], [1, 1], "less five times the hit on its core");
  ticks(8);
  const other = before === room.forms.ranged ? room.forms.magic : room.forms.ranged;
  assert.deepEqual([room.moving.getId(), room.moving.isUntargetable(), room.down, room.realHp], [other, false, false, 1]);
});
