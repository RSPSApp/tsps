// Run after `yarn build`: node --test tests/leviathan-falling-rocks.test.cjs
// The rocks of the Leviathan after the quest, ordinary and awakened, against rsprox 100, 550, 555, 1750, 1751 and 1754
// (revision 227), 788 and 3285. Every plugin is loaded and the world ticks: rowed out from the camp, climbed in over the brain holds,
// the Awakener's orb used at its prompt, and the boss left to its own volleys. Supplied, not played: the account, its
// finished quest, where it stands and its hitpoints between ticks.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");

const ORB = 10278, LOOP = 10279, ROAR = 10282, RUBBLE = 47590, RUMBLE = 3308, CRASH = 7035, AWAKENERS_ORB = 28334;
const SHATTERS = [2475, 2476], STAYS = [2477, 2478, 2479, 2480];
const CROSS = [[0, 0], [0, 1], [1, 0], [0, -1], [-1, 0]];
/** A rock's ticks in the air, by its graphic's delay (12,065 landings). */
const FALL = { 20: 6, 50: 7, 80: 8 };
/** Away from the pool, so nothing bites, and clear of each other's rocks and of the first roar's two beside the boss. */
const SPOTS = [[2073, 6367], [2073, 6377], [2078, 6380], [2085, 6380], [2090, 6376]];

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});

/** In the arena with the boss risen, watching what the player's client is sent. */
async function fight(t, awakened) {
  const v = await bossVisit(t, { at: [2063, 6435], quests: { all: "complete" }, inventory: awakened ? [{ item: AWAKENERS_ORB, amount: 1 }] : [] });
  const { core, player } = v, now = () => core.World.getProcessCycle();
  v.input(() => v.clickObject(49212, [2065, 6435], "Travel"));
  v.ticks(8);
  const { sessionOf } = require("../plugins/bosses/leviathan/Site.Leviathan"), session = sessionOf(player);
  const holds = session.tile([2070, 6368]);
  v.stand(session.tile([2069, 6368]));
  v.ticks(1);
  v.input(() => v.clickObject(47593, holds, "Climb"));
  if (awakened) {
    const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
    v.until(() => MultiChatboxPrompt.getPending(player), 6, "the orb's prompt");
    assert.equal(MultiChatboxPrompt.getPending(player).options[0], "Yes.");
    v.input(() => MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: MultiChatboxPrompt.INTERFACE_ID, childId: 1, slot: 1 }));
  }
  v.until(() => session.fight?.boss?.isRegistered(), 14, "the Leviathan rises");
  assert.equal(session.fight.awakened, awakened);
  const seen = { seqs: [], rocks: [], heard: [] }, sender = player.getPacketSender(), { boss } = session.fight;
  const animate = boss.performAnimation.bind(boss), graphic = sender.sendGraphic.bind(sender), sound = sender.sendAreaSound.bind(sender);
  const source = (x, y) => session.sourceTile(new core.Location(x, y, 0)).slice(0, 2);
  t.mock.method(boss, "performAnimation", (animation) => { seen.seqs.push([now(), animation.getId()]); return animate(animation); });
  t.mock.method(sender, "sendGraphic", (shown, at) => {
    const id = shown.getId(), rock = { at: now(), id, stays: STAYS.includes(id), delay: shown.getDelay(), tile: source(at.getX(), at.getY()).join() };
    if (rock.stays || SHATTERS.includes(id)) seen.rocks.push(rock);
    return graphic(shown, at);
  });
  t.mock.method(sender, "sendAreaSound", (id, x, y, z, loops, delay, radius) => {
    if (id === RUMBLE || id === CRASH) seen.heard.push(`${now()} ${id} ${source(x, y)} ${loops} ${delay} ${radius}`);
    return sound(id, x, y, z, loops, delay, radius);
  });
  return Object.assign(v, {
    now, session, boss, seen,
    rubble: () => session.area.getObjects().filter((object) => object.getId() === RUBBLE)
      .map((object) => source(object.getLocation().getX(), object.getLocation().getY()).join()).sort(),
    /** Stands on `spot` until the next volley's roar; its orbs, and the rocks it brings down. */
    volley(spot) {
      const from = now(), last = seen.seqs.findLast(([, seq]) => seq === ROAR)?.[0] ?? 0;
      v.stand(session.tile(spot));
      v.until(() => seen.seqs.some(([at, seq]) => at > from && seq === ROAR), 40, "the volley's roar");
      const roar = now(), of = (...ids) => seen.seqs.filter(([at, seq]) => at > last && ids.includes(seq)).length;
      return { roar, orbs: of(ORB, LOOP), looped: of(LOOP) > 0, rocks: seen.rocks.filter(({ at }) => at > from) };
    },
  });
}
const tiles = (rocks) => rocks.map(({ tile }) => tile).sort();
const cross = ([x, y]) => CROSS.map(([dx, dy]) => `${x + dx},${y + dy}`).sort();
/** Both sounds of each rock, once, on its tile and the tick it lands. */
const landings = (rocks) => rocks.flatMap(({ at, delay, tile }) => [RUMBLE, CRASH].map((id) => `${at + FALL[delay]} ${id} ${tile} 1 0 5`)).sort();

test("the ordinary boss drops rocks after every volley, and each is heard as it lands", async (t) => {
  const v = await fight(t, false);
  const loops = [];
  for (const [n, spot] of SPOTS.entries()) {
    const { roar, orbs, looped, rocks } = v.volley(spot), stay = rocks.filter(({ stays }) => stays);
    loops.push([orbs, looped]);
    // A looped volley's rocks start with the loop's end, a tick before the roar.
    assert.deepEqual([...new Set(rocks.map(({ at }) => at))], [roar - (looped ? 1 : 0)], `volley ${n + 1}: thrown together`);
    assert.equal(stay.length, n ? 1 : 3, `volley ${n + 1}: the rocks that stay`);
    assert.ok(tiles(stay).includes(spot.join()), "one of them on the player");
    const shatter = rocks.length - stay.length;
    assert.ok(shatter >= 11 && shatter <= 30, `volley ${n + 1}: ${shatter} that shatter`);
    v.stand(v.session.tile([2088, 6366]));
    while (v.now() < rocks[0].at + 6) v.ticks(1);
    assert.ok(!v.rubble().includes(spot.join()), `volley ${n + 1}: still falling`);
    v.ticks(1);
    assert.ok(v.rubble().includes(spot.join()), `volley ${n + 1}: seven ticks later`);
    v.ticks(1);
  }
  assert.deepEqual(loops, [[6, false], [8, false], [8, false], [12, true], [10, true]]);
  assert.deepEqual(v.seen.heard.sort(), landings(v.seen.rocks));
});

test("the awakened boss drops its five rocks after every volley too, but none beside the player where one lies already", async (t) => {
  const v = await fight(t, true);
  let roars = 0;
  for (const spot of SPOTS) {
    const { roar, looped, rocks } = v.volley(spot);
    assert.equal(rocks[0]?.at, roar - (looped ? 1 : 0), `volley ${++roars}`);
    const own = tiles(rocks).filter((tile) => cross(spot).includes(tile));
    assert.deepEqual(own, cross(spot), `volley ${roars}`);
    assert.equal(rocks.length, roars === 1 ? 7 : 5, "with the first volley's two beside the boss");
    v.stand(v.session.tile([2088, 6366]));
    v.ticks(8);
  }
  assert.equal(v.rubble().length, 27);
  // Back beside the last ones: the side they cover gets nothing (rsprox 100 and 1751), the player's own tile always does.
  const [x, y] = SPOTS.at(-1), covered = [`${x - 1},${y - 1}`, `${x - 1},${y}`, `${x},${y - 1}`];
  assert.deepEqual(tiles(v.volley([x - 1, y - 1]).rocks), cross([x - 1, y - 1]).filter((tile) => !covered.slice(1).includes(tile)));
  v.ticks(8);
  assert.deepEqual(tiles(v.volley([x - 1, y - 1]).rocks), [covered[0]], "standing among them, only the one aimed at the player");
  v.ticks(8);
  assert.deepEqual(v.seen.heard.sort(), landings(v.seen.rocks));
});

for (const awakened of [false, true]) test(`no rock falls where one lies or is on its way, ${awakened ? "awakened" : "ordinary"}`, async (t) => {
  const v = await fight(t, awakened), own = SPOTS[1].join();
  v.volley(SPOTS[0]);
  assert.ok(tiles(v.volley(SPOTS[1]).rocks).includes(own));
  // It enrages, and roars again, while the last roar's rocks are in the air; from then on more fall every few ticks.
  v.ticks(2);
  v.boss.setHitpoints(Math.floor(v.boss.getMaxHitpoints() / 5));
  const roars = () => v.seen.seqs.filter(([, seq]) => seq === ROAR).length, before = roars(), from = v.now();
  v.ticks(4);
  assert.equal(roars(), before + 1, "it roars as it enrages");
  const thrown = v.seen.rocks.filter(({ at }) => at > from);
  assert.equal(thrown.filter(({ stays }) => stays).length, 0, "the player's tile, and the awakened boss's four beside it, have theirs coming");
  assert.equal(thrown.length > 10, !awakened, "the ordinary boss's shattering ones find other tiles");
  v.ticks(40);
  assert.ok(v.seen.rocks.filter(({ at, tile }) => at > from + 4 && tile === own).length > 2, "standing still is no shelter");
  for (const [n, rock] of v.seen.rocks.entries()) for (const other of v.seen.rocks.slice(0, n)) if (other.tile === rock.tile) {
    assert.ok(other.at + FALL[other.delay] < rock.at, `one was on its way: ${JSON.stringify([other, rock])}`);
    assert.ok(!other.stays || rock.tile === own, `one lay there: ${JSON.stringify([other, rock])}`);
  }
});

test("the rocks that shatter do no damage here after the quest yet, and none is heard once the boss is dead", async (t) => {
  const v = await fight(t, false);
  for (const spot of SPOTS.slice(0, 2)) {
    const { rocks } = v.volley(spot), of = (rock) => rock.tile.split(",").map(Number);
    const shatter = rocks.find((rock) => !rock.stays && rock.delay === 80 && !v.session.fight.hazards.nearPool(of(rock)));
    if (!shatter) continue; // 11 to 30 rocks at one of three delays: some roars have no late one away from the bites
    v.stand(v.session.tile(of(shatter)));
    while (v.now() < shatter.at + FALL[80] - 1) v.ticks(1);
    v.hurt = 0;
    v.ticks(1);
    assert.ok(v.seen.heard.includes(`${v.now()} ${CRASH} ${shatter.tile} 1 0 5`), "it lands on the player");
    assert.equal(v.hurt, 0);
  }
  const { rocks } = v.volley(SPOTS[2]);
  assert.ok(rocks.length > 11);
  const heard = v.seen.heard.length;
  v.lethalHit(v.boss);
  v.until(() => v.boss.getHitpoints() <= 0, 3, "the boss dies while they fall");
  assert.ok(v.now() < rocks[0].at + 6, "before any lands");
  v.ticks(10);
  assert.equal(v.seen.heard.length, heard, "silent (rsprox: 4,745 landings after a death)");
  assert.ok(!v.rubble().includes(SPOTS[2].join()));
});
