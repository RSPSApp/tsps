// A Chambers of Xeric party on the real engine: every plugin loaded, real logins, logouts and clicks through the
// connection, World ticks, and a chat-channel of its own. Require it before anything else of the server.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./isolated-plugin-runtime.cjs")("cox-party");
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const { Server } = require("../../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../../dist/plugins/PluginManager");
const { ClientConnection } = require("../../dist/net/NetworkBuilder");
const { World } = require("../../dist/game/World");
const { GameConstants } = require("../../dist/game/GameConstants");
const unit = (name) => require(`../../plugins/minigames/cox/${name}.ChambersOfXeric`);

const MOUNT = [1233, 3567, 0];
let next = 0;

const cox = {
  core: null,
  get Shared() { return unit("Shared"); },
  get Parties() { return unit("Parties"); },
  get RaidState() { return unit("RaidState"); },

  async start() {
    await CachePipeline.initialize(path.resolve(__dirname, "../.."));
    require("./without-tutorial-island.cjs")();
    cox.core = PM.getCoreApi();
    cox.core.RegionManager.init();
    cox.core.RegionManager.loadMapFiles(MOUNT[0], MOUNT[1], true);
    PM.emitServerStartup({});
    // The records of these raids stay out of the server's own.
    unit("Timeboard").setFile(path.join(os.tmpdir(), `cox-timeboard-${process.pid}.json`));
  },

  ticks(n) { for (let i = 0; i < n; i++) World.process(); },

  until(check, most = 30) {
    for (let i = 0; i < most && !check(); i++) World.process();
    assert.ok(check(), "in time");
  },

  /** Enters the world on the saved character (a new one the first time), past the password. */
  login(name) {
    assert.ok(!World.getPlayerByName(name), "one copy of a player at a time");
    const save = GameConstants.PLAYER_PERSISTENCE.load(name) ?? null;
    const listeners = [];
    const socket = {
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
    const connection = new ClientConnection(socket);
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
    return { name, socket, connection, player, lines };
  },

  /** The connection goes, and the player with it. */
  async logout(client) {
    client.player.getForcedLogoutTimer().start(0);
    client.socket.close();
    for (let i = 0; i < 20 && World.getPlayerByName(client.name); i++) World.process();
    assert.ok(!World.getPlayerByName(client.name), "logged out");
    await GameConstants.PLAYER_PERSISTENCE.flush();
  },

  /** Back on the same name, with a new Player, once the raid's fade has put them somewhere. */
  comeBack(client) {
    const back = cox.login(client.name);
    cox.ticks(6);
    return back;
  },

  /** `size` raiders inside a raid that has begun, the first of them leading it. */
  async party(t, size, { challenge = false, begin = true } = {}) {
    const clients = Array.from({ length: size }, () => {
      const client = cox.login(`coxer${next++}`);
      const skills = client.player.getSkillManager();
      for (const skill of cox.core.Skill.values()) skills.setMaxLevels(skill, 99, false).setCurrentLevel(skill, 99, false);
      client.player.moveTo(new cox.core.Location(...MOUNT));
      cox.ticks(1);
      return client;
    });
    await new Promise(setImmediate); // a new account's character designer opens after the login
    const key = `#cox-${clients[0].name}`;
    PM.emitCustomEvent("friends-chat:system-channel", { key, channel: { ownerName: key, channelName: "Raid" } });
    for (const { player } of clients) {
      PM.emitCustomEvent("account:skip-onboarding", { player });
      player.moveTo(new cox.core.Location(...MOUNT));
      PM.emitCustomEvent("friends-chat:join", { player, owner: key });
    }
    cox.ticks(1);
    const party = cox.Parties.create(clients[0].player, { key });
    party.challenge = challenge;
    const raid = party.raid = new cox.RaidState.Raid(party);
    for (const { player } of clients) raid.enter(player);
    cox.until(() => raid.players.size === size && clients.every(({ player }) => raid.map.contains(player.getLocation())));
    if (begin) raid.start();
    cox.ticks(1);
    t.after(() => {
      cox.Parties.disband(party);
      for (const player of World.getPlayers()) if (player) { player.getForcedLogoutTimer().start(0); player.requestLogout(); }
      cox.ticks(6);
    });
    return { raid, party, clients };
  },

  place({ player }, location) {
    player.moveTo(location);
    player.getMovementQueue().reset();
    cox.ticks(1);
  },

  room(raid, key) {
    const room = raid.rooms.find((entry) => entry.key === key);
    assert.ok(room, `the raid has a ${key}`);
    return room;
  },

  /** A free tile beside an object of the raid. */
  beside(raid, object) {
    const at = object.getLocation();
    const definition = object.getDefinition?.();
    const [sizeX, sizeY] = [definition?.getSizeX?.() ?? 1, definition?.getSizeY?.() ?? 1];
    const { Location, RegionManager } = cox.core;
    for (let x = -1; x <= sizeX; x++) {
      for (let y = -1; y <= sizeY; y++) {
        if ((x === -1 || x === sizeX) === (y === -1 || y === sizeY)) continue;
        const tile = new Location(at.getX() + x, at.getY() + y, at.getZ());
        if (!RegionManager.blocked(tile, raid.map)) return tile;
      }
    }
    assert.fail("no free tile beside it");
  },

  give({ player }, id, amount = 1) { player.getInventory().adds(id, amount); },
  amount({ player }, id) { return player.getInventory().getAmount(id); },

  /** What lies on the raid's floor with this id. */
  onFloor(id) { return [...World.getItems()].filter((item) => item.getItem().getId() === id && !item.isPendingRemoval()).length; },

  async press({ connection }, group, component, slot = -1) {
    await connection.dispatch([{ type: "widget_action", widgetId: (group << 16) | component, groupId: group, childId: component, buttonNum: 1, slot, itemId: -1 }]);
    cox.ticks(1);
  },

  async clickObject(client, object, option) {
    const id = object.getId();
    const { x, y } = { x: object.getLocation().getX(), y: object.getLocation().getY() };
    const clickType = cox.core.ObjectDefinition.forPlayer(id, client.player).getInteractions().indexOf(option) + 1;
    assert.ok(clickType > 0, `object ${id} offers ${option}`);
    await client.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
  },

  async useOnObject(client, itemId, object) {
    const slot = client.player.getInventory().getSlotForItemId(itemId);
    await client.connection.dispatch([{
      type: "item_on_object", objectId: object.getId(), x: object.getLocation().getX(), y: object.getLocation().getY(),
      itemId, slot, widgetId: 149 << 16,
    }]);
  },

  at({ player }) { const l = player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; },
};

module.exports = cox;
