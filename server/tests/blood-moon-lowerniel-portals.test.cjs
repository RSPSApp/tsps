// Run after `yarn build`: node --test tests/blood-moon-lowerniel-portals.test.cjs
//
// The Blood Moon Rises, the final duel: below 2,100 HP the obliterate brings twelve portals (Blood_moon_rises_p6 690-692),
// four of them east of the arena at x 2515. Each must stay in the duel's private area, or the player stops seeing it
// before its first wave. Real quest plugin, player, cache, map and area manager; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const Q = "quest.the_blood_moon_rises.";
const LOWERNIEL = 16204, PORTAL = 16206, HALLOWED_FLAIL = 33718;
const FINAL = 100;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2505, 7838]], { definitions: true });
});
after(() => h.teardown());

const owned = (f, id) => {
  const found = [];
  h.core.World.getNpcs().forEach((npc) => { if (npc?.getId() === id && npc.getOwner() === f.player) found.push(npc); });
  return found;
};

test("in the last duel Lowerniel takes damage from the Hallowed flail and none from a whip", (t) => {
  const f = h.actor(t, { at: [2502, 7838, 3], stage: FINAL, items: [HALLOWED_FLAIL],
    attributes: { [`${Q}final-drakan-supplies`]: true } });
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, stepId: "t7FMNM" });
  const [boss] = owned(f, LOWERNIEL);
  f.npcs.push(boss);
  const whip = h.swing(f, boss, h.core.ItemIdentifiers.ABYSSAL_WHIP);
  assert.ok(whip.length, "the whip swung");
  assert.deepEqual(whip.filter((damage) => damage > 0), []);
  assert.ok(h.swing(f, boss, HALLOWED_FLAIL).some((damage) => damage > 0));
});

test("all twelve portals, the four eastern ones included, stay in the duel's area after they spawn", (t) => {
  const f = h.actor(t, { at: [2502, 7838, 3], stage: FINAL, items: [HALLOWED_FLAIL],
    attributes: { [`${Q}final-drakan-supplies`]: true } });
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, stepId: "t7FMNM" });
  const area = f.player.getAttribute(`${Q}drakan-area`);
  assert.ok(area && f.player.getArea() === area, "the duel's private area holds the player");
  const [boss] = owned(f, LOWERNIEL);
  assert.ok(boss, "Lowerniel is spawned for the duel");
  f.npcs.push(boss);
  boss.setHitpoints(2099);
  let portals = [];
  for (let i = 0; i < 4 && portals.length < 12; i++) {
    h.tick(f);
    AreaManager.process(boss);
    portals = owned(f, PORTAL);
  }
  assert.equal(portals.length, 12, "the obliterate brings twelve portals the tick after");
  f.npcs.push(...portals);
  h.tick(f);
  for (const portal of portals) AreaManager.process(portal);
  const east = portals.filter((portal) => portal.getLocation().getX() === 2515);
  assert.equal(east.length, 4);
  for (const portal of portals) {
    const at = portal.getLocation();
    assert.ok(portal.getArea() === area, `the portal at ${at.getX()},${at.getY()} is still in the duel's area`);
  }
});
