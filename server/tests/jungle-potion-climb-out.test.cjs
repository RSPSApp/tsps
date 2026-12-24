// Run after `yarn build`: node --test tests/jungle-potion-climb-out.test.cjs
// Pothole Cave's hand holds against five rsprox.com recordings (revisions 242 and 243, normal worlds): the message box
// closes and the player is out on one tick, the tick it is continued (04a1ebe93855449b8c2fcc6ad53851e5 t3448,
// eccb0e8991794333b2b680e655c7bfc1 t2606). Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HAND_HOLDS = [2830, 9522];
const BESIDE = [2830, 9521, 0];
const ON_THE_ROCKS = [2830, 9522, 0];
const OUTSIDE = [2823, 3120, 0];
const MESSAGEBOX = 229;

before(async () => {
  h.key = "jungle_potion";
  await h.setup([[2830, 9520], [2823, 3120]], { definitions: true });
});
after(() => h.teardown());

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const box = (f) => f.player.getPacketSender().getChatboxGroupId() === MESSAGEBOX && h.shown(f) !== null;
async function climb(t) {
  const f = h.actor(t, { stage: 10, at: BESIDE, done: [] });
  await h.clickObject(f, h.core.ObjectIdentifiers.HAND_HOLDS, HAND_HOLDS);
  assert.equal(h.shown(f)?.text, "You attempt to climb the rocks back out.");
  h.ticks(f, 3);
  assert.deepEqual([at(f), box(f)], [ON_THE_ROCKS, true], "inside while the box shows");
  return f;
}
const press = (f) => f.connection.dispatch([{ type: "dialogue_continue", widgetId: (MESSAGEBOX << 16) | 4, childIndex: -1 }]);

test("the box closes and the player is outside on the tick it is continued", async (t) => {
  const f = await climb(t);
  await press(f);
  h.tick(f);
  assert.deepEqual([at(f), box(f)], [OUTSIDE, false]);
});

test("two Continues on one tick move the player once, and nothing is left to move them back", async (t) => {
  const f = await climb(t);
  await press(f);
  await press(f);
  h.tick(f);
  assert.deepEqual(at(f), OUTSIDE);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 4);
  assert.deepEqual(at(f), [3222, 3218, 0]);
});

test("a teleport, a walk, a death or a logout with the box up: a late Continue does not pull the player out", async (t) => {
  for (const [how, leave] of Object.entries({
    teleport: (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false),
    walk: (f) => f.connection.dispatch([{ type: "move", worldX: 2830, worldY: 9519, modifierFlags: 0, run: false }]),
    death: (f) => f.player.appendDeath(),
    logout: (f) => {
      h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
      f.player.setRegistered(false);
    },
  })) {
    const f = await climb(t);
    await leave(f);
    if (how !== "logout") h.ticks(f, 1);
    await press(f);
    h.ticks(f, 10);
    assert.notDeepEqual(at(f), OUTSIDE, how);
  }
});
