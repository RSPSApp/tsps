// Run after `yarn build`: node --test tests/dorgesh-kaan-mine-tunnel.test.cjs
//
// The Dorgesh-Kaan mine's blocked tunnel south of Kazgar (loc 6912 at 3224,9601), on the way to the Tears of Guthix in
// Death to the Dorgeshuun (issue #8247): shut until it is dug with a pickaxe, then squeezed through. Real packets on the
// real map, through the real route (recording 1002637, ticks 2614-2629). No client ran.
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

const HOLE = 6912; // lost_tribe_hole_2
const TILE = [3224, 9601, 0];
const NORTH = [3224, 9604, 0];
const DUG_VARBIT = 538; // lost_tribe_hole_2_dug

let core;
let next = 8247;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(TILE[0], TILE[1]);
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("tunnelqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(...NORTH));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [], texts = [], animations = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (message) => { messages.push(message); return sender; });
  const sendString = sender.sendString.bind(sender);
  t.mock.method(sender, "sendString", (text, ...rest) => { texts.push(text); return sendString(text, ...rest); });
  const perform = p.performAnimation.bind(p);
  t.mock.method(p, "performAnimation", (animation) => { animations.push(animation?.getId?.()); return perform(animation); });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  return { p, c, messages, texts, animations };
}

async function send(f, packet, ticks = 8) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
  for (let i = 0; i < ticks; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    core.TaskManager.process();
    PM.emitPlayerProcess?.({ player: f.p });
  }
}

const squeeze = (f) => send(f, { type: "object_option", id: HOLE, x: TILE[0], y: TILE[1], clickType: 1 });
const at = (f) => [f.p.getLocation().getX(), f.p.getLocation().getY()];

test("the tunnel is blocked with rocks until it is dug, then a pickaxe opens it and the player squeezes through", async (t) => {
  const f = actor(t);
  const I = core.ItemIdentifiers;
  f.p.getInventory().setItem(0, new core.Item(I.DRAGON_PICKAXE, 1));

  await squeeze(f);
  assert.ok(f.texts.includes("The tunnel is blocked with rocks."), "the rocks' message box");
  assert.deepEqual(at(f), [NORTH[0], NORTH[1]], "and the player stays on this side");
  f.p.getPacketSender().sendInterfaceRemoval();

  const dig = { type: "item_on_object", itemId: I.DRAGON_PICKAXE, slot: 0, widgetId: 149 << 16, objectId: HOLE, x: TILE[0], y: TILE[1] };
  await send(f, dig, 1);
  await send(f, dig);
  assert.equal(f.p.getPacketSender().getVarbit(DUG_VARBIT), 1, "the pickaxe digs it (varbit 538)");
  assert.equal(f.texts.filter((text) => text === "You dig a narrow tunnel through the rocks.").length, 1, "once, however often it is used meanwhile");
  assert.ok(f.animations.includes(7139), "with the dragon pickaxe's own swing (human_mining_dragon_pickaxe)");
  assert.ok(f.texts.includes("You dig a narrow tunnel through the rocks."), "and says so in an item box");
  f.p.getPacketSender().sendInterfaceRemoval();

  f.messages.length = 0;
  await squeeze(f);
  assert.ok(f.messages.includes("You squeeze through the hole."));
  assert.deepEqual(at(f), [TILE[0], TILE[1] - 1], "out on the south side, as live (3224,9600)");
  assert.ok(f.animations.includes(746) && f.animations.includes(748), "squeezing in and out");
});
