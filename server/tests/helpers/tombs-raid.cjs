// A Tombs of Amascut raid in the real engine: every plugin loaded, real logins, World ticks. Load it before anything else:
// require("./helpers/tombs-raid.cjs")("the-test-file").
const assert = require("node:assert/strict");
const path = require("node:path");
const { before } = require("node:test");

module.exports = function tombsRaid(name) {
  process.env.DISABLE_PLAYER_BOTS = "1";
  process.env.NODE_ENV = "test";
  require("./isolated-plugin-runtime.cjs")(name);
  const { Server } = require("../../dist/Server");
  Server.installProductionPathResolver();
  const { CachePipeline } = require("../../dist/game/cache/CachePipeline");
  const { PluginManager: PM } = require("../../dist/plugins/PluginManager");
  const { ClientConnection } = require("../../dist/net/NetworkBuilder");
  const { World } = require("../../dist/game/World");
  const Raid = require("../../plugins/minigames/toa/RaidState.TombsOfAmascut");
  const Parties = require("../../plugins/minigames/toa/Parties.TombsOfAmascut");
  const Shared = require("../../plugins/minigames/toa/Shared.TombsOfAmascut");

  const LOBBY = Shared.LOBBY_RETURN;
  const FULL = 99;
  const h = { Raid, Shared, World, FULL };
  let logins = 0;

  before(async () => {
    await CachePipeline.initialize(path.resolve(__dirname, "../.."));
    require("./without-tutorial-island.cjs")();
    h.core = PM.getCoreApi();
    h.core.RegionManager.init();
    h.core.RegionManager.loadMapFiles(LOBBY.x, LOBBY.y, true);
    PM.emitServerStartup({});
  });

  /** Enters the world past the password as a new character with 99 in every combat skill. */
  async function login() {
    const username = `tombs${logins++}`;
    const channel = {
      kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
      isOpen: () => true, send: () => true, onData() {}, onError() {}, onClose() {}, close() {}, disconnect() {},
    };
    const connection = new ClientConnection(channel);
    connection.pending = {
      username, credentialName: username, isNewLoginAccount: true, profile: "main",
      passwordHash: "x", save: null, loginTokens: null, reconnect: false,
    };
    connection.enterWorld(0, 0);
    const { player } = connection;
    player.needsPlacement = false;
    await new Promise(setImmediate); // a new account's character designer and Ironman choice open after the login
    PM.emitCustomEvent("account:skip-onboarding", { player });
    player.moveTo(new h.core.Location(LOBBY.x, LOBBY.y, LOBBY.z ?? 0));
    const { Skill } = h.core;
    for (const skill of [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE, Skill.RANGED, Skill.MAGIC, Skill.PRAYER, Skill.HITPOINTS]) {
      player.getSkillManager().setMaxLevels(skill, FULL, false).setCurrentLevel(skill, FULL, false);
    }
    return { username, connection, player };
  }

  h.ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
  h.stand = ({ player }, { x, y, z = 0 }) => player.moveTo(new h.core.Location(x, y, z));
  h.heal = (party) => { for (const { player } of party) player.setHitpoints(FULL); };

  /** A raid of `size` in `room`, with the invocations `on` and the paths at `pathLevel`, its challenge started. */
  h.fight = async (t, size, room, { on = [], pathLevel = 0 } = {}) => {
    const party = [];
    for (let i = 0; i < size; i++) party.push(await login());
    h.ticks(1);
    const [leader, ...others] = party.map(({ player }) => player);
    const lobby = Parties.createParty(leader);
    for (const other of others) lobby.addPlayer(other);
    for (const key of on) if (!lobby.settings.isActive(key)) lobby.settings.toggle(key);
    const raid = Raid.begin(leader);
    raid.pathLevels = raid.pathLevels.map(() => pathLevel);
    t.after(() => {
      raid.dispose();
      for (const { player } of party) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
      h.ticks(3);
    });
    for (const key of ["MAIN_HALL", room]) {
      for (const { player } of party) raid.enterRoom(player, key, { leaderOnly: false });
      h.ticks(8);
    }
    assert.equal(raid.room.key, room);
    assert.deepEqual(on.filter((key) => !raid.settings.isActive(key)), [], "every invocation asked for is on");
    raid.room.start();
    return { raid, room: raid.room, party };
  };

  return h;
};
