// Run after `yarn build`: node --test tests/children-of-the-sun-marking.test.cjs
//
// Marking the guards of Children of the Sun: from how far off, and what the marked guard does, as the public recordings listed
// in docs/quests/children-of-the-sun/README.md show it. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const MARKED = "You mark the guard.";
/** The four disguised guards' marks, for the hand-in. */
const FOUR = 0b1111;
let core, N;

before(async () => {
  h.key = "children_of_the_sun";
  await h.setup([[3224, 3426], [3259, 3398]], { definitions: true });
  ({ core } = h);
  N = core.NpcIdentifiers;
});
after(() => h.teardown());

const own = (f) => [...core.World.getNpcs()].filter((npc) => npc && npc.isRegistered() && npc.getOwner?.() === f.player);
const tile = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const guard = (f, ...ids) => own(f).find((npc) => ids.includes(npc.getId()));
const guards = (f) => own(f).filter((npc) => npc.getId() >= N.GUARD_187 && npc.getId() <= N.GUARD_216);

function login(t, stage, at, attributes = {}) {
  const f = h.actor(t, { stage, at, done: [], attributes: { "children-of-the-sun:schema": 2, ...attributes } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 5);
  return f;
}

/** Clicks the guard's option, and ticks until something is said or `limit` ticks are over. */
async function click(f, npc, limit = 12) {
  const from = f.messages.length;
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  let ticks = 0;
  while (f.messages.length === from && ticks < limit) { h.tick(f); ticks++; }
  return { ticks, text: f.messages[from]?.text };
}

test("a guard is marked from three tiles off with no step, and the walk to one further off ends there (f5e4a7bb t8794, 8832)", async (t) => {
  const near = login(t, 12, [3211, 3421, 0]);
  const marked = await click(near, guard(near, N.GUARD_187));
  assert.equal(marked.text, MARKED);
  assert.ok(marked.ticks <= 1);
  h.ticks(near, 3);
  assert.deepEqual(tile(near.player), [3211, 3421]);

  const far = login(t, 12, [3242, 3430, 0]);
  const third = guard(far, N.GUARD_193);
  third.moveTo(new core.Location(3246, 3430, 0));
  assert.equal((await click(far, third)).text, MARKED);
  h.ticks(far, 3);
  assert.equal(tile(far.player)[1], 3430);
  assert.ok([3243, 3244].includes(tile(far.player)[0]), `${tile(far.player)}`);
});

test("a wall between them still has to be walked round", async (t) => {
  const f = login(t, 12, [3237, 3425, 0]); // inside Lowe's shop, two tiles from the guard on its wall
  const from = f.messages.length;
  await f.connection.dispatch([{ type: "npc_option", index: guard(f, N.GUARD_196).getIndex(), clickType: 1 }]);
  h.tick(f);
  assert.equal(f.messages.slice(from).some(({ text }) => text === MARKED), false);
});

test("a guard who is marked or unmarked stays where he is, the same guard (fd0123f7 t532-537)", async (t) => {
  const f = login(t, 12, [3223, 3431, 0]);
  const second = guard(f, N.GUARD_190);
  second.moveTo(new core.Location(3223, 3432, 0));
  assert.equal((await click(f, second)).text, MARKED);
  assert.deepEqual([second.isRegistered(), second.getId(), ...tile(second)], [true, N.GUARD_191, 3223, 3432]);
  assert.equal(guards(f).length, 10);
  assert.deepEqual([second.getSpawnPosition().getX(), second.getSpawnPosition().getY()], [3222, 3430], "and walks about the same post");
  await click(f, second);
  assert.deepEqual([second.isRegistered(), second.getId(), ...tile(second)], [true, N.GUARD_190, 3223, 3432]);
  assert.equal(guards(f).length, 10);
});

test("Tobyn's briefing and the arrest leave the guards where they are", async (t) => {
  const f = login(t, 10, [3211, 3436, 0]);
  const before = guards(f);
  const away = before.find((npc) => npc.getId() === N.GUARD_216);
  away.moveTo(new core.Location(3215, 3435, 0));
  h.quest().setStage(f.player, 12);
  f.player.setAttribute("quest.children_of_the_sun.guards", FOUR);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual([away.getId(), ...tile(away)], [N.GUARD_214, 3215, 3435]);
  assert.deepEqual(new Set(guards(f)), new Set(before));

  await h.talk(f, own(f).find((npc) => npc.getId() === N.SERGEANT_TOBYN));
  for (let i = 0; i < 60 && h.stage(f) < 14; i++) {
    if (h.shown(f)?.text) await h.continueLine(f); else h.tick(f);
  }
  assert.equal(h.stage(f), 14);
  assert.equal(guards(f).length, 6);
  assert.deepEqual([away.isRegistered(), away.getId(), ...tile(away)], [true, N.GUARD_216, 3215, 3435]);
});
