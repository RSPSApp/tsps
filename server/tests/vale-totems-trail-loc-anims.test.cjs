// Run after `yarn build`: node --test tests/vale-totems-trail-loc-anims.test.cjs
//
// Vale Totems ent trail flowers against normal-world rsprox recordings: 243/923340 (world 510) shows every
// viewer a public nature_ent01_trail01_inactive_spawn_to_idle loc_anim with each flower's loc_add and
// nature_ent01_trail01_inactive_despawn one tick before both flowers' loc_del; 242/900262 t866/867,
// 243/923644 t790/791 and 243/923225 t3500 show active_despawn sent to the player who opened a flower, on
// that same tick. Real Players, PlayerSession and ClientConnection, the production ents and a real move packet.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { encodeLocAnim } = require("../dist/net/protocol/ClientProtocol");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

let core;
let next = 5300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1369, 3344);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("trail" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...at, 0));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true);
  player.setRegistered(true);
  player.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 99);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const sent = [];
  t.mock.method(session, "sendClientPacket", (packet) => { sent.push(packet); });
  t.after(() => {
    core.World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection, sent };
}

test("ent trail flowers play the recorded public spawn/despawn and the opener's active_despawn", async (t) => {
  const seq = (name) => core.CacheDefinitions.getSeqId(name);
  const SPAWN = seq("nature_ent01_trail01_inactive_spawn_to_idle");
  const DESPAWN = seq("nature_ent01_trail01_inactive_despawn");
  const OPEN_DESPAWN = seq("nature_ent01_trail01_active_despawn");
  assert.deepEqual([SPAWN, DESPAWN, OPEN_DESPAWN], [12345, 12347, 12348], "cache sequences named in the recordings");

  const tiles = [[1369, 3344], [1367, 3342]];
  const stepper = actor(t, [1370, 3344]);
  const watcher = actor(t, [1372, 3346]);
  const flowerAt = (part) => {
    const id = core.CacheDefinitions.getLocId(`ent_totems_trail_part_${part}`);
    return core.ObjectManager.objectsAt(new core.Location(...tiles[part], 0)).find((object) => object.getId() === id);
  };
  const animPacket = (flower, sequence) => {
    const at = flower.getLocation();
    return encodeLocAnim(flower.getId(), at.getX(), at.getY(), at.getZ(), flower.getType(), flower.getFace(), sequence);
  };
  const count = (who, flower, sequence) => {
    const expected = animPacket(flower, sequence);
    return who.sent.filter((packet) => Buffer.isBuffer(packet) && packet.equals(expected)).length;
  };
  const tick = () => {
    for (const who of [stepper, watcher]) who.sent.length = 0;
    core.TaskManager.process();
  };

  // The production ent places the pair two ticks apart; each flower's spawn animation comes with it.
  const placed = [];
  for (let n = 0; n < 160 && placed.length < 2; n++) {
    tick();
    const part = placed.length;
    if (!flowerAt(part)) continue;
    placed.push(n);
    for (const who of [stepper, watcher]) assert.equal(count(who, flowerAt(part), SPAWN), 1, `part ${part}: spawn_to_idle on its add tick`);
  }
  assert.equal(placed.length, 2, "the production ent placed both flowers of the pair");
  assert.equal(placed[1] - placed[0], 2, "the second flower comes two ticks after the first");
  const flowers = [flowerAt(0), flowerAt(1)];

  // A real move packet onto the first flower opens it for this player only.
  stepper.player.needsPlacement = false; // the World add queues a placement, as after login
  await stepper.connection.dispatch([{ type: "move", worldX: tiles[0][0], worldY: tiles[0][1], modifierFlags: 0, run: false }]);
  stepper.connection.processTurnPackets();
  const on = () => stepper.player.getLocation().getX() === tiles[0][0] && stepper.player.getLocation().getY() === tiles[0][1];
  for (let n = 0; n < 3 && !on(); n++) {
    core.TaskManager.processWalkTo(stepper.player.getIndex());
    stepper.player.getMovementQueue().process();
    AreaManager.process(stepper.player);
  }
  assert.deepEqual([stepper.player.getLocation().getX(), stepper.player.getLocation().getY()], tiles[0]);
  assert.equal(count(stepper, flowers[0], seq("nature_ent01_trail01_active_idle")), 1, "the step opened the first flower");

  let despawnTick = -1;
  let removedTick = -1;
  for (let n = placed[1] + 1; n < placed[0] + 160 && removedTick < 0; n++) {
    tick();
    const gone = !flowerAt(0) && !flowerAt(1);
    const despawns = flowers.map((flower) => count(watcher, flower, DESPAWN));
    if (gone) {
      removedTick = n;
      assert.deepEqual(despawns, [0, 0], "nothing more plays on the removal tick");
      assert.equal(count(stepper, flowers[0], OPEN_DESPAWN), 0, "active_despawn came the tick before");
    } else if (despawns.some((value) => value > 0)) {
      despawnTick = n;
      assert.deepEqual(despawns, [1, 1], "the watcher sees both flowers' public despawn on one tick");
      assert.deepEqual(flowers.map((flower) => count(stepper, flower, DESPAWN)), [1, 1], "so does the stepper");
      assert.equal(count(stepper, flowers[0], OPEN_DESPAWN), 1, "the opened flower also plays active_despawn for its opener");
      assert.equal(count(stepper, flowers[1], OPEN_DESPAWN), 0, "the unopened flower plays no active_despawn");
      assert.deepEqual(flowers.map((flower) => count(watcher, flower, OPEN_DESPAWN)), [0, 0], "active_despawn goes only to the opener");
    }
  }
  assert.ok(removedTick > 0, "the pair was removed");
  assert.equal(despawnTick, removedTick - 1, "the despawn animations play one tick before removal");
  assert.equal(removedTick - placed[0], 73, "first flower: removed 73 ticks after it was placed (243/923340)");
});
