// Run after `yarn build`: node --test tests/multi-splat-damage-caps.test.cjs
// Real players, NPCs and PendingHits with several splats, through the real hit-modify hook: a damage limit on a hit
// covers the whole hit, and a splat that missed stays a miss. Normal mode caps each splat of Verzik's first phase
// (Verzik.TheatreOfBlood.js, per part), so the solo raid's cap of 10 is per splat too; the hitpoints she has left are shared.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

let core;
let Entry;

before(async () => {
  await h.setup([[3200, 3200]]);
  core = h.core;
  Entry = require("../plugins/minigames/tob/Entry.TheatreOfBlood")._test;
});
after(() => h.teardown());

const method = () => new (class extends core.CombatMethod { type() { return core.CombatType.RANGED; } })();

function npcAt(t, id, hitpoints) {
  const npc = core.NPC.create(id, new core.Location(3206, 3205, 0));
  npc.setRegistered(true);
  npc.setNeedsPlacement(false);
  npc.setMaxHitpoints(hitpoints);
  npc.setHitpoints(hitpoints);
  t.after(() => { npc.getCombat().getHitQueue().clear(); npc.setRegistered(false); core.TaskManager.cancelTasks(npc); });
  return npc;
}

/** A real player's hit with one splat per roll (0 is a miss), not yet landed. */
function hitWith(t, player, npc, rolls) {
  const rolled = [...rolls];
  t.mock.method(core.CombatFactory, "getHitDamage", () => new core.HitDamage(rolled.shift(), core.HitMask.RED));
  const hit = new core.PendingHit(player, npc, method(), { hitAmount: rolls.length, delay: 0, rollAccuracy: false });
  t.mock.restoreAll();
  assert.deepEqual(hit.getHits().map((part) => part.getDamage()), rolls, "the hit starts as rolled");
  return hit;
}

const splats = (hit) => hit.getHits().map((part) => part.getDamage());

function verzik(t, phase, hitpoints = 300) {
  const { player } = h.actor(t, { at: [3205, 3205, 0], done: [] });
  const npc = npcAt(t, core.NpcIdentifiers.MAN, hitpoints);
  Entry.NPC_RAIDS.set(npc, { raid: { room: 5, phase, boss: npc, player } });
  t.after(() => Entry.NPC_RAIDS.delete(npc));
  return { player, npc };
}

test("the solo raid's Verzik in phase 0 limits each splat of a hit to 10, and a miss stays a miss", (t) => {
  const { player, npc } = verzik(t, 0);
  const hit = hitWith(t, player, npc, [8, 0, 25, 7]);
  h.PM.emitNpcHitModify(npc, hit);
  assert.deepEqual(splats(hit), [8, 0, 10, 7]);
  assert.equal(hit.getTotalDamage(), 25);
});

test("the solo raid's Verzik before phase 2 shares the hitpoints she has left across the splats of a hit", (t) => {
  const { player, npc } = verzik(t, 1, 300);
  const hit = hitWith(t, player, npc, [30, 0, 30]);
  npc.setHitpoints(41);
  h.PM.emitNpcHitModify(npc, hit);
  assert.deepEqual(splats(hit), [30, 0, 10], "she is left on 1 hitpoint, not 90 damage");
  assert.equal(hit.getTotalDamage(), 40);
});

test("a hit that is already within the limits is left as it was", (t) => {
  const { player, npc } = verzik(t, 1, 300);
  const hit = hitWith(t, player, npc, [9, 10]);
  h.PM.emitNpcHitModify(npc, hit);
  assert.deepEqual(splats(hit), [9, 10]);
});
