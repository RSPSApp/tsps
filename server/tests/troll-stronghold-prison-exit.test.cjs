// Run after `yarn build`: node --test tests/troll-stronghold-prison-exit.test.cjs
//
// The prison's back exit, against the one public rsprox.com recording that uses it:
// eccb0e8991794333b2b680e655c7bfc1 t1327-1330 (docs/quests/troll-stronghold/README.md). Real packets, every plugin.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const EXIT = { id: 3761, at: [2823, 10048] };
const INSIDE = [2825, 10050, 0], OUTSIDE = [2827, 3646, 0];
const USED_VARBIT = 1;
const USED = "troll-stronghold:prison-exit-used";
const LINE = "You open the door.";
let core;

before(async () => {
  h.key = "troll_stronghold";
  await h.setup([EXIT.at, OUTSIDE], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const click = (f) => f.connection.dispatch([{ type: "object_option", id: EXIT.id, x: EXIT.at[0], y: EXIT.at[1], clickType: 1 }]);
/** The chat without the pass's music unlocks. */
const chat = (f) => f.messages.filter(({ text }) => !text.includes("new music track"));
const lines = (f) => chat(f).map(({ text }) => text);
const varbits = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === USED_VARBIT).map(({ tick, args }) => [tick, args[1]]);
function actor(t, options = {}) {
  const f = h.actor(t, { stage: 40, at: INSIDE, done: ["death_plateau"], ...options });
  h.ticks(f, 6); // a fresh login is busy for its first ticks
  f.calls.length = f.messages.length = 0;
  return f;
}
/** Ticks until the player is outside; returns that tick. */
function leave(f) {
  for (let i = 0; i < 12 && at(f)[1] > 10000; i++) h.tick(f);
  assert.deepEqual(at(f), OUTSIDE);
  return f.tick;
}

test("the line, varbit 1 and the landing in the pass on one tick", async (t) => {
  const f = actor(t);
  await click(f);
  const when = leave(f);
  assert.deepEqual(chat(f).map(({ tick, text }) => [tick, text]), [[when, LINE]]);
  assert.deepEqual(varbits(f), [[when, 1]]);
});

test("the second time: the line, and the varbit is not sent again", async (t) => {
  const f = actor(t, { attributes: { [USED]: true } });
  await click(f);
  leave(f);
  assert.deepEqual([lines(f), varbits(f)], [[LINE], []]);
});

test("login sends the saved varbit", async (t) => {
  for (const [attributes, value] of [[{}, 0], [{ [USED]: true }, 1]]) {
    const f = actor(t, { attributes });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual(varbits(f), [[f.tick, value]]);
  }
});

test("two clicks in one tick leave once", async (t) => {
  const f = actor(t);
  await click(f);
  await click(f);
  leave(f);
  h.ticks(f, 3);
  assert.deepEqual([lines(f), at(f)], [[LINE], OUTSIDE]);
});

test("walking off before the exit does nothing", async (t) => {
  const f = actor(t, { at: [2828, 10056, 0] });
  await click(f);
  h.tick(f);
  await f.connection.dispatch([{ type: "move", worldX: 2830, worldY: 10058, modifierFlags: 0, run: false }]);
  h.ticks(f, 10);
  assert.deepEqual([lines(f), varbits(f)], [[], []]);
  assert.ok(at(f)[1] > 10000);
});
