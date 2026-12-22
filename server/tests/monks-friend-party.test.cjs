// Run after `yarn build`: node --test tests/monks-friend-party.test.cjs
//
// Monk's Friend's party: the player is busy (varbit 12393) from Omad's talk to the scroll in public rsprox.com
// recordings 29dea3267cbf4eecba1aada91edf2acd t979-1023, 2ffabf3c62dd482587cd002761c781e9 t27999-28084 and
// 64d3e30e43ad471484756cf1939fcdfe t701-744. In the first, a balloon clicked at t1011 is not popped.
// Real packets, every plugin, the real cache and map; each tick is the server's own Player.process.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const STAGE_FIXED_CART = 70;
const STAGE_COMPLETE = 80;
const PARTY_TICKS = 36;
const STAMP = 794;
const FIRST_BALLOON = 115;
const LAST_BALLOON = 122;

before(async () => {
  h.key = "monks_friend";
  await h.setup([[2606, 3210]], { definitions: true });
});
after(h.teardown);

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];

function serverTick(f) {
  f.tick++;
  h.core.World.processCycle++;
  h.core.TaskManager.process();
  f.connection.processTurnPackets(); // Player.process reads its client input first
  f.player.process();
  f.player.needsPlacement = false;
  f.player.resetUpdating();
}

/** Talks to Omad until the party's first tick. */
async function party(t) {
  const f = h.actor(t, { stage: STAGE_FIXED_CART, at: [2606, 3212, 0], done: [] });
  const omad = h.spawn(f, h.core.NpcIdentifiers.BROTHER_OMAD, [2606, 3211, 0]);
  await h.converse(f, async () => {
    await h.talk(f, omad);
    while (h.shown(f).text !== "OK, let's party!") await h.continueLine(f);
  }, []);
  assert.equal(h.stage(f), STAGE_FIXED_CART);
  return f;
}

function balloon() {
  for (let x = 2602; x <= 2610; x++) {
    for (let y = 3207; y <= 3217; y++) {
      for (let id = FIRST_BALLOON; id <= LAST_BALLOON; id++) {
        if (h.core.MapObjects.get(id, new h.core.Location(x, y, 0), null)) return { id, x, y };
      }
    }
  }
  return null;
}

test("walks and balloon clicks during the party do nothing, and work again once the quest is complete", async (t) => {
  const f = await party(t);
  for (let i = 0; i < 6; i++) serverTick(f);
  const target = balloon();
  assert.ok(target, "a balloon is up");
  const start = at(f);
  await f.connection.dispatch([{ type: "object_option", id: target.id, x: target.x, y: target.y, clickType: 1 }]);
  serverTick(f);
  await f.connection.dispatch([{ type: "move", worldX: 2604, worldY: 3216, modifierFlags: 0 }]);
  for (let i = 0; i < PARTY_TICKS && h.stage(f) !== STAGE_COMPLETE; i++) {
    assert.deepEqual(at(f), start);
    serverTick(f);
  }
  assert.equal(h.stage(f), STAGE_COMPLETE);
  assert.deepEqual(at(f), start);
  assert.ok(!f.animations.some((entry) => entry.id === STAMP));

  await f.connection.dispatch([{ type: "object_option", id: target.id, x: target.x, y: target.y, clickType: 1 }]);
  for (let i = 0; i < 20 && !f.animations.some((entry) => entry.id === STAMP); i++) serverTick(f);
  assert.ok(f.animations.some((entry) => entry.id === STAMP), "the next click pops it");
});

test("a party whose end never comes does not hold the player for longer", async (t) => {
  const f = await party(t);
  h.core.TaskManager.cancelTasks(f.player);
  for (let i = 0; i < PARTY_TICKS; i++) serverTick(f);
  assert.equal(h.stage(f), STAGE_FIXED_CART);
  const start = at(f);
  await f.connection.dispatch([{ type: "move", worldX: 2604, worldY: 3216, modifierFlags: 0 }]);
  serverTick(f);
  serverTick(f);
  assert.notDeepEqual(at(f), start);
});

test("the party does not hold another player", async (t) => {
  await party(t);
  const other = h.actor(t, { at: [2606, 3214, 0], done: [] });
  serverTick(other); // placed
  await other.connection.dispatch([{ type: "move", worldX: 2604, worldY: 3216, modifierFlags: 0 }]);
  serverTick(other);
  serverTick(other);
  assert.notDeepEqual(at(other), [2606, 3214]);
});
