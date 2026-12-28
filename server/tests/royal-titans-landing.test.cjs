// Run after `yarn build`: node --test tests/royal-titans-landing.test.cjs
// A titan teleporting onto the arena throws whoever stands on its five columns clear, and its lava or ice shuts nobody in.
// Ticks and tiles from rsprox 231/911269 (7073, 7406), 235/03398 (1691) and 235/03402 (971, 1188). Real players who walk by
// clicks, every plugin loaded, a real instance.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");

let core, Area, Shared, Specials, CombatAchievements, startRow;
before(async () => {
  ({ core } = await World.start([[2911, 9567]]));
  Area = require("../plugins/bosses/royaltitans/Area.RoyalTitans");
  Shared = require("../plugins/bosses/royaltitans/Shared.RoyalTitans");
  Specials = require("../plugins/bosses/royaltitans/Specials.RoyalTitans");
  ({ startRow } = Specials);
  CombatAchievements = require("../plugins/bosses/royaltitans/CombatAchievements.RoyalTitans");
});
after(() => World.stop());

const FLYBACK = 12212;
const NORTH = 0, SOUTH = 2;
const at = (session, it) => {
  const { x, y } = Shared.authoredTile(session.area, it.getLocation().getX(), it.getLocation().getY());
  return `${x},${y}`;
};

/** A fight whose titans have both come in. They raise no walls and no elementals of their own: a test lays the wall it wants. */
function fight(t) {
  t.mock.method(Specials, "startRow", () => {});
  t.mock.method(Specials, "startMinions", () => {});
  const it = World.player(t, [2911, 9567, 0]);
  const session = Area._test.createSession(it);
  session.players.push(it);
  Area._test.placeInArena(session, it);
  t.after(() => { if (!session.area.isDestroyed()) session.area.destroy(); Area.sessions.delete(session.area); World.tick(1); });
  assert.ok(World.until(() => session.branda?.isRegistered() && session.eldric?.isRegistered(), 20), "both titans are in");
  return { it, session };
}

/** Clicks the ground and walks there. */
async function walk({ it, session }, x, y, ticks = 8) {
  const to = Shared.instanceTile(session.area, x, y, 0);
  await World.send(it, { type: "move", worldX: to.x, worldY: to.y, modifierFlags: 0, run: true });
  World.tick(ticks, () => { it.setHitpoints(99); });
  return at(session, it);
}

/** Takes both titans to 35% and stops the tick before `who` lands. */
function untilLanding({ it, session }, who) {
  for (const npc of [session.branda, session.eldric]) npc.setHitpoints(Shared.TELEPORT_THRESHOLD);
  const due = () => session[who].getAttribute(Shared.LAND_AT_ATTRIBUTE);
  for (let i = 0; i < 40 && !(due() && core.World.getProcessCycle() + 1 >= due()); i++) { it.setHitpoints(99); World.tick(1); }
  assert.ok(due(), `${who} is about to land`);
}

const landed = (session, who) => session[who].getAttribute(Shared.TELEPORTED_ATTRIBUTE) === true;

/** The landing's tick and the next: what the player was seen to do, and lost. */
function land(t, { it, session }, who) {
  const animations = [];
  const animate = it.performAnimation.bind(it);
  t.mock.method(it, "performAnimation", (animation) => { animations.push(animation.getId()); return animate(animation); });
  const hits = [];
  const hit = Shared.hitPlayer;
  const jumps = t.mock.method(CombatAchievements, "avoidableDamage").mock;
  t.mock.method(Shared, "hitPlayer", (npc, player, damage) => { hits.push([npc === session[who], player === it, damage]); return hit(npc, player, damage); });
  it.setHitpoints(99);
  for (let i = 0; i < 3 && !landed(session, who); i++) World.tick(1);
  assert.ok(landed(session, who), `${who} has landed`);
  const slide = it.getForceMovement();
  const seen = { tile: at(session, it), flyback: animations.includes(FLYBACK), slide: slide && [slide.getSpeed(), slide.getReverseSpeed(), slide.getDirection()], now: hits.length };
  World.tick(1);
  seen.hits = hits;
  seen.jumps = jumps.calls.map((call) => call.arguments.slice(1));
  seen.held = it.getForceMovement() !== null;
  return seen;
}

for (const [who, from, to, facing] of [
  ["branda", [2912, 9571], "2912,9568", NORTH],
  ["branda", [2909, 9573], "2909,9570", NORTH],
  ["branda", [2913, 9572], "2913,9569", NORTH],
  ["eldric", [2909, 9562], "2909,9565", SOUTH],
  ["eldric", [2913, 9561], "2913,9564", SOUTH],
]) {
  test(`${who} lands on a player at ${from}: thrown to ${to}, hit a tick later, and free to walk`, async (t) => {
    const f = fight(t);
    assert.equal(await walk(f, ...from), from.join());
    untilLanding(f, who);
    assert.equal(at(f.session, f.it), from.join(), "still there as it comes");
    const seen = land(t, f, who);
    assert.equal(seen.tile, to);
    assert.deepEqual([seen.flyback, seen.slide], [true, [0, 15, facing]]);
    assert.equal(seen.now, 0, "no hit on the landing's tick");
    assert.equal(seen.hits.length, 1);
    const [byTitan, onPlayer, damage] = seen.hits[0];
    assert.ok(byTitan && onPlayer && damage >= 15 && damage <= 30, String(damage));
    assert.deepEqual(seen.jumps, [[damage, "jump"]], "avoidable, for Perfect Royal Titans");
    assert.equal(seen.held, false);
    assert.equal(await walk(f, 2911, 9567, 5), "2911,9567");
  });
}

test("the row beside the landing is safe", async (t) => {
  const f = fight(t);
  assert.equal(await walk(f, 2909, 9570), "2909,9570");
  untilLanding(f, "branda");
  const seen = land(t, f, "branda");
  assert.deepEqual([seen.tile, seen.flyback, seen.hits.length], ["2909,9570", false, 0]);
});

test("a wall where the throw ends: from Branda's west strip to 2911,9566, as recorded", async (t) => {
  const f = fight(t);
  assert.equal(await walk(f, 2909, 9571), "2909,9571");
  untilLanding(f, "branda");
  for (let x = 2909; x <= 2913; x++) {
    const tile = Shared.instanceTile(f.session.area, x, 9568, 0);
    Specials.addLoc(f.session, Shared.FIRE_ROW_OBJECT, tile.x, tile.y, 10, 0);
  }
  assert.equal(land(t, f, "branda").tile, "2911,9566");
});

/** The tiles of the lava or ice either side of a titan that are open. */
function openSides(session, who) {
  const fromY = (who === "branda" ? Shared.BRANDA_STATIC : Shared.ELDRIC_STATIC)[1];
  const open = [];
  for (const x of [2909, 2913]) for (let y = fromY; y < fromY + 3; y++) {
    const tile = Shared.instanceTile(session.area, x, y, 0);
    if (!core.RegionManager.blocked(new core.Location(tile.x, tile.y, 0), session.area)) open.push(`${x},${y}`);
  }
  return open;
}

for (const [who, rows, beside] of [["branda", [9571, 9572], [2909, 9570]], ["eldric", [9562, 9563], [2913, 9564]]]) {
  for (const [state, ahead] of [["standing", 10], ["still forming", 2]]) {
    test(`walls ${state} where ${who} lands go as the teleport starts, and never open the sides`, async (t) => {
      const f = fight(t);
      const { session, it } = f;
      const pass = (ticks) => World.tick(ticks, () => { it.setHitpoints(99); });
      for (const npc of [session.branda, session.eldric]) npc.setHitpoints(Shared.TELEPORT_THRESHOLD);
      World.tick(1);
      const start = core.World.getProcessCycle() + 15;
      session[who].setAttribute(Shared.TELEPORT_AT_ATTRIBUTE, start);
      pass(15 - ahead - 1);
      let y;
      const roll = Shared.randomBetween;
      const rolls = t.mock.method(Shared, "randomBetween", (min, max) => y ?? roll(min, max));
      for (y of [...rows, 9567]) startRow(session.branda);
      rolls.mock.restore();
      const walls = () => [...new Set([...session.rows].map((hitbox) => Number(at(session, hitbox).split(",")[1])))].sort();
      pass(ahead);
      assert.deepEqual(walls(), state === "standing" ? [...rows.filter((row) => row < 9567), 9567, ...rows.filter((row) => row > 9567)] : [], "before the teleport");
      pass(1);
      assert.ok(session[who].getAttribute(Shared.LAND_AT_ATTRIBUTE), "the teleport has started");
      assert.ok(!landed(session, who));
      assert.deepEqual(walls(), state === "standing" ? [9567] : [], "only the wall elsewhere is left");
      pass(2);
      assert.ok(landed(session, who));
      for (let i = 0; i < 50; i++) { // past the walls' 40 ticks
        assert.deepEqual(openSides(session, who), [], `${i} ticks after the landing`);
        if (i === 5) assert.deepEqual(walls(), [9567], "the wall elsewhere stands");
        pass(1);
      }
      assert.deepEqual(walls(), []);
      assert.equal(await walk(f, ...beside), beside.join());
      const inward = beside[1] + (who === "branda" ? 1 : -1);
      assert.equal(await walk(f, beside[0], inward), beside.join(), "no way in beside the titan");
    });
  }
}

test("the landing's strips are the recorded way round", (t) => {
  const f = fight(t);
  untilLanding(f, "branda");
  assert.ok(World.until(() => landed(f.session, "branda") && landed(f.session, "eldric"), 20));
  const strips = f.session.staticLocs.filter((object) => object.getId() !== Shared.BLOCKING_OBJECT)
    .map((object) => `${object.getId()} ${at(f.session, object)}`).sort();
  assert.deepEqual(strips, ["55993 2909,9571", "55994 2913,9571", "55997 2913,9561", "55998 2909,9561"]);
});

test("the floors of the deaths go with the corpses, 5 ticks after they come", (t) => {
  const f = fight(t);
  untilLanding(f, "branda");
  assert.ok(World.until(() => landed(f.session, "branda") && landed(f.session, "eldric"), 20));
  for (const npc of [f.session.branda, f.session.eldric]) {
    npc.getCombat().addDamage(f.it, npc.getHitpoints());
    npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(npc.getHitpoints(), core.HitMask.RED)]);
  }
  const floors = () => f.session.staticLocs.map((object) => `${object.getId()} ${at(f.session, object)}`).sort();
  assert.ok(World.until(() => floors().includes("55995 2909,9571"), 80), "the corpses' deaths");
  assert.deepEqual(floors(), ["55995 2909,9571", "55996 2913,9571", "55999 2913,9561", "56000 2909,9561"]);
  World.tick(4);
  assert.equal(floors().length, 4);
  World.tick(1);
  assert.deepEqual(floors(), []);
});

test("coming in once Branda has landed: in the middle, not under her", async (t) => {
  const f = fight(t);
  untilLanding(f, "branda");
  assert.ok(World.until(() => landed(f.session, "branda"), 5));
  Area._test.placeInArena(f.session, f.it);
  World.tick(1);
  assert.equal(at(f.session, f.it), "2911,9567");
  assert.equal(await walk(f, 2911, 9565, 4), "2911,9565");
});
