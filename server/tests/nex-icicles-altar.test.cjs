// node --test tests/nex-icicles-altar.test.cjs
// Nex's icicles rise around her wherever she stands, the altar beside her included: the one way out of her chamber.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const Chamber = require("../plugins/bosses/nex/Chamber.Nex");
const Specials = require("../plugins/bosses/nex/Specials.Nex");
const { objects, specials } = require("../plugins/bosses/data/nex.json");

const ARRIVAL_TICKS = 200;
const EXIT_TICKS = 12;

test("the altar still leads out after her icicles rose beside it", async (t) => {
  t.after(() => Chamber.state.fight?.end(false));
  const s = await scenario(t, { at: [2906, 5203], skills: { hitpoints: 99, defence: 99 } });
  s.player.moveTo(new s.core.Location(2912, 5203, 0));
  const altar = () => s.sdk.client.read.getNearbyLocs({ radius: 32 }).find((loc) => loc.id === objects.altar);
  for (let i = 0; i < ARRIVAL_TICKS && Chamber.state.fight?.stage !== "fighting"; i++) await s.ticks();
  const { fight } = Chamber.state;
  assert.equal(fight?.stage, "fighting");
  s.player.setHitpoints(99);
  s.player.moveTo(new s.core.Location(2930, 5202, 0));
  await s.ticks(2);
  const { x, y } = altar();
  // Her 3x3 body beside it: the ring round her runs over the altar's own tile.
  const beside = new s.core.Location(x - 3, y, 0);
  Specials.run(fight, "containment");
  for (let i = 0; i < specials.containment.placeTicks; i++) {
    fight.nextAttackTick = Infinity;
    fight.boss.getMovementQueue().reset();
    fight.boss.moveTo(beside);
    await s.ticks();
  }
  await s.ticks();
  const icicles = s.sdk.client.read.getNearbyLocs({ radius: 32 }).filter((loc) => loc.id === objects.containment);
  assert.ok(icicles.some((loc) => loc.x === x - 1 && loc.y === y - 1), "the icicles rose round her");
  s.player.setHitpoints(99);
  await s.ticks(specials.containment.clearTicks + 2);
  assert.ok(altar(), "the altar stands when they are gone");

  s.player.setHitpoints(99);
  s.sdk.client.write.interactLoc(x, y, objects.altar, "Teleport");
  for (let i = 0; i < EXIT_TICKS; i++) await s.ticks();
  assert.equal(s.player.getLocation().getX() < 2900, true, "out by the altar");
});
