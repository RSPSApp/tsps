// Run after `yarn build`: node --test tests/gauntlet-chest-logout.test.cjs
// The Gauntlet's Reward Chest gives its loot a tick after it opens (docs/gauntlet.md). A player who logs out in that
// tick still has the reward waiting when they log back in, and it is rolled once in all. Real Players, the engine's own
// object_option packet, the loaded plugins and the real save (written to a temporary folder, then loaded again).
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const HOME = [3222, 3218];
const CHEST = 37341;
const saveDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "gauntlet-chest-logout-"));
let core, api, Rewards, persistence, next = 9900;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("../plugins/persistence/IndexedDbPlayerPersistence.plugin").IndexedDbPlayerPersistence.SAVE_DIRECTORY = saveDirectory;
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.emitServerStartup({});
  api = PM.createApi("GauntletChestLogout");
  Rewards = require("../plugins/minigames/gauntlet/Rewards.Gauntlet");
  persistence = require("../dist/game/GameConstants").GameConstants.PLAYER_PERSISTENCE;
});
after(async () => {
  PM.emitServerShutdown({});
  await persistence.pendingWriteChain;
  fs.rmSync(saveDirectory, { recursive: true, force: true });
});

function actor(t, name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername(name);
  p.setRegistered(true);
  p.setAttribute("ironman:initial-setup-pending", false);
  p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex()); });
  return { p, c };
}

function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    f.c.processTurnPackets();
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
  }
}

test("logging out in the chest's gap tick keeps the reward for the next login, and it is rolled once", async (t) => {
  const object = new core.GameObject(CHEST, new core.Location(HOME[0] + 2, HOME[1], 0), 10, 0);
  core.ObjectManager.register(object, true);
  t.after(() => core.ObjectManager.deregister(object, true));
  const name = "chestlogout" + next;
  const f = actor(t, name);
  Rewards.setReward(f.p, "regular", "completed");
  const rolls = [];
  api.onCustomEvent("npc-drops:roll", ({ player }) => { if (player.getUsername() === name) rolls.push(player); });
  const open = (who) => who.c.dispatch([{ type: "object_option", id: CHEST, x: object.getLocation().getX(), y: object.getLocation().getY(), clickType: 1, action: "Open" }]);
  const said = [];
  const sender = f.p.getPacketSender();
  const message = sender.sendMessage.bind(sender);
  t.mock.method(sender, "sendMessage", (text, ...rest) => { said.push(String(text)); return message(text, ...rest); });
  await open(f);
  for (let i = 0; i < 12 && !said.includes("You open the chest."); i++) tick(f);
  assert.ok(said.includes("You open the chest."), "the chest opens");
  assert.equal(rolls.length, 0, "nothing given on the open's tick");

  // Logs out in the gap: the logout's save, then the delivery's tick passes without the player.
  PM.emitPlayerLogout({ player: f.p, username: name });
  f.p.setRegistered(false);
  persistence.save(f.p);
  await persistence.flush();
  core.World.processCycle++;
  core.TaskManager.process();
  core.World.processCycle++;
  core.TaskManager.process();
  assert.equal(rolls.length, 0, "no roll for a player who has left");

  const back = actor(t, name);
  persistence.load(name).applyToPlayer(back.p);
  PM.emitPlayerLogin({ player: back.p, username: name }); // the login sends the chest's varbit, which shows its Open option
  assert.ok(Rewards.waitingReward(back.p), "the reward still waits after the reload");
  await open(back);
  for (let i = 0; i < 12 && rolls.length === 0; i++) tick(back);
  tick(back, 2);
  assert.equal(rolls.length, 1, "rolled once in all");
  assert.equal(rolls[0], back.p, "for the player who logged back in");
  assert.equal(Rewards.waitingReward(back.p), null, "and taken");
});
