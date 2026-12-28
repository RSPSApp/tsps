// Run after `yarn build`: node --test tests/biohazard-cupboards.test.cjs
//
// Jerico's and Nurse Sarah's cupboards, tick by tick, as public rsprox.com recordings on normal worlds show them
// (named at each test). Real packets, every plugin, the server's own turn.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const REACH = 536, SOUND = 58, OPENS = "You open the cupboard.";
const JERICO = { shut: 2056, open: 2057, at: [2611, 3326], stage: 2, beside: [2611, 3325, 0], from: [2611, 3323, 0] };
const SARAH = { shut: 2062, open: 2063, at: [2517, 3276], stage: 6, beside: [2517, 3275, 0], from: [2518, 3273, 0] };

before(async () => {
  h.key = "biohazard";
  await h.setup([JERICO.at, SARAH.at], { definitions: true });
  h.tick = (f) => {
    f.tick++;
    const was = where(f);
    h.core.World.process();
    if (where(f) !== was) f.stepped = f.tick;
    if (f.opened === null && loc(f.cupboard.open, f.cupboard)) f.opened = f.tick;
  };
});
after(h.teardown);

const where = (f) => f.player.getLocation().toString();
const loc = (id, { at: [x, y] }) => h.core.MapObjects.get(id, new h.core.Location(x, y, 0));

function actor(t, cupboard, at) {
  const f = h.actor(t, { stage: cupboard.stage, at, done: ["plague_city"] });
  Object.assign(f, { cupboard, opened: null });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  h.ticks(f, 3);
  f.calls.length = f.animations.length = 0;
  t.after(() => {
    const open = loc(cupboard.open, cupboard);
    if (!open) return;
    h.core.ObjectManager.deregister(open, true);
    h.core.ObjectManager.register(new h.core.GameObject(cupboard.shut, open.getLocation(), open.getType(), open.getFace(), null), true);
  });
  return f;
}

const click = (f, id) => f.connection.dispatch([{ type: "object_option", id, x: f.cupboard.at[0], y: f.cupboard.at[1], clickType: 1 }]);
const said = (f) => f.messages.find(({ text }) => text === OPENS)?.tick;
const reached = (f) => f.animations.find(({ id }) => id === REACH)?.tick;
const heard = (f) => f.calls.find(({ name, args }) => name === "sendSoundEffect" && args[0] === SOUND)?.tick;

// Standing there: 3dbbd0ed20244e8bbb768da411822849 t412-413, a8eb6d7663f545469af0d2609e8a32c1 t559-560.
// Walked up: 3dbbd0ed t688-691 (the last step, the message, the reach, the open cupboard).
for (const [name, cupboard] of [["Jerico's", JERICO], ["Nurse Sarah's", SARAH]]) {
  test(`${name} cupboard: reached for at once from beside it, a tick later after a walk`, async (t) => {
    const beside = actor(t, cupboard, cupboard.beside);
    await click(beside, cupboard.shut);
    h.ticks(beside, 6);
    const at = said(beside);
    assert.deepEqual([reached(beside), heard(beside), beside.opened].map((tick) => tick - at), [0, 0, 1]);
  });
  test(`${name} cupboard after a walk`, async (t) => {
    const walked = actor(t, cupboard, cupboard.from);
    await click(walked, cupboard.shut);
    h.ticks(walked, 10);
    const at = said(walked);
    assert.deepEqual([walked.stepped, reached(walked), heard(walked), walked.opened].map((tick) => tick - at), [-1, 1, 1, 2]);
  });
}

test("a player who begins a teleport, or dies, on the tick between does not reach for it", async (t) => {
  for (const [name, leave] of [
    ["a teleport", (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false)],
    ["a death", (f) => f.player.appendDeath()],
  ]) {
    const f = actor(t, JERICO, JERICO.from);
    await click(f, JERICO.shut);
    for (let i = 0; i < 10 && said(f) === undefined; i++) h.tick(f);
    leave(f);
    h.ticks(f, 3);
    assert.deepEqual([reached(f), f.opened], [undefined, null], name);
  }
});

test("a click made during the arrive delay is ignored", async (t) => {
  const f = actor(t, JERICO, JERICO.from);
  await click(f, JERICO.shut);
  for (let i = 0; i < 10 && said(f) === undefined; i++) h.tick(f);
  await f.connection.dispatch([{ type: "move", worldX: 2611, worldY: 3322, modifierFlags: 0 }]);
  h.ticks(f, 3);
  assert.deepEqual([reached(f) - said(f), f.opened - said(f), f.player.getLocation().getY()], [1, 2, 3325]);
});
