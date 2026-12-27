// Run after `yarn build`: node --test tests/lost-tribe-maze.test.cjs
//
// The Lost Tribe tunnel maze: its darkness (Darkness.plugin.js) and traps (Maze.LostTribe.js). Recorded: rsprox.com
// 30e858e7 (darkness level 2 with a candle at ticks 2995/3504), rsprox.net rec 3182 (level 3 and
// insects without a light, ticks 1178/1193) and rec 3199 (the traps: five ceiling evades, six floor
// falls to 3231,9579 washed up at 3230,9582). The safe route is Quest Helper's travel line.
// Real map, real Player, real walking.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
let core;
let next = 9900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [[3220, 9618], [3265, 9635], [3305, 9620], [3231, 9579]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const LIT_CANDLE = 33; // 30e858e7 went through with a lit candle
const CANDLE = 36;
const DARKNESS_LEVEL = 278;

function actor(t, at, { items = [] } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("mazeqa" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...at));
  p.needsPlacement = false;
  core.World.getPlayers().add(p);
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  const sendMessage = p.sendMessage.bind(p);
  t.mock.method(p, "sendMessage", (text) => { messages.push(String(text)); return sendMessage(text); });
  const darkness = [];
  const sender = p.getPacketSender();
  const sendVarbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => {
    if (id === DARKNESS_LEVEL) darkness.push(value);
    return sendVarbit(id, value);
  });
  p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99).setCurrentLevel(core.Skill.HITPOINTS, 99);
  for (const id of items) p.getInventory().add(new core.Item(id, 1), false);
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.World.getPlayers().remove(p);
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, messages, darkness };
}

function tick(f) {
  core.World.processCycle++;
  core.TaskManager.process();
  f.c.processTurnPackets();
  AreaManager.process(f.p);
  f.p.getMovementQueue().process();
  core.TaskManager.processWalkTo(f.p.getIndex());
  f.p.getCombat?.()?.getHitQueue?.()?.process?.(core.World.getProcessCycle());
  f.p.getSession().flushClient(core.World.getProcessCycle());
  f.p.resetUpdating();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
const at = (f) => [f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()];
const walk = (f, x, y, run = false) => f.p.getMovementQueue().requestWalk(new core.Location(x, y, 0), run);
/** Ticks until the player stands on x,y. */
function arrive(f, x, y, limit = 60) {
  for (let i = 0; i < limit; i++) {
    tick(f);
    if (at(f)[0] === x && at(f)[1] === y) return;
  }
  assert.fail(`never reached ${x},${y}: ${at(f)}`);
}

test("the tunnel is dark: level 2 with a candle (30e858e7 ticks 2995/3504), level 3 and insects without (rec 3182 ticks 1178/1193); the cellar is not dark", (t) => {
  const lit = actor(t, [3222, 9618, 0], { items: [LIT_CANDLE] });
  ticks(lit, 3);
  assert.equal(lit.darkness.at(-1), 2, "a lit candle leaves the tunnel at darkness level 2");

  const dark = actor(t, [3222, 9618, 0]);
  ticks(dark, 20);
  assert.equal(dark.darkness.at(-1), 3, "no light: darkness level 3");
  assert.ok(dark.messages.includes("You hear tiny insects skittering over the ground..."), "the insect warning at 15 ticks");

  const cellar = actor(t, [3219, 9618, 0]);
  ticks(cellar, 3);
  assert.deepEqual(cellar.darkness, [], "the cellar side of the hole is not dark");
});

test("the safe route (rsprox.com 30e858e7 ticks 3506-3650, every tile; it follows Quest Helper's travel line) triggers neither trap", (t) => {
  const f = actor(t, [3221, 9618, 0], { items: [LIT_CANDLE] });
  const route = [
    [3223, 9618], [3225, 9617], [3226, 9615], [3227, 9614], [3228, 9612], [3230, 9610], [3232, 9610], [3234, 9610], [3236, 9610], [3238, 9610],
    [3240, 9610], [3241, 9611], [3242, 9612], [3244, 9612], [3246, 9612], [3247, 9614], [3248, 9615], [3248, 9617], [3249, 9619], [3250, 9621],
    [3251, 9622], [3251, 9623], [3253, 9625], [3253, 9627], [3253, 9629], [3252, 9630], [3251, 9631], [3249, 9631], [3247, 9631], [3245, 9631],
    [3243, 9631], [3241, 9631], [3239, 9631], [3237, 9631], [3235, 9631], [3233, 9632], [3231, 9632], [3230, 9634], [3230, 9636], [3230, 9638],
    [3230, 9640], [3230, 9642], [3231, 9644], [3233, 9645], [3234, 9647], [3236, 9647], [3238, 9648], [3240, 9648], [3242, 9648], [3244, 9648],
    [3245, 9647], [3245, 9645], [3244, 9644], [3242, 9644], [3241, 9642], [3241, 9640], [3241, 9638], [3243, 9638], [3245, 9638], [3247, 9638],
    [3248, 9639], [3249, 9640], [3251, 9641], [3252, 9643], [3252, 9645], [3253, 9647], [3253, 9649], [3254, 9651], [3255, 9653], [3257, 9654],
    [3259, 9656], [3261, 9656], [3263, 9656], [3265, 9656], [3267, 9656], [3269, 9656], [3271, 9656], [3272, 9654], [3274, 9654], [3276, 9653],
    [3277, 9652], [3277, 9650], [3277, 9648], [3276, 9646], [3274, 9646], [3272, 9645], [3270, 9644], [3269, 9644], [3267, 9644], [3267, 9642],
    [3267, 9640], [3268, 9638], [3269, 9638], [3271, 9638], [3273, 9638], [3275, 9638], [3277, 9638], [3279, 9638], [3281, 9639], [3283, 9641],
    [3284, 9643], [3286, 9644], [3288, 9645], [3290, 9645], [3292, 9645], [3294, 9644], [3296, 9643], [3298, 9642], [3300, 9642], [3302, 9640],
    [3302, 9638], [3303, 9637], [3304, 9635], [3305, 9633], [3305, 9631], [3305, 9629], [3303, 9629], [3301, 9629], [3299, 9628], [3297, 9627],
    [3296, 9625], [3296, 9623], [3294, 9621], [3292, 9619], [3292, 9617], [3292, 9615], [3292, 9613], [3293, 9611], [3294, 9609], [3295, 9607],
    [3297, 9606], [3299, 9606], [3301, 9606], [3303, 9606], [3304, 9608], [3306, 9609], [3307, 9611], [3309, 9612], [3311, 9612], [3313, 9612],
    [3315, 9612], [3317, 9612], [3318, 9611],
  ];
  for (const [x, y] of route) {
    walk(f, x, y);
    arrive(f, x, y);
  }
  assert.deepEqual(at(f), [3318, 9611, 0], "through to the mine, by Mistag");
  assert.ok(!f.messages.includes("The ceiling suddenly collapses!"), "no ceiling trap on the safe route");
  assert.ok(!f.messages.includes("The floor collapses beneath you!"), "no floor trap on the safe route");
});

test("stepping on a ceiling tile: the two lines, knocked back to the tile entered from, and the boulder for 24 ticks (rec 3199 ticks 6525-6553)", (t) => {
  const f = actor(t, [3254, 9616, 0], { items: [LIT_CANDLE] });
  walk(f, 3255, 9616);
  ticks(f, 6);
  assert.deepEqual(f.messages.slice(-2), ["The ceiling suddenly collapses!", "You manage to evade the falling rocks."]);
  assert.deepEqual(at(f), [3254, 9616, 0], "knocked back to where they came from");
  const boulder = () => core.MapObjects.get(6950, new core.Location(3255, 9616, 0), null);
  assert.ok(boulder(), "the boulder is down on the tile");
  ticks(f, 30);
  assert.ok(!boulder(), "and gone again");
  assert.equal(f.p.getHitpoints(), 99, "the evade costs no health (every recorded ceiling trap evades)");
});

test("a logout while the boulder is down still clears it, and the trap works again (review: 9 of 9 boulders stayed)", (t) => {
  const f = actor(t, [3254, 9616, 0], { items: [LIT_CANDLE] });
  walk(f, 3255, 9616);
  ticks(f, 6);
  const boulder = () => core.MapObjects.get(6950, new core.Location(3255, 9616, 0), null);
  assert.ok(boulder(), "the boulder is down");
  // The player logs out with the boulder on the tile; the world goes on ticking without them.
  f.p.setRegistered(false);
  core.World.getPlayers().remove(f.p);
  for (let i = 0; i < 30; i++) { core.World.processCycle++; core.TaskManager.process(); }
  assert.ok(!boulder(), "the boulder is gone without the player");
  // A new player on the same tiles sets the trap off again.
  const g = actor(t, [3254, 9616, 0], { items: [LIT_CANDLE] });
  walk(g, 3255, 9616);
  ticks(g, 6);
  assert.deepEqual(g.messages.slice(-2), ["The ceiling suddenly collapses!", "You manage to evade the falling rocks."]);
  assert.ok(boulder(), "and drops its boulder");
  ticks(g, 30);
});

test("a death on any tick of the ceiling trap stops the shake at once: the camera is reset (review)", (t) => {
  // Each run dies k ticks after "The ceiling suddenly collapses!"; the boulder lands (and the trap resets the camera)
  // three ticks after that line. The reset must come by the next tick, not only from the death's own end (the Royal
  // Trouble death hook resets every player's camera then, several ticks later).
  for (let k = 0; k <= 5; k++) {
    const f = actor(t, [3254, 9616, 0], { items: [LIT_CANDLE] });
    let resets = 0;
    const sender = f.p.getPacketSender();
    const reset = sender.sendCameraReset.bind(sender);
    sender.sendCameraReset = (...args) => { resets++; return reset(...args); };
    walk(f, 3255, 9616);
    for (let i = 0; i < 6 && !f.messages.includes("The ceiling suddenly collapses!"); i++) tick(f);
    assert.ok(f.messages.includes("The ceiling suddenly collapses!"), `k=${k}: the trap fires`);
    ticks(f, k);
    f.p.setHitpoints(0);
    tick(f);
    assert.ok(resets >= 1, `k=${k}: the camera is reset by the tick after the death (${resets})`);
    ticks(f, 40);
  }
});

test("stepping on a floor tile: the floor goes, the river takes the player to 3231,9579 and washes them up at 3230,9582, the candle out (rec 3199 ticks 5951-5961)", (t) => {
  const f = actor(t, [3275, 9629, 0], { items: [LIT_CANDLE] });
  walk(f, 3275, 9630);
  ticks(f, 14);
  assert.ok(f.messages.includes("The floor collapses beneath you!"), "the collapse line");
  assert.ok(f.messages.includes("You are swept into an underground river."), "the river line");
  assert.deepEqual(at(f), [3230, 9582, 0], "washed up in the Lumbridge Swamp Caves");
  assert.equal(f.p.getInventory().contains(LIT_CANDLE), false, "the lit candle is out");
  assert.equal(f.p.getInventory().contains(CANDLE), true, "and unlit in its place");
  assert.equal(f.p.getHitpoints(), 99, "the fall does no damage");
});
