// Run after `yarn build`: node --test tests/plain-crossings.test.cjs
//
// Crossings that did nothing, or asked "Which way would you like to climb?" and moved nobody whatever the answer: the
// Stalker Den's ropes, four of Tarn's Lair's stairs and the Ranging Guild tower's ladder up. The tower's ladder down left
// the player on the middle floor, where the only ladder goes up. Each is a row of
// loc-teleports.json. Real Player, PlayerSession and ClientConnection, every plugin, the cache map; the locs are clicked
// with object_option packets. No client ran.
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
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

/** [what, id, tile, the tile clicked from, the landing] */
const CROSSINGS = [
  ["the Stalker Den's west rope, going east", 57275, [1260, 9758], [1259, 9758, 0], [1262, 9758, 0]],
  ["the Stalker Den's east rope, going west", 57276, [1261, 9758], [1262, 9758, 0], [1259, 9758, 0]],
  ["Tarn's Lair's west stairs", 17098, [3144, 4548], [3143, 4548, 1], [3148, 4548, 0]],
  ["Tarn's Lair's middle stairs", 17098, [3158, 4556], [3158, 4557, 1], [3158, 4552, 0]],
  ["Tarn's Lair's east stairs", 17098, [3184, 4556], [3184, 4557, 1], [3184, 4552, 0]],
  ["Tarn's Lair's upper stairs", 18973, [3141, 4554], [3141, 4555, 2], [3141, 4550, 1]],
  ["the Ranging Guild tower's ladder", 11661, [2668, 3428], [2668, 3429, 0], [2668, 3429, 2]],
  ["the Ranging Guild tower's ladder down", 11662, [2668, 3428], [2668, 3429, 2], [2667, 3429, 0]],
];
let core;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of CROSSINGS.map(([, , , from]) => from)) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));


function actor(t, start) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("crossing" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  const connection = new ClientConnection(channel);
  connection.player = player;
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return { player, connection, messages };
}

function tick(f) {
  core.World.processCycle++;
  core.TaskManager.process();
  f.connection.processTurnPackets();
  AreaManager.process(f.player);
  core.TaskManager.processWalkTo(f.player.getIndex());
  f.player.getMovementQueue().process();
  core.World.updateLocalNpcs(f.player, [...core.World.getNpcs()]);
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
const xyz = (player) => { const p = player.getLocation(); return [p.getX(), p.getY(), p.getZ()]; };
async function click(f, id, [x, y]) {
  ticks(f, 2);
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  ticks(f, 10);
}

for (const [what, id, at, from, to] of CROSSINGS) {
  test(`${what} (${id} at ${at}) crosses on the click, without a question`, async (t) => {
    const f = actor(t, from);
    await click(f, id, at);
    assert.equal(MultiChatboxPrompt.getPending(f.player) ?? null, null, "no up-or-down question");
    assert.deepEqual(xyz(f.player), to);
    assert.equal(core.RegionManager.getClipping(...to, null) & 0x200100, 0, "the landing can be stood on");
  });
}

for (const [what, id, [x, y], from, to] of CROSSINGS) {
  test(`${what}: a second click a tick later changes nothing`, async (t) => {
    const f = actor(t, from);
    ticks(f, 2);
    const again = [{ type: "object_option", id, x, y, clickType: 1 }];
    await f.connection.dispatch([...again, ...again]);
    ticks(f, 1);
    await f.connection.dispatch(again);
    ticks(f, 10);
    assert.deepEqual(xyz(f.player), to);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
}
