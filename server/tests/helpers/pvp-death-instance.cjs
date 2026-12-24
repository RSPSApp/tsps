// A PvP death whose killer goes into an instance before it ends: real logins, world ticks, deaths and a real instance.
// Shared by pvp-drops-victim-area.test.cjs and deadman-blood-money-area.test.cjs; deadman-wilderness-escape.test.cjs uses
// its logins.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./isolated-plugin-runtime.cjs")("pvp-drops-area");
const assert = require("node:assert/strict");
const path = require("node:path");
const { Server } = require("../../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../../dist/plugins/PluginManager");
const { ClientConnection } = require("../../dist/net/NetworkBuilder");
const { World } = require("../../dist/game/World");
const Muspah = require("../../plugins/bosses/phantommuspah/Lair.PhantomMuspah");

const WILDERNESS = [3100, 3600, 0]; // level 11
const BONES = 526;
const core = PM.getCoreApi();
let next = 0;

/** Every plugin loaded and started, with `config` over the plugin settings. */
async function start(config = {}) {
  await CachePipeline.initialize(path.resolve(__dirname, "../.."));
  PM.pluginConfigCache = { ...PM.pluginConfigCache, ...config };
  PM.loadFromDirectory(path.resolve(__dirname, "../../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  core.RegionManager.loadMapFiles(WILDERNESS[0], WILDERNESS[1], true);
}

function channel() {
  const listeners = [];
  return {
    kind: "test", remoteAddress: "127.0.0.1", readyState: 1, connected: true,
    isOpen() { return this.readyState === 1; }, send: () => true, onData() {}, onError() {},
    onClose(listener) { listeners.push(listener); },
    close() {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      this.connected = false;
      for (const listener of listeners) listener(1006, "");
    },
    disconnect() { this.close(); },
  };
}

function enter(t, at, profile = "main") {
  const name = `pvparea${next++}`;
  const socket = channel();
  const connection = new ClientConnection(socket);
  connection.pending = { username: name, credentialName: name, isNewLoginAccount: true, profile, passwordHash: "x",
    save: null, loginTokens: null, reconnect: false };
  connection.enterWorld(0, 0);
  const { player } = connection;
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, 99, false);
  PM.emitCustomEvent("gravestones:met-death", { player });
  // Skipping Tutorial Island can move a new account to Lumbridge.
  PM.emitCustomEvent("account:skip-onboarding", { player });
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  player.getPacketSender().sendInterfaceRemoval(); // the character creator, which holds a new player still
  player.getInventory().resetItems();
  player.getEquipment().resetItems();
  player.setSkullType(core.SkullType.WHITE_SKULL);
  player.setSkullTimer(5000); // nothing kept
  const host = `10.0.0.${next}`;
  player.getHostAddress = () => host; // two kills from one address are a repeated kill
  t.after(() => { socket.close(); ticks(1); });
  return { name, socket, connection, player };
}

const ticks = (n) => { for (let i = 0; i < n; i++) World.process(); };

/** The killer goes into an instance of their own while the victim dies; what is on the floor then, by owner. */
function kill(t, { load, prepare = () => {}, profile }) {
  const killer = enter(t, WILDERNESS, profile);
  const victim = enter(t, WILDERNESS, profile);
  load(victim.player);
  prepare(killer.player);
  const before = new Set(World.getItems());
  victim.player.getCombat().addDamage(killer.player, 99);
  victim.player.setHitpoints(0);
  ticks(1);
  Muspah.enter(killer.player);
  for (let i = 0; i < 3 && !killer.player.getPrivateArea(); i++) ticks(1);
  assert.ok(killer.player.getPrivateArea(), "in the instance");
  assert.equal(victim.player.isFinishingDeath(), true, "with the death still running");
  ticks(8);
  assert.ok(killer.player.getPrivateArea(), "still in the instance as the death ended");
  const floor = World.getItems().filter((entry) => !before.has(entry) && !entry.isPendingRemoval() && entry.getItem().getId() !== BONES
    && [killer.name, victim.name].includes(entry.getOwner()));
  return { killer, victim, floor };
}

/** Each of `expected` ([id, amount]) once, `owner`'s, on the victim's tile in the open world, and nothing else. */
function lies(floor, owner, expected) {
  const sorted = (rows) => rows.map(([id, amount]) => `${id} x${amount}`).sort();
  assert.deepEqual(sorted(floor.map((entry) => [entry.getItem().getId(), entry.getItem().getAmount()])), sorted(expected));
  for (const entry of floor) {
    assert.equal(entry.getOwner(), owner.name);
    assert.deepEqual([entry.getPosition().getX(), entry.getPosition().getY()], WILDERNESS.slice(0, 2));
    assert.ok(!entry.getPrivateArea(), `${entry.getItem().getId()} in the open world`);
  }
}

module.exports = { start, enter, ticks, kill, lies };
