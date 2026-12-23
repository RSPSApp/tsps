// Run after `yarn build`: node --test tests/queen-of-thieves-manhole.test.cjs
//
// Down Port Piscarilius' manhole and back up its ladder, against five public rsprox.com recordings on normal worlds
// (427e2a86dee6450c859eca6217a36def ticks 3989-3994 and 4073-4076 are one of each). Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { encodeVarbit } = require("../dist/net/protocol/ClientProtocol");

const MANHOLE = [1813, 3745], LADDER = [1813, 10145];
const CLOSED = 31706, OPEN = 31707, UP = 31708;
const CLIMB_DOWN = 827, CLIMB_UP = 828;
const DOWN_MESSAGE = "You climb down through the manhole.", UP_MESSAGE = "You climb up the ladder.";
const STAGE_VARBIT = 6037, BUSY_VARBIT = 12393;
const BUSY_PACKETS = [0, 1].map((value) => Buffer.from(encodeVarbit(BUSY_VARBIT, value)));
let core;

before(async () => {
  h.key = "the_queen_of_thieves";
  await h.setup([MANHOLE, LADDER], { definitions: true });
  core = h.core;
  // The server's order (Player.process): the player steps, then looks for an arrival. The harness looks first.
  h.tick = (f) => {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    const from = where(f);
    f.player.getMovementQueue().process();
    if (String(where(f)) !== String(from)) f.stepped = f.tick;
    core.TaskManager.processWalkTo(f.player.getIndex());
    AreaManager.process(f.player);
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
    f.path.push([f.tick, ...where(f)]);
  };
});
after(h.teardown);

const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const at = (id, [x, y]) => core.MapObjects.get(id, new core.Location(x, y, 0), null);
function swap(from, to) {
  const object = at(from, MANHOLE);
  if (!object) return;
  core.ObjectManager.deregister(object, true);
  core.ObjectManager.register(new core.GameObject(to, new core.Location(...MANHOLE, 0), object.getType(), object.getFace(), null), true);
}
function actor(t, tile, stage = 4) {
  const f = h.actor(t, { stage, at: [...tile, 0], done: ["client_of_kourend"] });
  f.path = [];
  f.busy = [];
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet, ...rest) => {
    const value = BUSY_PACKETS.findIndex((busy) => busy.equals(Buffer.from(packet)));
    if (value >= 0) f.busy.push([f.tick, value]);
    return send(packet, ...rest);
  };
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  h.ticks(f, 2);
  t.after(() => swap(OPEN, CLOSED));
  return f;
}
const click = (f, id, [x, y]) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const walk = (f, x, y) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);
const said = (f, text) => f.messages.filter((message) => message.text === text).map(({ tick }) => tick);
const animated = (f, id) => f.animations.filter((animation) => animation.id === id).map(({ tick }) => tick);
const landed = (f, y) => f.path.find(([, , to]) => (y > 10000 ? to > 10000 : to < 10000))?.[0];

const CLIMBS = [
  { name: "the manhole", id: OPEN, loc: MANHOLE, far: [1818, 3747], beside: [1812, 3745], away: [1808, 3749], animation: CLIMB_DOWN, message: DOWN_MESSAGE, to: LADDER, wait: 1, busy: false },
  { name: "the ladder", id: UP, loc: LADDER, far: [1811, 10140], beside: [1812, 10145], away: [1812, 10140], animation: CLIMB_UP, message: UP_MESSAGE, to: [1812, 3745], wait: 2, busy: true },
];
for (const { name, id, loc, far, beside, away, animation, message, to, wait, busy } of CLIMBS) {
  test(`${name} walked up to: message and climb together ${wait} after the last step, landing a tick later`, async (t) => {
    const f = actor(t, far);
    swap(CLOSED, OPEN);
    await click(f, id, loc);
    let last;
    for (let i = 0; i < 15 && !animated(f, animation).length; i++) { last = f.stepped; h.tick(f); }
    const [start] = animated(f, animation);
    assert.equal(start - last, wait);
    assert.deepEqual(said(f, message), [start]);
    h.ticks(f, 3);
    assert.equal(landed(f, to[1]), start + 1);
    assert.deepEqual(where(f), to);
    assert.deepEqual(f.busy, busy ? [[start, 1], [start + 1, 0]] : [], "the busy varbit's packets");
  });

  test(`${name} from beside it: on the click's own tick`, async (t) => {
    const f = actor(t, beside);
    swap(CLOSED, OPEN);
    await click(f, id, loc);
    const start = f.tick + 1;
    h.ticks(f, 4);
    assert.deepEqual([said(f, message), animated(f, animation), landed(f, to[1])], [[start], [start], start + 1]);
    assert.deepEqual(f.busy, [], "none without a walk");
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });

  test(`${name} clicked twice in a tick is climbed once, with one message`, async (t) => {
    for (const from of [far, beside]) {
      const f = actor(t, from);
      swap(CLOSED, OPEN);
      await click(f, id, loc);
      await click(f, id, loc);
      h.ticks(f, 12);
      assert.deepEqual([said(f, message).length, animated(f, animation).length], [1, 1]);
      assert.deepEqual(where(f), to);
    }
  });

  test(`${name}: walking away on the way there climbs nothing and says nothing`, async (t) => {
    const f = actor(t, far);
    swap(CLOSED, OPEN);
    await click(f, id, loc);
    h.tick(f);
    await walk(f, ...away);
    h.ticks(f, 10);
    assert.deepEqual([said(f, message), animated(f, animation), where(f)], [[], [], away]);
  });

  test(`${name}: being moved or dying between the climb and the landing leaves the player where that put them`, async (t) => {
    for (const [end, stay] of [[(f) => f.player.moveTo(new core.Location(3222, 3218, 0)), [3222, 3218]], [(f) => f.player.setHitpoints(0), beside]]) {
      const f = actor(t, beside);
      swap(CLOSED, OPEN);
      await click(f, id, loc);
      h.tick(f);
      end(f);
      h.tick(f);
      assert.deepEqual(where(f), stay);
      if (stay !== beside) assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    }
  });
}

const ENDS = {
  "moved": (f) => f.player.moveTo(new core.Location(3222, 3218, 0)),
  "killed": (f) => f.player.setHitpoints(0),
  "logged out": (f) => f.player.setRegistered(false),
  "whose tasks are cancelled": (f) => { core.TaskManager.cancelTasks(f.player); core.TaskManager.cancelTasks(f.player.getIndex()); },
};
for (const [how, end] of Object.entries(ENDS)) {
  test(`a player ${how} between the ladder's climb and its landing is not left busy`, async (t) => {
    const f = actor(t, [1811, 10140]);
    await click(f, UP, LADDER);
    for (let i = 0; i < 15 && !animated(f, CLIMB_UP).length; i++) h.tick(f);
    const [start] = animated(f, CLIMB_UP);
    assert.deepEqual(f.busy, [[start, 1]]);
    end(f);
    h.ticks(f, 3);
    assert.deepEqual(f.busy, [[start, 1], [start + 1, 0]]);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);
  });
}

test("the first climb down with Robert's directions moves the quest on with the message", async (t) => {
  const f = actor(t, [1818, 3747]);
  swap(CLOSED, OPEN);
  await click(f, OPEN, MANHOLE);
  h.ticks(f, 10);
  const varbits = f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === STAGE_VARBIT && args[1] === 5).map(({ tick }) => tick);
  assert.deepEqual(varbits, said(f, DOWN_MESSAGE));
});

test("the ladder leaves the manhole above it open", async (t) => {
  const f = actor(t, [1812, 10145]);
  assert.ok(at(CLOSED, MANHOLE));
  await click(f, UP, LADDER);
  h.ticks(f, 4);
  assert.ok(at(OPEN, MANHOLE));
});
