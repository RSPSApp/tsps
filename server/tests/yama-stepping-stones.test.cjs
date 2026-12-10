// Run after `yarn build`: node --test tests/yama-stepping-stones.test.cjs
//
// The Judge of Yama's stepping stones, one jump a tick. Captured (rsprox 3285, ticks 4112-4119 and
// 104 jumps in all): each click puts the player on the stone in the first update after it, with the
// 27-cycle exact move from the old tile and 12196 in that same update, and the next click's jump
// comes on the very next tick (4114, 4115; 4117, 4118, 4119). Two clicks in one tick (4231) made one
// jump. Wiki (Yama): crossing "with no tick loss" decides whether the player beats the third attack.
//
// Real engine: every plugin loaded, the real domain instance and its stones, a real Player in
// World.process(), clicks through the real click entry (ObjectActionPacketListener.executeAction) at
// the client-input step of the player's turn. Only the network is stubbed.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Location } = require("../dist/game/model/Location");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");

const STONE = 56246;
const JUMP_ANIM = 12196;
/** Where the fall lands the player, before the first row (captured). */
const LANDING = [1479, 10077];

let core;
let Domain;
let index = 13900;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const config = require("../dist/game/definition/WorldDefinition");
  const readConfig = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  noAdmin.mock.restore();
  core = PM.getCoreApi();
  RegionManager.init();
  for (const [x, y] of [[1450, 10050], [1500, 10050], [1530, 10050], [1450, 10100], [1500, 10100], [1530, 10100]]) {
    RegionManager.loadMapFiles(x, y);
  }
  ObjectDefinition.init();
  PM.emitServerStartup({});
  // The domain asks whether A Kingdom Divided is done.
  PM.createApi("YamaSteppingStonesTest").onCustomEvent("quest:is-complete", (request) => {
    if (request.key === "a_kingdom_divided") request.complete = true;
  });
  Domain = require("../plugins/bosses/yama/Domain.Yama");
});
after(() => PM.emitServerShutdown({}));

/**
 * A player in their own domain, on the captured landing tile with the Judge's phase on, registered
 * in the World. `clicks` are played at the client-input step of the next World.process(); `frames`
 * records what each tick's update carries for the player.
 */
function judgePhase(t) {
  const clicks = [];
  const frames = [];
  const view = new PlayerSession(null);
  const session = {
    processPackets() {
      for (const [x, y] of clicks.splice(0)) {
        const at = domain.tile([x, y, 0]);
        new ObjectActionPacketListener().executeAction(p, STONE, at.getX(), at.getY(), 1);
      }
    },
    flush() {},
    sendClientPacket() { return true; },
    write() { return true; },
    isTileInScene() { return false; },
    hasNetworkClient() { return true; },
    getChannel() { return { connected: true, disconnect() {} }; },
  };
  const p = new Player(null);
  p.setIndex(index++);
  p.setUsername("yamastones" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.getSession = () => session;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => { messages.push(message); return p.getPacketSender(); });
  t.after(() => {
    Domain.sessionOf(p)?.end();
    if (core.World.getPlayers().get(p.getIndex()) === p) core.World.getPlayers().remove(p);
    else p.setRegistered(false);
    TaskManager.cancelTasks(p);
  });

  assert.equal(Domain.enter(p), true);
  const domain = Domain.sessionOf(p);
  for (let i = 0; i < 10 && p.getAttribute("yama:inside") == null && !domain.area.getPlayers?.().includes(p); i++) {
    ++core.World.processCycle;
    TaskManager.process();
  }
  // The fight, at the Judge's phase: what the stones read of it.
  domain.fight = { state: "judge", session: domain, judge: {}, stop() {} };
  p.moveTo(domain.tile([...LANDING, 0]));
  p.setRegistered(false);
  assert.equal(core.World.getPlayers().add(p), true);
  core.World.process(); // placed on the landing tile
  view.setPlayer(p);

  const world = () => domain.worldTile(p.getLocation()).slice(0, 2);
  /** One game tick with these clicks in it; returns what the update showed. */
  function tick(...stones) {
    clicks.push(...stones);
    let frame = null;
    const flush = session.flush;
    session.flush = () => {
      const v = view.createPlayerView(p);
      frame = { tile: world(), move: v.forcedMovement ?? null, anim: p.getAnimation?.()?.getId?.() };
      flush();
    };
    core.World.process();
    session.flush = flush;
    frame ??= { tile: world(), move: null };
    frames.push(frame);
    return frame;
  }
  return { p, domain, tick, frames, messages, world };
}

test("a stone click lands the player on it that tick, with the 27-cycle slide from the old tile (rsprox 3285 t4112)", (t) => {
  const f = judgePhase(t);
  const frame = f.tick([1479, 10079]);
  assert.deepEqual(frame.tile, [1479, 10079], "on the stone in the click's own update");
  assert.ok(frame.move, "the exact move goes out with it");
  assert.deepEqual(
    [frame.move.startDeltaX, frame.move.startDeltaY, frame.move.endDeltaX, frame.move.endDeltaY],
    [0, -2, 0, 0],
    "from the landing tile to the stone the player now stands on",
  );
  assert.equal(frame.move.endCycleOffset, 27);
  assert.equal(frame.move.direction, 1024);
});

test("jumps follow one a tick, each at the captured angle (rsprox 3285 t4112-4119)", (t) => {
  const f = judgePhase(t);
  // Captured order and angles: straight, one across east, one across west, straight, east, west.
  const route = [
    [[1479, 10079], 1024],
    [[1480, 10082], 1129],
    [[1479, 10085], 919],
    [[1479, 10088], 1024],
    [[1480, 10091], 1129],
    [[1479, 10094], 919],
  ];
  for (const [stone, angle] of route) {
    const frame = f.tick(stone);
    assert.deepEqual(frame.tile, stone, `on ${stone} the tick it was clicked`);
    assert.equal(frame.move?.direction, angle, `facing ${angle} for ${stone}`);
  }
  assert.equal(f.messages.includes("I can't reach that!"), false);
});

test("two clicks in one tick make one jump (rsprox 3285 t4231)", (t) => {
  const f = judgePhase(t);
  f.tick([1479, 10079]);
  const frame = f.tick([1480, 10082], [1479, 10085]);
  assert.deepEqual(frame.tile, [1480, 10082]);
  assert.deepEqual(f.tick().tile, [1480, 10082], "the second click made no jump of its own");
});

test("the jump's animation plays out: a free tick after the landing does not reset it", (t) => {
  const f = judgePhase(t);
  f.tick([1479, 10079]);
  const resets = [];
  const perform = f.p.performAnimation.bind(f.p);
  t.mock.method(f.p, "performAnimation", (animation) => { resets.push(animation.getId()); return perform(animation); });
  f.tick();
  f.tick();
  assert.deepEqual(resets, [], "no reset sent after the jump");
});

test("a stone up to 3 tiles away any way is in reach: two across and along a row (rsprox 3285)", (t) => {
  const f = judgePhase(t);
  // Captured jumps: 1479,10085 -> 1481,10088 (1216); 1479,10088 -> 1481,10088 (1536, t5011-5012
  // region); 1481,10085 -> 1479,10088 (832); 1481,10088 -> 1480,10091 (919).
  const route = [
    [[1479, 10079], 1024],
    [[1480, 10082], 1129],
    [[1479, 10085], 919],
    [[1481, 10088], 1216],
    [[1479, 10088], 512],
    [[1481, 10088], 1536],
    [[1480, 10091], 919],
  ];
  for (const [stone, angle] of route) {
    const frame = f.tick(stone);
    assert.deepEqual(frame.tile, stone, `on ${stone} the tick it was clicked`);
    assert.equal(frame.move?.direction, angle, `facing ${angle} for ${stone}`);
  }
  assert.equal(f.messages.includes("I can't reach that!"), false);
});

test("a stone 6 away from a stone: \"I can't reach that!\" and no jump (rsprox 3285 t5013)", (t) => {
  const f = judgePhase(t);
  for (const stone of [[1479, 10079], [1480, 10082], [1481, 10085], [1481, 10088]]) f.tick(stone);
  const frame = f.tick([1479, 10094]);
  assert.deepEqual(frame.tile, [1481, 10088]);
  assert.equal(frame.move, null);
  assert.deepEqual(f.messages.filter((m) => m === "I can't reach that!"), ["I can't reach that!"], "on the click's tick");
  f.tick();
  assert.equal(f.messages.filter((m) => m === "I can't reach that!").length, 1, "and once");
  assert.deepEqual(f.tick([1480, 10091]).tile, [1480, 10091], "the next stone in reach still jumps (t5015)");
});

test("from the landing, a stone out of reach walks the player towards it, not onto it (rsprox 3285 t5007-5008)", (t) => {
  const f = judgePhase(t);
  const walked = f.tick([1480, 10082]);
  assert.deepEqual(walked.tile, [1479, 10078], "a tile north, to the edge of the ground");
  assert.equal(walked.move, null, "no jump from 4 away");
  const frame = f.tick([1479, 10079]);
  assert.deepEqual(frame.tile, [1479, 10079]);
  assert.deepEqual([frame.move.startDeltaX, frame.move.startDeltaY], [0, -1], "the jump starts from 1479,10078");
});
