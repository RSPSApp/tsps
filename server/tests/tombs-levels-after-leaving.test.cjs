// Run after `yarn build`: node --test tests/tombs-levels-after-leaving.test.cjs
// Tombs of Amascut: leaving a completed raid puts every level back at its base, lowered or boosted, on the tick in the lobby
// (35 of 35 exits in 14 rsprox.net recordings). No recording shows it for an abandoned raid, so that changes nothing.
// Real engine: every plugin loaded, real logins, the raid's own rooms and World ticks.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("tombs-levels-after-leaving");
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

const LOBBY = TombsShared.LOBBY_RETURN;
/** Each skill's base and its level inside. Attack and Defence are 223/00014's, Hitpoints and Cooking 234/03280's; Prayer and Strength stand far below their base. */
const LEVELS = [["ATTACK", 82, 106], ["DEFENCE", 75, 98], ["HITPOINTS", 81, 97], ["PRAYER", 99, 58], ["COOKING", 71, 83], ["STRENGTH", 90, 63], ["MAGIC", 99, 99]];
const BASE = LEVELS.map(([, base]) => base);
const INSIDE = LEVELS.map(([, , inside]) => inside);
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
const inTombs = (player) => TombsShared.inTombs(player.getLocation());
const levels = (player) => LEVELS.map(([skill]) => player.getSkillManager().getCurrentLevel(core.Skill[skill]));

/** The levels of LEVELS, as if by potions, prayers and the obelisk. */
function unsettle(player) {
  for (const [skill, base, inside] of LEVELS) player.getSkillManager().setMaxLevels(core.Skill[skill], base, false).setCurrentLevel(core.Skill[skill], inside, false);
}

function login(name) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen: () => true, send: () => true, onData() {}, onError() {}, onClose() {}, close() {}, disconnect() {},
  };
  const connection = new ClientConnection(channel);
  connection.pending = {
    username: name, credentialName: name, isNewLoginAccount: true, profile: "main",
    passwordHash: "x", save: null, loginTokens: null, reconnect: false,
  };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.needsPlacement = false;
  return player;
}

/** A raid with `size` raiders in the Nexus. */
async function raiding(t, size = 1) {
  const party = [];
  for (let i = 0; i < size; i++) {
    const player = login(`toaleave${next++}`);
    await new Promise(setImmediate); // a new account's character designer and Ironman choice open after the login
    PM.emitCustomEvent("account:skip-onboarding", { player });
    player.moveTo(new core.Location(LOBBY.x, LOBBY.y, LOBBY.z ?? 0));
    ticks(1);
    party.push(player);
  }
  const lobby = TombsParties.createParty(party[0]);
  for (const player of party.slice(1)) lobby.addPlayer(player);
  const raid = Tombs.begin(party[0]);
  assert.ok(raid, "the raid begins");
  for (const player of party) raid.enterRoom(player, "MAIN_HALL", { leaderOnly: false });
  ticks(8);
  for (const player of party) assert.ok(inTombs(player), "inside the tombs");
  t.after(() => {
    for (const player of party) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
    ticks(3);
    raid.dispose();
  });
  return { raid, party };
}

for (const [what, completed, expected] of [["a completed raid: every level is back at its base", true, BASE], ["an abandoned raid: they stay as they are", false, INSIDE]]) {
  test(`leaving ${what}`, async (t) => {
    const { raid, party: [player, other] } = await raiding(t, 2);
    unsettle(other);
    const energy = [37, 40];
    raid.leave(player, { teleport: true, completed });
    for (let tick = 0; tick < 10 && inTombs(player); tick++) {
      unsettle(player);
      player.setRunEnergy(energy[0]);
      player.setSpecialPercentage(energy[1]);
      assert.deepEqual(levels(player), INSIDE, "nothing changes before the lobby");
      ticks(1);
    }
    assert.ok(!inTombs(player), "in the lobby");
    assert.deepEqual(levels(player), expected);
    assert.ok(player.getRunEnergy() < 50 && player.getSpecialPercentage() < 60, "run energy and special attack are left alone");
    ticks(3);
    assert.deepEqual(levels(player), expected, "and stay so");
    assert.deepEqual(levels(other), INSIDE, "who is still inside keeps theirs");
  });
}

test("killed on the way out of a completed raid: no levels back before the respawn", async (t) => {
  const { raid, party: [player] } = await raiding(t);
  unsettle(player);
  raid.leave(player, { teleport: true, completed: true });
  ticks(3);
  assert.ok(inTombs(player), "the screen is still fading");
  player.setHitpoints(0);
  let dying = 0;
  for (let tick = 0; tick < 20 && (dying === 0 || player.isFinishingDeath()); tick++) {
    ticks(1);
    if (inTombs(player) || !player.isFinishingDeath()) continue;
    dying++;
    assert.equal(player.getHitpoints(), 0, "still dead in the lobby");
  }
  assert.ok(dying > 0, "the lobby comes before the respawn");
  ticks(1);
  assert.deepEqual(levels(player), BASE);
});
