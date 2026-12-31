// Run after `yarn build`: node --test tests/leviathan-falling-rocks.test.cjs
// The rocks of the Leviathan after the quest, ordinary and awakened, against rsprox 100, 550, 555, 1750, 1751 and 1754
// (revision 227), 788 and 3285. Every plugin is loaded and the world ticks: rowed out from the camp, climbed in over the brain holds,
// the Awakener's orb used at its prompt, and the boss left to its own volleys. Supplied, not played: the account, its
// finished quest, where it stands and its hitpoints between ticks.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");

const ORB = 10278, LOOP = 10279, ROAR = 10282, RUBBLE = 47590, RUMBLE = 3308, CRASH = 7035, IMPACT = 7049, QUAKE = 1678, GROWL = 7043, SHOVED = 1114, AWAKENERS_ORB = 28334;
/** A Varrock teleport tablet, and the ticks from breaking it to being gone. */
const TABLET = 8007, TABLET_TICKS = 4;
/** In Varrock, past the 5x5 square the tablet lands in: every tile of the square can walk towards it. */
const OUTSIDE = [3218, 3424];
const SHATTERS = [2475, 2476], STAYS = [2477, 2478, 2479, 2480];
const CROSS = [[0, 0], [0, 1], [1, 0], [0, -1], [-1, 0]];
/** A rock's ticks in the air, by its graphic's delay (12,065 landings). */
const FALL = { 20: 6, 50: 7, 80: 8 };
/** How many shatter in each recorded fall of the awakened boss: rsprox 100, 1751, 788 and 3285. */
const AWAKENED_COUNTS = [
  14, 15, 20, 13, 19, 24, 15, 11,
  18, 26, 26, 17, 21, 21, 16, 18, 14, 15, 32, 19,
  12, 15, 16, 25, 13, 22, 19, 26, 31, 15, 28,
  24, 21, 15, 28, 9, 15, 29,
];
const asRecorded = (shatter, which) => assert.ok(AWAKENED_COUNTS.includes(shatter), `${which}: ${shatter} that shatter`);
/** Away from the pool, so nothing bites, and clear of each other's rocks and of the first roar's two beside the boss. */
const SPOTS = [[2073, 6367], [2073, 6377], [2078, 6380], [2085, 6380], [2090, 6376]];

before(async () => {
  await boot();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
});

/** The boss holds its attacks: an awakened melee orb and a rock landing on the same tick can kill. */
const hold = (v) => { v.session.fight.nextAttack = Infinity; };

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
  const seen = { seqs: [], rocks: [], heard: [], struck: [], played: [], sounds: [] }, sender = player.getPacketSender(), { boss } = session.fight;
  const animate = boss.performAnimation.bind(boss), graphic = sender.sendGraphic.bind(sender), sound = sender.sendAreaSound.bind(sender);
  const own = player.performAnimation.bind(player), effect = sender.sendSoundEffect.bind(sender);
  const source = (x, y) => session.sourceTile(new core.Location(x, y, 0)).slice(0, 2);
  t.mock.method(boss, "performAnimation", (animation) => { seen.seqs.push([now(), animation.getId()]); return animate(animation); });
  t.mock.method(sender, "sendGraphic", (shown, at) => {
    const id = shown.getId(), rock = { at: now(), id, stays: STAYS.includes(id), delay: shown.getDelay(), tile: source(at.getX(), at.getY()).join() };
    if (rock.stays || SHATTERS.includes(id)) seen.rocks.push({ ...rock, onShutIn: rock.tile === visit.at().join() && visit.shutIn() });
    return graphic(shown, at);
  });
  t.mock.method(sender, "sendAreaSound", (id, x, y, z, loops, delay, radius) => {
    if (id === RUMBLE || id === CRASH) seen.heard.push(`${now()} ${id} ${source(x, y)} ${loops} ${delay} ${radius}`);
    return sound(id, x, y, z, loops, delay, radius);
  });
  t.mock.method(player, "performAnimation", (animation) => { seen.played.push([now(), animation.getId(), animation.getDelay()]); return own(animation); });
  t.mock.method(sender, "sendSoundEffect", (id, loops, delay, volume) => {
    if (id === IMPACT) seen.struck.push([now(), loops, delay]);
    seen.sounds.push([now(), id]);
    return effect(id, loops, delay, volume);
  });
  const visit = Object.assign(v, {
    now, session, boss, seen,
    at: () => session.sourceTile(player.getLocation()).slice(0, 2),
    /** The player stands in a rock with no free tile to be shoved to. */
    shutIn() {
      const { hazards } = session.fight, [x, y] = visit.at(), around = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [x + dx, y + dy]));
      return around.every((tile) => !hazards.open(tile));
    },
    walkTo(location) { player.getCombat().reset(); player.getMovementQueue().requestWalk(location); },
    /** Stands on `rock`'s tile to the tick before it lands, the boss held off so that nothing else hurts; `volley` lets it go on. */
    under(rock) {
      hold(visit);
      v.stand(session.tile(rock.tile.split(",").map(Number)));
      while (now() < rock.at + FALL[rock.delay] - 1) v.ticks(1);
      Object.assign(v, { hurt: 0 });
      seen.struck.length = 0; seen.played.length = 0;
    },
    rubble: () => session.area.getObjects().filter((object) => object.getId() === RUBBLE)
      .map((object) => source(object.getLocation().getX(), object.getLocation().getY()).join()).sort(),
    /** Stands on `spot` until the next volley's roar; its orbs, and the rocks it brings down. */
    volley(spot) {
      if (session.fight.nextAttack === Infinity) session.fight.nextAttack = session.fight.tick + 1;
      const from = now(), last = seen.seqs.findLast(([, seq]) => seq === ROAR)?.[0] ?? 0;
      v.stand(session.tile(spot));
      v.until(() => seen.seqs.some(([at, seq]) => at > from && seq === ROAR), 40, "the volley's roar");
      const roar = now(), of = (...ids) => seen.seqs.filter(([at, seq]) => at > last && ids.includes(seq)).length;
      return { roar, orbs: of(ORB, LOOP), looped: of(LOOP) > 0, rocks: seen.rocks.filter(({ at }) => at > from) };
    },
  });
  return visit;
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

test("the awakened boss drops its five rocks after every volley too, among as many that shatter as recorded, but none beside the player where one lies already", async (t) => {
  const v = await fight(t, true);
  let roars = 0;
  for (const spot of SPOTS) {
    const { roar, looped, rocks } = v.volley(spot), stay = rocks.filter(({ stays }) => stays);
    assert.deepEqual([...new Set(rocks.map(({ at }) => at))], [roar - (looped ? 1 : 0)], `volley ${++roars}: thrown together`);
    assert.deepEqual(tiles(rocks).filter((tile) => cross(spot).includes(tile)), cross(spot), `volley ${roars}`);
    assert.equal(stay.length, roars === 1 ? 7 : 5, "with the first volley's two beside the boss");
    asRecorded(rocks.length - stay.length, `volley ${roars}`);
    v.stand(v.session.tile([2088, 6366]));
    hold(v);
    v.ticks(8);
  }
  assert.equal(v.rubble().length, 27, "only the rocks that stay lie there");
  assert.deepEqual([...new Set(v.seen.rocks.filter(({ stays }) => !stays).map(({ delay }) => delay))].sort(), [20, 50, 80]);
  // Back beside the last ones: the side they cover gets nothing (rsprox 100 and 1751).
  const [x, y] = SPOTS.at(-1), covered = [`${x - 1},${y}`, `${x},${y - 1}`];
  assert.deepEqual(tiles(v.volley([x - 1, y - 1]).rocks.filter(({ stays }) => stays)), cross([x - 1, y - 1]).filter((tile) => !covered.includes(tile)));
  hold(v);
  v.ticks(8);
  assert.deepEqual(v.at(), [x - 2, y - 2], "shoved out between them");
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
  assert.ok(thrown.length >= (awakened ? 9 : 11), "the shattering ones find other tiles");
  hold(v);
  v.ticks(40);
  // rsprox 1751 (12819, 12827, 12837) and 3285 (17983, 17991, 18001): the awakened boss's second fall comes ten ticks after its first.
  const falls = v.seen.rocks.filter(({ at, stays }) => at > from && !stays).map(({ at }) => at - thrown[0].at);
  // The first fall eight ticks after the enrage roar, then every ten (rsprox 243: 532, 540, 550, 560…).
  assert.deepEqual([...new Set(falls)], awakened ? [0, 8, 18, 28, 38] : [0, 8, 18, 28, 38]);
  assert.ok(v.seen.rocks.filter(({ at, stays }) => at > from + 4 && stays).length > 2, "standing still is no shelter");
  for (const [n, rock] of v.seen.rocks.entries()) for (const other of v.seen.rocks.slice(0, n)) if (other.tile === rock.tile) {
    assert.ok(other.at + FALL[other.delay] < rock.at, `one was on its way: ${JSON.stringify([other, rock])}`);
    // A player with rocks all round stays in theirs, and that doesn't spare them the next.
    assert.ok(!other.stays || rock.onShutIn, `one lay there: ${JSON.stringify([other, rock])}`);
  }
});

/** The tick before the rocks of the opening volley, or of the third, the first with an orb a tick. */
async function beforeFall(t, looped) {
  const v = await fight(t, true), { seen, session } = v, volleys = looped ? 2 : 0;
  for (const spot of SPOTS.slice(0, volleys)) { v.volley(spot); hold(v); v.ticks(8); }
  if (looped) session.fight.nextAttack = session.fight.tick + 1;
  v.stand(session.tile(SPOTS[volleys]));
  const from = seen.seqs.length, orbs = () => seen.seqs.slice(from).filter(([, seq]) => seq === ORB || seq === LOOP).length;
  v.until(() => orbs() === (looped ? 12 : 8), 40, "the volley's last orb");
  if (!looped) v.ticks(1);
  /** A tick on: the rocks it throws, its rumbles and its roars. */
  const step = () => {
    v.ticks(1);
    const heard = (sound) => seen.sounds.filter(([at, id]) => at === v.now() && id === sound).length, set = seen.rocks.filter(({ at }) => at === v.now());
    return { stay: set.filter(({ stays }) => stays).length, shatter: set.filter(({ stays }) => !stays).length, sounds: [heard(QUAKE), heard(GROWL)] };
  };
  return { v, step, enrage: () => v.boss.setHitpoints(v.boss.getMaxHitpoints() / 5) };
}
const oneSet = ({ shatter }) => asRecorded(shatter, "one set");

test("the awakened boss enraging on the tick a volley ends drops one set of rocks", async (t) => {
  // rsprox 1751, tick 13093: the volley's last orb on 13092, then one rumble, 4 rocks that stay and 32 that shatter.
  for (const looped of [false, true]) {
    const { v, step, enrage } = await beforeFall(t, looped);
    enrage();
    const set = step();
    assert.equal(v.session.fight.enraged, true);
    assert.deepEqual(set.sounds, [1, 1], "one rumble and one roar");
    oneSet(set);
    assert.equal(set.stay, looped ? 5 : 7);
    hold(v);
    assert.deepEqual(step(), { stay: 0, shatter: 0, sounds: [0, 1] }, "the roar itself a tick later, with no second fall (tick 13094)");
    v.session.end();
  }
});

test("the awakened boss enraging a tick after a one-tick volley's rocks drops its own too, and both roars sound", async (t) => {
  // rsprox 788, ticks 23662 and 23663: 15 that shatter, then 28 and the roar's sound twice.
  const { v, step, enrage } = await beforeFall(t, true), volley = step();
  assert.deepEqual([volley.stay, ...volley.sounds], [5, 1, 0]);
  oneSet(volley);
  enrage();
  const own = step();
  assert.equal(v.session.fight.enraged, true);
  assert.deepEqual([own.stay, ...own.sounds], [0, 1, 2], "the player's tile and the four beside it have theirs coming");
  oneSet(own);
});

/** A shattering rock on its way down with nothing near it that bites or stays. */
function shattering(v, rocks) {
  const { hazards } = v.session.fight;
  return rocks.find(({ stays, delay, tile }) => !stays && delay === 80 && !hazards.nearPool(tile.split(",").map(Number)));
}

for (const awakened of [false, true]) test(`a shattering rock hurts who stood under it, in place, and not who steps there as it lands, ${awakened ? "awakened" : "ordinary"}`, async (t) => {
  const v = await fight(t, awakened), hits = [], stepped = [];
  for (let volley = 0; volley < 30 && (hits.length < 4 || stepped.length < 2); volley++) {
    // Between volleys the rocks are cleared, so the arena never fills up; every third one the player steps on late.
    v.session.fight.hazards.clearRubble();
    const rock = shattering(v, v.volley([2088, 6380]).rocks);
    if (!rock) continue; // 9 to 32 rocks at one of three delays: some roars have no late one away from the bites
    const tile = rock.tile.split(",").map(Number);
    v.under(rock);
    if (!hits.length) v.session.fight.perfect = true; // the volleys' orbs hit too
    if (volley % 3 === 2) v.stand(v.session.tile([tile[0] + (tile[0] > 2081 ? -1 : 1), tile[1]]));
    const late = volley % 3 === 2 && !v.session.fight.hazards.taken(v.at());
    if (late) v.input(() => v.walkTo(v.session.tile(tile))); else if (volley % 3 === 2) continue; else v.ticks(1);
    assert.ok(v.seen.heard.includes(`${v.now()} ${CRASH} ${rock.tile} 1 0 5`), "it lands");
    assert.deepEqual(v.at(), tile, "on the player's tile, and nobody is moved");
    (late ? stepped : hits).push(v.hurt);
    assert.deepEqual(v.seen.struck, late ? [] : [[v.now(), 1, 30]]);
    assert.ok(!v.seen.played.some(([, seq]) => seq === SHOVED));
  }
  assert.ok(hits.length >= 4 && hits.every((hurt) => hurt >= 17 && hurt <= 22), `17 to 22: ${hits}`);
  assert.deepEqual([...new Set(stepped)], [0], `stepping on: ${stepped}`);
  assert.equal(v.failed.filter((task) => task === "Perfect Leviathan").length, awakened ? 0 : 1, "once, by the first; an awakened kill isn't the task's");
});

for (const awakened of [false, true]) test(`a rock that stays shoves the player off its tile, ${awakened ? "awakened" : "ordinary"}`, async (t) => {
  const v = await fight(t, awakened), { player, session } = v, landed = [], faced = [];
  for (const [n, spot] of SPOTS.entries()) {
    const [x, y] = spot, { hazards } = session.fight;
    // The second time a rock lies south-west already, the third time west as well; then south-west is free but closed
    // off; the last time there are rocks all round.
    const rocks = [[], [[-1, -1]], [[-1, -1], [-1, 0]], [[-1, 0], [0, -1], [-2, -1], [-1, -2]], CROSS.slice(1).concat([[1, 1], [1, -1], [-1, 1], [-1, -1]])][n];
    const rock = v.volley(spot).rocks.find(({ tile }) => tile === spot.join());
    for (const [dx, dy] of rocks) hazards.place([x + dx, y + dy]);
    v.under(rock);
    player.getCombat().attack(v.boss);
    assert.equal(player.getCombat().getTarget(), v.boss);
    v.ticks(1);
    landed.push(v.at().map((at, axis) => at - spot[axis]).join());
    assert.ok(v.rubble().includes(spot.join()));
    assert.ok(v.hurt >= 17 && v.hurt <= 22, `volley ${n + 1}: ${v.hurt}`);
    assert.deepEqual(v.seen.struck, [[v.now(), 1, 30]]);
    const slide = player.getForceMovement();
    if (n === 4) { assert.equal(slide ?? null, null, "nowhere to go"); continue; }
    assert.equal(player.getCombat().getTarget() ?? null, null, "the target is dropped");
    assert.deepEqual(v.seen.played.at(-1), [v.now(), SHOVED, 0]);
    assert.deepEqual([slide.getSpeed(), slide.getReverseSpeed()], [0, 30]);
    faced.push(slide.getDirection());
    assert.deepEqual(session.sourceTile(slide.getStart()).slice(0, 2), spot);
    // The next tick they are their own again.
    const [px, py] = v.at(), free = [[-1, 0], [0, -1], [1, 0], [0, 1]].map(([dx, dy]) => [px + dx, py + dy]).find((tile) => hazards.open(tile));
    v.input(() => v.walkTo(session.tile(free)));
    assert.equal(player.getForceMovement() ?? null, null);
    assert.deepEqual(v.at(), free, `volley ${n + 1}: walks on`);
    v.ticks(2);
  }
  // The awakened boss's own rocks take the four sides as well.
  assert.deepEqual(landed, ["-1,-1", awakened ? "-1,1" : "-1,0", "-1,1", "-1,1", "0,0"]);
  // exactmove's 2048-unit angle along the slide: Direction.angleFromDeltas gives south-west 256 (live 1285/1288 sends 255, one unit off), west 512, north-west 768; north 1024 (live 1291/1294 sends 1023/1024).
  assert.deepEqual(faced, awakened ? [256, 768, 768, 768] : [256, 512, 768, 768], "along the slide");
});

for (const awakened of [false, true]) test(`a shoved player is let go when the boss dies on that tick, and none is heard or hits once it is dead, ${awakened ? "awakened" : "ordinary"}`, async (t) => {
  const v = await fight(t, awakened), { player } = v, spot = SPOTS[2];
  v.under(v.volley(spot).rocks.find(({ tile }) => tile === spot.join()));
  v.ticks(1);
  assert.notEqual(player.getForceMovement() ?? null, null);
  v.session.fight.stop();
  v.ticks(1);
  assert.equal(player.getForceMovement() ?? null, null);

  const w = await fight(t, awakened), { rocks } = w.volley(spot), heard = w.seen.heard.length;
  assert.ok(rocks.length > 11);
  w.lethalHit(w.boss);
  w.until(() => w.boss.getHitpoints() <= 0, 3, "the boss dies while they fall");
  assert.ok(w.now() < rocks[0].at + 6, "before any lands");
  w.hurt = 0;
  w.ticks(10);
  assert.equal(w.seen.heard.length, heard, "silent (rsprox: 4,745 landings after a death)");
  assert.equal(w.hurt, 0);
  assert.ok(!w.rubble().includes(spot.join()));
});

test("a player who teleports out on the tick of a shove, or the next, is where their client shows them", async (t) => {
  const ClientView = require("../plugins/player-sdk/client/mirror/ClientView.PlayerSdk");
  for (const late of [0, 1]) {
    const v = await fight(t, false), { core, player, session } = v, spot = SPOTS[2];
    player.getInventory().adds(TABLET, 1);
    const view = ClientView.track(player, core.World), shown = () => { const { x, y } = view.scene.players.get(player.getIndex()); return [x, y]; };
    const server = () => [player.getLocation().getX(), player.getLocation().getY()];
    const rock = v.volley(spot).rocks.find(({ tile }) => tile === spot.join()), lands = rock.at + FALL[rock.delay];
    session.fight.nextAttack = Infinity;
    while (v.now() < lands + late - TABLET_TICKS - 1) v.ticks(1);
    v.input(() => v.clickItem(TABLET, "Break"));
    while (v.now() < lands + late) { assert.ok(!session.ended); v.ticks(1); }
    assert.ok(session.ended, "gone on this tick");
    assert.deepEqual(v.seen.played.filter(([, seq]) => seq === SHOVED).map(([at]) => at), [lands]);
    assert.deepEqual(shown(), server(), `${late} ticks after the shove`);
    v.ticks(2);
    assert.deepEqual(shown(), server(), "two ticks on");
    const from = server();
    v.input(() => v.walkTo(new core.Location(...OUTSIDE, 0)));
    v.ticks(2);
    assert.notDeepEqual(server(), from);
    assert.deepEqual(shown(), server(), "after a walk");
  }
});
