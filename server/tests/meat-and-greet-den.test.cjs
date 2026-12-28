// Run after `yarn build`: node --test tests/meat-and-greet-den.test.cjs
// The wolf den of Meat and Greet, tick by tick as recorded: rsprox.com d53c688b24434f6e8f477502f0e8de91 (t1578-1640),
// 8b105f45c5924287a09411ccef9d1f0d (t6809-6911) and rsprox.net 1695 (t8190-8263).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const m = require("./helpers/meat-and-greet.cjs");
const { h, rows, ticks, ALPHA } = m;

const DEN_ARRIVAL = [1486, 9502, 1], OUTSIDE = [1499, 3130, 0];
const CRAWL = 11580, CRAWL_SOUND = 2454, BARK = 652, MINIMAP = 6719;

before(m.setup);
after(h.teardown);

const minimap = (f, value) => rows(f, "sendVarbit", (id, sent) => id === MINIMAP && sent === value);
const fades = (f) => rows(f, "mountSubInterface", (target) => target === ((161 << 16) | 1));
const canMove = (f) => f.player.getMovementQueue().getMobility().canMove();

/** The crawl's own ticks, the same each way: `from` is the tick of its animation. */
function crawled(f, from, to) {
  const since = (list) => ticks(from, list).filter((tick) => tick >= 0);
  assert.deepEqual(rows(f, "sendSound", (id) => id === CRAWL_SOUND).at(-1).args.slice(0, 3), [CRAWL_SOUND, 3, 4], "its sound, three times over");
  assert.deepEqual(since(rows(f, "sendSound", (id) => id === CRAWL_SOUND)), [0]);
  assert.deepEqual(since(minimap(f, 2)), [1], "the minimap goes a tick on");
  assert.deepEqual(since(fades(f)), [0, 4], "out at once and back after four ticks");
  assert.deepEqual(since(minimap(f, 0)), [4]);
  assert.deepEqual(m.where(f), to);
}

test("the crawl in: its sound, the minimap, the move after two ticks and the picture after four", async (t) => {
  const f = await m.enterDen(t);
  m.tick(f); assert.deepEqual(m.where(f), m.DEN.beside);
  m.tick(f); assert.deepEqual(m.where(f), DEN_ARRIVAL);
  m.tick(f); assert.equal(canMove(f), false, "still held behind the fade");
  m.tick(f); assert.equal(canMove(f), true);
  crawled(f, f.start, DEN_ARRIVAL);
});

test("the alpha growls as the picture comes back, heard fifteen tiles around the middle of it", async (t) => {
  const f = await m.enterDen(t);
  m.tick(f, 4);
  assert.deepEqual(ticks(f.start, rows(f, "forceChat", (text, { who }) => who === ALPHA && text === "Grrr!")), [4]);
  const barks = rows(f, "sendAreaSound", (id) => id === BARK);
  assert.deepEqual(barks.map((row) => [row.tick - f.start, ...row.args.slice(0, 7)]), [[4, BARK, 1478, 9502, 1, 1, 0, 15]]);
});

test("the crawl out is the same, with the controls held until the picture is back", async (t) => {
  const f = await m.enterDen(t);
  m.tick(f, 5);
  await m.click(f, m.DEN_EXIT, 2);
  const crawls = () => rows(f, "performAnimation", (id, { who }) => who === "player" && id === CRAWL);
  const from = m.until(f, () => crawls().length === 2, "the crawl out");
  m.tick(f, 2); assert.deepEqual(m.where(f), OUTSIDE);
  assert.equal(canMove(f), false);
  m.tick(f); assert.equal(canMove(f), false);
  m.tick(f); assert.equal(canMove(f), true);
  crawled(f, from, OUTSIDE);
  assert.equal(f.player.getArea(), null);
});

const { PACK_WOLF } = m;
const HOWL = 1736, SHOT = 337, LUNGE = 6559;
const CALL = "<col=e00a19>The dire wolf calls to its pack!";
const swings = (f, id = ALPHA) => ticks(f.arrived, rows(f, "performAnimation", (animation, { who }) => who === id && animation === LUNGE));
const said = (f, id, words) => ticks(f.arrived, rows(f, "forceChat", (text, { who }) => who === id && text === words));

/** In the den, still where the crawl left them: `f.arrived` is the tick of it. */
async function inDen(t) {
  const f = await m.enterDen(t);
  m.tick(f, 2);
  f.arrived = f.tick;
  return f;
}
/** The fight up to `tick` ticks after the arrival, the player kept alive. */
function fight(f, tick) {
  while (f.tick - f.arrived < tick) {
    f.player.setHitpoints(99);
    m.tick(f);
  }
}
const path = (f, npc) => f.moves.filter((move) => move.npc === npc).map((move) => [move.tick - f.arrived, ...move.at]);

test("the alpha calls with its own swing twelve ticks in and again 36 later, at full health too", async (t) => {
  const f = await inDen(t);
  fight(f, 60);
  assert.deepEqual(swings(f).slice(0, 3), [8, 12, 16], "every four ticks");
  assert.deepEqual(said(f, ALPHA, "Aarrooooo!"), [12, 48]);
  assert.deepEqual(ticks(f.arrived, rows(f, "sendMessage", (text) => text === CALL)), [12, 48]);
  assert.deepEqual(ticks(f.arrived, rows(f, "sendSound", (id) => id === HOWL)), [12, 48]);
  assert.equal(m.sceneNpcs(f, PACK_WOLF).length, 2);
});

test("a hit that takes it below two thirds brings no call of its own", async (t) => {
  const f = await inDen(t);
  fight(f, 8); m.hit(f, m.npcOf(f, ALPHA), 60); fight(f, 11);
  assert.deepEqual(said(f, ALPHA, "Aarrooooo!"), []);
});

test("each wolf comes two ticks after the call, runs past the alpha and stays there to shoot every four ticks", async (t) => {
  const f = await inDen(t);
  fight(f, 70);
  const [first, second] = m.sceneNpcs(f, PACK_WOLF).sort((a, b) => path(f, a)[0][0] - path(f, b)[0][0]);
  assert.deepEqual(path(f, first), [[14, 1485, 9502], [16, 1484, 9502], [17, 1483, 9502], [18, 1482, 9502], [19, 1481, 9502], [20, 1480, 9503]]);
  assert.deepEqual(path(f, second), [[50, 1485, 9502], [52, 1484, 9502], [53, 1483, 9502], [54, 1482, 9503], [55, 1481, 9504]]);
  assert.deepEqual(swings(f, PACK_WOLF).slice(0, 4), [22, 26, 30, 34]);
  assert.ok(swings(f, PACK_WOLF).includes(57), "the second wolf's first shot, two ticks after its last step");
});

test("a shot: the bark, the scream and up to 3 damage as it lands, through Protect from Melee", async (t) => {
  const f = await inDen(t), { PrayerHandler } = h.core;
  const { CombatFactory } = h.core, landed = [];
  const queued = CombatFactory.addPendingHit;
  t.mock.method(CombatFactory, "addPendingHit", function (hit) {
    if (hit.getAttacker().getId?.() === PACK_WOLF) landed.push([f.tick - f.arrived, hit.getDelay(), hit.getCombatType?.()]);
    return queued.apply(this, arguments);
  });
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.PRAYER, 99, false);
  PrayerHandler.activatePrayerPrayerId(f.player, PrayerHandler.PROTECT_FROM_MELEE);
  const splats = [];
  for (let tick = 0; tick < 60; tick++) {
    f.player.setHitpoints(99);
    m.tick(f);
    assert.ok(PrayerHandler.isActivated(f.player, PrayerHandler.PROTECT_FROM_MELEE), "still praying");
    if (99 - f.player.getHitpoints() > 0) splats.push(99 - f.player.getHitpoints());
  }
  const bark = rows(f, "sendAreaSound", (id, x, y, z, loops, delay) => id === BARK && delay > 0)[0];
  assert.deepEqual([bark.tick - f.arrived, ...bark.args.slice(0, 7)], [22, BARK, 1480, 9503, 1, 1, 4, 12]);
  const shot = rows(f, "sendProjectile", (from, to, offset, end, id) => id === SHOT)[0];
  const [from, , , end, , startHeight, endHeight, , start, angle, progress] = shot.args;
  assert.deepEqual([from.getX(), from.getY(), start, end, startHeight, endHeight, angle, progress], [1480, 9503, 20, 80, 0, 7.5, 8, 208], "20 cycles and 10 a tile: recorded 40 at two tiles and 70 at five, here six");
  assert.deepEqual(landed[0].slice(0, 2), [22, 2]);
  assert.ok(splats.length > 0 && splats.every((damage) => damage <= 6), `up to 3 from each wolf: ${splats}`);
});

for (const [how, kill] of Object.entries({ "a swing": m.hit, "a recoil": (f, npc, damage) => m.reflect(npc, damage) })) {
  test(`the alpha killed by ${how}: the tick after, the meat is sorted, the exit asks no more and the pack flees`, async (t) => {
    const f = await inDen(t);
    fight(f, 30);
    kill(f, m.npcOf(f, ALPHA), 100);
    const dead = m.until(f, () => m.npcOf(f, ALPHA).getHitpoints() <= 0, "the alpha dead");
    const [wolf] = m.sceneNpcs(f, PACK_WOLF);
    m.tick(f);
    assert.deepEqual(rows(f, "performAnimation", (id, { who }) => who === ALPHA && id === 6558).map((row) => row.tick), [dead + 1]);
    assert.deepEqual(rows(f, "sendVarbit", (id, value) => id === 11184 && value === 3).map((row) => row.tick), [dead + 1]);
    assert.equal(rows(f, "sendObject", (loc) => loc.getId() === m.DEN_EXIT.id).at(-1).tick, dead + 1);
    assert.deepEqual(said(f, PACK_WOLF, "Aarrooooo!"), [dead + 1 - f.arrived]);
    m.tick(f, 2);
    assert.deepEqual(path(f, wolf).slice(-3).map(([tick, x, y]) => [tick + f.arrived - dead, x, y]), [[1, 1482, 9503], [2, 1484, 9502], [3, 1485, 9501]], JSON.stringify(path(f, wolf)));
    m.tick(f);
    assert.equal(m.sceneNpcs(f, PACK_WOLF).length, 0);
    m.tick(f, 2);
    assert.equal(m.npcOf(f, ALPHA), undefined);
    assert.equal(rows(f, "sendVarbit", (id, value) => id === 11184 && value === 3).length, 1);
  });
}
