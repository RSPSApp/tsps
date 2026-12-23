// Run after `yarn build`: node --test tests/elemental-workshop-i-elemental.test.cjs
// An elemental rock waking with real packets, against public rsprox.com recordings.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./elemental-workshop-harness.cjs");

const { BIT } = h;
const ENTERED = BIT.book | BIT.key | BIT.wall | BIT.stairs;
const ROCK = [2703, 9894];
const BESIDE = [2703, 9893];
const EMERGE = 4865;
const ATTACK = 4868;
const ATTACK_SOUND = 1531;

before(h.start);
after(h.stop);

/** A miner and a rock; `f.rock` notes [tick, what] for the rock. */
function mine(t, at = BESIDE) {
  const { core } = h;
  const npc = core.NPC.create(core.NpcIdentifiers.ELEMENTAL_ROCK, new core.Location(...ROCK, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  const f = h.actor(t, at, { stage: ENTERED, items: [[core.ItemIdentifiers.BRONZE_PICKAXE]] });
  f.npc = npc;
  f.rock = [];
  const watch = (method, name) => {
    const original = npc[method].bind(npc);
    t.mock.method(npc, method, (...args) => { const what = name(...args); if (what) f.rock.push([f.clock, what]); return original(...args); });
  };
  watch("performAnimation", (animation) => `anim ${animation.getId()}`);
  watch("forceChat", (text) => `say ${text}`);
  watch("setMobileInteraction", (target) => target === f.p && "turns");
  t.after(() => { if (npc.isRegistered()) core.World.getNpcs().remove(npc); });
  return f;
}
const click = (f) => f.connection.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: 1 }]);
const first = (f, what) => f.rock.find(([, seen]) => seen.startsWith(what))?.[0];
const held = (f) => f.p.getMovementQueue().isMovementBlocked() || f.p.getCombat().isHeldStall();

// 6e2a6d89 t801-807, f1b34443 t1314-1320, c6dc7c40 t2093-2099, 6b75afd3 t13577-13583.
test("the rock rises for two ticks, turns to the miner on the third and first attacks on the sixth", async (t) => {
  for (const from of [BESIDE, [2703, 9890]]) {
    const f = mine(t, from);
    await click(f);
    h.tick(f, 12);
    const rose = first(f, `anim ${EMERGE}`);
    assert.equal(first(f, "say Grr... Ge'roff us!") - rose, 2);
    assert.equal(first(f, "turns") - rose, 3);
    assert.equal(first(f, `anim ${ATTACK}`) - rose, 6);
    assert.ok(f.seen.some(([tick, line]) => tick === rose + 6 && line === `sound ${ATTACK_SOUND}`));
    assert.deepEqual(h.since(f, rose, /^varbit 12393/), ["1 varbit 12393=1", "2 varbit 12393=0"]);
    h.logout(f);
    h.core.World.getNpcs().remove(f.npc);
  }
});

test("the miner cannot walk off or click away while it rises, and can afterwards", async (t) => {
  const f = mine(t);
  await click(f);
  h.tick(f);
  for (let i = 0; i < 2; i++) {
    await h.walk(f, 2703, 9891);
    h.tick(f);
    assert.deepEqual(h.at(f), BESIDE);
  }
  assert.equal(held(f), false);
  await h.walk(f, 2703, 9891);
  h.tick(f, 2);
  assert.notDeepEqual(h.at(f), BESIDE);
});

test("a miner moved, killed or logged out while it rises is not left held, and the rock still wakes", async (t) => {
  const ends = {
    moved: (f) => f.p.moveTo(new h.core.Location(2720, 9895, 0)),
    died: (f) => f.p.setHitpoints(0),
    "logged out": (f) => h.logout(f),
  };
  for (const [name, stop] of Object.entries(ends)) {
    const f = mine(t);
    await click(f);
    h.tick(f);
    assert.equal(held(f), true, name);
    stop(f);
    h.tick(f, 3);
    assert.equal(f.p.getCombat().isHeldStall(), false, name);
    assert.ok(first(f, "say Grr... Ge'roff us!"), name);
    if (name !== "moved") assert.equal(first(f, "turns"), undefined, name);
    h.logout(f);
    h.core.World.getNpcs().remove(f.npc);
  }
});
