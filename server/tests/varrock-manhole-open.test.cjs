// Run after `yarn build`: node --test tests/varrock-manhole-open.test.cjs
//
// Varrock's manhole (manholeclosed 881 at 3237,3458): Open pulls back the cover with the spam
// line "You pull back the cover from over the manhole." and synth 54 on the swap tick, and no
// animation plays (20261029T203602 scrubbed capture, click t1070, line/swap/synth t1071).
// The name-based Manhole handler must not give that line or sound to Port Piscarilius' manhole.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const VARROCK = [3237, 3458, 0], PISCARILIUS = [1813, 3745, 0];
const CLOSED = 881, OPEN = 882, PISC_CLOSED = 31706, PISC_OPEN = 31707;
const OPEN_MESSAGE = "You pull back the cover from over the manhole.";
let core;

before(async () => {
  h.key = "the_queen_of_thieves";
  await h.setup([[3237, 3458], [1813, 3745]], { definitions: true });
  core = h.core;
});
after(h.teardown);

const at = (id, tile) => core.MapObjects.get(id, new core.Location(...tile), null);
function reset(t, openId, closedId, tile) {
  t.after(() => {
    const object = at(openId, tile);
    if (!object) return;
    core.ObjectManager.deregister(object, true);
    core.ObjectManager.register(new core.GameObject(closedId, new core.Location(...tile), object.getType(), object.getFace(), null), true);
  });
}
const click = (f, id, tile) => f.connection.dispatch([{ type: "object_option", id, x: tile[0], y: tile[1], clickType: 1 }]);
function actor(t, at) {
  const f = h.actor(t, { at, done: ["client_of_kourend"] });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  h.ticks(f, 2);
  f.messages.length = 0;
  f.calls.length = 0;
  f.animations.length = 0;
  return f;
}
const said = (f, text) => f.messages.filter((message) => message.text === text).map(({ tick }) => tick);
const sounds = (f, id) => f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === id).map((c) => c.tick);

test("opening Varrock's manhole pulls back the cover with synth 54 and no animation", async (t) => {
  const f = actor(t, [3237, 3457, 0]);
  reset(t, OPEN, CLOSED, VARROCK);
  assert.ok(at(CLOSED, VARROCK), "the closed manhole stands at 3237,3458");
  await click(f, CLOSED, VARROCK);
  h.ticks(f, 5);
  assert.deepEqual(said(f, OPEN_MESSAGE).length, 1, "the pull-back line plays once");
  const [lineTick] = said(f, OPEN_MESSAGE);
  assert.deepEqual(sounds(f, 54), [lineTick], "synth 54 lands on the same tick as the line");
  assert.deepEqual(f.animations, [], "no climb animation on open");
  assert.ok(at(OPEN, VARROCK), "the open manhole (882) replaces the closed one");
  assert.equal(at(CLOSED, VARROCK), null, "the closed manhole is gone");
});

test("Port Piscarilius' manhole does not get the Varrock line or sound", async (t) => {
  const f = actor(t, [1812, 3745, 0]);
  reset(t, PISC_OPEN, PISC_CLOSED, PISCARILIUS);
  assert.ok(at(PISC_CLOSED, PISCARILIUS), "the closed manhole stands at 1813,3745");
  await click(f, PISC_CLOSED, PISCARILIUS);
  h.ticks(f, 5);
  assert.deepEqual(said(f, OPEN_MESSAGE), [], "no pull-back line at Piscarilius");
  assert.deepEqual(sounds(f, 54), [], "no synth 54 at Piscarilius");
  assert.ok(at(PISC_OPEN, PISCARILIUS), "its cover still opens");
});
