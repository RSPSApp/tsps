// Run after `yarn build`: node --test tests/rfd-evil-chicken-shrine-entry.test.cjs
//
// Recipe for Disaster (Sir Amik Varze): a raw chicken used on Zanaris's chicken shrine. rsprox 232/00424 (normal world)
// shows it twice (ticks 213-214 and 607-608): on the use tick the player plays human_fairy_vanish with synth 1010 and the
// chicken leaves the pack; the next tick moves them to (2461,4356,0), the lair's south end.
// Real plugins, a real Player and Inventory, the native item-on-object listener. No client ran.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const SHRINE_TILE = [2453, 4477];
let core;
let index = 7710;
const players = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(2453, 4477);
  core.RegionManager.loadMapFiles(2461, 4367);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    for (const p of players) {
      p.setNeedsPlacement(false);
      p.getMovementQueue().process();
      core.TaskManager.processWalkTo(p.getIndex());
    }
  }
}

function actor(t, name) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++);
  p.setUsername(name);
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(2453, 4476, 0)); // south of the shrine, where both recorded offerings were made
  p.needsPlacement = false;
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(-1, 0));
  p.getInventory().add(new core.Item(core.ItemIdentifiers.RAW_CHICKEN, 1));
  QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "recipe_for_disaster").setStage(p, 4);
  const seen = { animations: [], sounds: [] };
  const perform = p.performAnimation.bind(p);
  t.mock.method(p, "performAnimation", (animation) => { seen.animations.push(animation.getId()); return perform(animation); });
  const sender = p.getPacketSender();
  const sound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (id, ...rest) => { seen.sounds.push(id); return sound(id, ...rest); });
  players.push(p);
  t.after(() => {
    core.TaskManager.cancelTasks(p);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    players.splice(players.indexOf(p), 1);
  });
  return { p, seen };
}

const where = (p) => [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()];

/** Uses the raw chicken on the shrine and ticks until the chicken is gone (the use tick). */
function offer(p) {
  const slot = p.getInventory().getSlotForItemId(core.ItemIdentifiers.RAW_CHICKEN);
  UseItemPacketListener.itemOnObject(p, 0, core.ObjectIdentifiers.CHICKEN_SHRINE, core.ItemIdentifiers.RAW_CHICKEN, slot,
    SHRINE_TILE[0], SHRINE_TILE[1]);
  for (let i = 0; i < 4 && p.getInventory().getAmount(core.ItemIdentifiers.RAW_CHICKEN) > 0; i++) tick(1);
  assert.equal(p.getInventory().getAmount(core.ItemIdentifiers.RAW_CHICKEN), 0, "the shrine takes the chicken");
}

function assertEntry({ p, seen }) {
  const vanish = core.CacheDefinitions.getSeqId("human_fairy_vanish");
  assert.deepEqual(seen.animations, [vanish], "human_fairy_vanish plays on the use tick");
  assert.ok(seen.sounds.includes(1010), "synth 1010 plays on the use tick");
  assert.deepEqual(where(p), [2453, 4476, 0], "the player is still at the shrine on the use tick");
  tick(1);
  assert.deepEqual(where(p), [2461, 4356, 0], "the next tick sets them down at the lair's south end");
}

test("offering a raw chicken during Sir Amik's rescue vanishes the player, then lands them at (2461,4356)", (t) => {
  const f = actor(t, "rfdshrineqa1");
  f.p.setAttribute("recipe-for-disaster:amik-state", 1);
  offer(f.p);
  assertEntry(f);
});

test("after the rescue the shrine plays the same vanish and the same landing", (t) => {
  const f = actor(t, "rfdshrineqa2");
  f.p.setAttribute("recipe-for-disaster:rescues", 64);
  offer(f.p);
  assertEntry(f);
});
