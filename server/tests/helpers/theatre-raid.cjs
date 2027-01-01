// A Theatre of Blood raid in the real engine: every plugin loaded, real logins and logouts, the escape crystal clicked
// through the connection, World ticks. Load it before anything else: require("./helpers/theatre-raid.cjs")("the-test-file").
const assert = require("node:assert/strict");
const path = require("node:path");
const { before } = require("node:test");

module.exports = function theatreRaid(name) {
  process.env.DISABLE_PLAYER_BOTS = "1";
  process.env.NODE_ENV = "test";
  require("./isolated-plugin-runtime.cjs")(name);
  const { Server } = require("../../dist/Server");
  Server.installProductionPathResolver();
  const { CachePipeline } = require("../../dist/game/cache/CachePipeline");
  const { CacheDefinitions } = require("../../dist/game/cache/CacheDefinitions");
  const { PluginManager: PM } = require("../../dist/plugins/PluginManager");
  const { ClientConnection } = require("../../dist/net/NetworkBuilder");
  const { World } = require("../../dist/game/World");
  const { GameConstants } = require("../../dist/game/GameConstants");
  const Raid = require("../../plugins/minigames/tob/RaidState.TheatreOfBlood");
  const Parties = require("../../plugins/minigames/tob/Parties.TheatreOfBlood");
  const Shared = require("../../plugins/minigames/tob/Shared.TheatreOfBlood");

  const CRYSTAL = Shared.ITEM.ESCAPE_CRYSTAL;
  const FULL = 99;
  const h = { Raid, Shared, World, FULL, OUTSIDE: [Shared.OUTSIDE.x, Shared.OUTSIDE.y, 0] };
  let logins = 0;

  before(async () => {
    await CachePipeline.initialize(path.resolve(__dirname, "../.."));
    require("./without-tutorial-island.cjs")();
    h.core = PM.getCoreApi();
    h.core.RegionManager.init();
    h.core.RegionManager.loadMapFiles(Shared.OUTSIDE.x, Shared.OUTSIDE.y, true);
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

  /** Enters the world past the password: a new character, or the one saved under that name. */
  function login(username) {
    const save = GameConstants.PLAYER_PERSISTENCE.load(username) ?? null;
    const connection = new ClientConnection(channel());
    connection.pending = {
      username, credentialName: username, isNewLoginAccount: !save, profile: "main",
      passwordHash: "x", save, loginTokens: null, reconnect: false,
    };
    connection.enterWorld(0, 0);
    const { player } = connection;
    player.needsPlacement = false;
    return { username, connection, player };
  }

  h.login = login;
  h.ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };
  h.at = ({ player }) => { const { x, y, z } = Shared.tileOf(player); return [x, y, z]; };
  h.stand = ({ player }, { x, y, z = 0 }) => player.moveTo(new h.core.Location(x, y, z));
  h.hitpoints = ({ player }) => player.getHitpoints();
  h.heal = (party) => { for (const { player } of party) player.setHitpoints(FULL); };

  /** A raid of `size` in `room`, its fight on and everyone in it. */
  h.fight = async (t, size, room, mode = "normal") => {
    const party = Array.from({ length: size }, () => login(`raider${logins++}`));
    await new Promise(setImmediate); // a new account's character designer and Ironman choice open after the login
    const { HITPOINTS } = h.core.Skill;
    for (const client of party) {
      client.player.getSkillManager().setMaxLevels(HITPOINTS, FULL, false).setCurrentLevel(HITPOINTS, FULL, false);
      PM.emitCustomEvent("account:skip-onboarding", { player: client.player });
      h.stand(client, Shared.OUTSIDE);
    }
    h.ticks(1);
    const group = Parties.create(party[0].player);
    group.mode = mode;
    for (const { player } of party.slice(1)) { group.apply(player); group.accept(player); }
    const raid = Raid.begin(party[0].player);
    raid.buildRoom(room);
    for (const { player } of party) raid.enter(player);
    h.ticks(4);
    h.cross(raid, party);
    t.after(() => {
      for (const player of World.getPlayers()) if (player) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
      h.ticks(3);
      raid.dispose();
    });
    return { raid, room: raid.room, party };
  };

  /** Everyone goes through the barrier, the leader first: the fight is on. */
  h.cross = (raid, party) => {
    for (const { player } of party) {
      const { x, y } = Shared.tileOf(player);
      raid.room.enterFight(player, { x, y: y + 1, face: 1 });
    }
  };

  /** The room once more from its start, everyone in the fight. */
  h.again = (raid, party, room) => {
    raid.buildRoom(room);
    for (const { player } of party) raid.arrive(player, raid.room);
    h.ticks(2);
    h.cross(raid, party);
    return raid.room;
  };

  /** Loses the connection, waits until the world has let the player go, and logs in again, after `meanwhile`: the same name, a new Player. */
  h.reconnect = async (client, meanwhile = () => {}) => {
    client.player.getForcedLogoutTimer().start(0);
    client.player.getSession().getChannel().close();
    for (let i = 0; i < 20 && World.getPlayerByName(client.username); i++) World.process();
    assert.equal(World.getPlayerByName(client.username) ?? null, null, "logged out");
    await GameConstants.PLAYER_PERSISTENCE.flush();
    meanwhile();
    const back = login(client.username);
    h.ticks(8);
    return back;
  };

  /** Clicks Teleport on an escape crystal, as the client sends it: acted on in the next tick, outside the tick after. */
  h.crystal = async (client) => {
    const inventory = client.player.getInventory();
    if (!inventory.contains(CRYSTAL)) inventory.adds(CRYSTAL, 1);
    await client.connection.dispatch([{
      type: "inventory_action", widgetId: 149 << 16, itemId: CRYSTAL, slot: inventory.getSlotForItemId(CRYSTAL),
      option: "Teleport", optionIndex: CacheDefinitions.getItem(CRYSTAL).inventoryActions.indexOf("Teleport") + 1,
    }]);
  };

  return h;
};
