// The Nightmare's fight as the boss fighter plays it: what it prays, hits and stays off.
const test = require("node:test");
const assert = require("node:assert/strict");
const Dream = require("../plugins/bots/bot-scripts/boss-fighter/Dream.BotScripts");
const { bossFight } = require("../plugins/bosses/nightmare/Facts.Nightmare");
const data = require("../plugins/bosses/data/nightmare.json");

const { dream, centre } = bossFight();
const BY = { x: 0, y: 0 };
const BODY = { index: 1, id: dream.forms[0], x: centre[0], y: centre[1], size: 5, hitpoints: 2400 };
const ME = { index: 7, x: 3873, y: 9948 };
const SHARP = { reactionTicks: [0, 0], mistakePercent: 0 };
const nobody = { husks: [], parasites: [], walkers: [], totems: [], unseen: [], own: "melee", me: ME, mine: null };
const says = (serial, text) => ({ serial, text });

test("her blow is prayed against as she winds it up, and with shuffled prayers by the one that then stops it", () => {
  const known = {};
  Dream.watch(dream, known, { tick: 10, by: BY, body: { ...BODY, animation: data.attacks.ranged.anim, animationTick: 10 }, graphics: [] }, SHARP, () => 0.5);
  const quiet = { tick: 11, husks: [], parasites: [] };
  assert.equal(Dream.prayerFor(dream, known, quiet), "ranged");
  Dream.listen(dream, known, [says(1, data.curse.message)]);
  assert.equal(data.curse.normal[Dream.prayerFor(dream, known, quiet)], "ranged", "the prayer clicked is the one that stops ranged now");
  Dream.listen(dream, known, [says(1, data.curse.message), says(2, data.curse.end)]);
  assert.equal(Dream.prayerFor(dream, known, quiet), "ranged", "an old line is not heard again");
});

test("a husk comes before all else, a sleepwalker is each player's own, and a weak form is no target", () => {
  const husks = [{ id: data.npcs.husks.ranged }, { id: data.npcs.husks.magic }];
  assert.equal(Dream.targetOf(dream, { ...nobody, body: BODY, husks }).npc, husks[1]);
  assert.equal(Dream.targetOf(dream, { ...nobody, body: BODY }).npc, BODY);
  const walkers = [{ index: 30, distance: 9 }, { index: 20, distance: 2 }];
  const known = {};
  const mine = Dream.ownWalker(known, walkers, ME, [{ index: 3 }]);
  assert.equal(mine, 30, "the second in line takes the second one");
  assert.equal(Dream.targetOf(dream, { ...nobody, body: { ...BODY, id: dream.blast }, walkers, mine }).npc, walkers[0]);
  assert.equal(Dream.targetOf(dream, { ...nobody, body: { ...BODY, id: dream.blast }, walkers: [walkers[1]], mine }).npc, walkers[1], "with its own stopped it helps");
  assert.equal(Dream.targetOf(dream, { ...nobody, body: { ...BODY, id: dream.weak[0] } }), null);
});

test("with every totem in sight charged, it goes to where the others stand", () => {
  const known = {};
  const weak = { ...BODY, id: dream.weak[0] };
  const [sw, se, nw, ne] = dream.totems.tiles;
  const charged = [sw, se, nw].map((tile, i) => ({ ...tile, id: dream.totems.charged[i] }));
  assert.equal(Dream.uncharged(dream, known, { by: BY, body: weak, npcs: charged.slice(0, 2) }).length, 2);
  const unseen = Dream.uncharged(dream, known, { by: BY, body: weak, npcs: charged.slice(2) });
  assert.deepEqual(unseen.map(({ x, y }) => ({ x, y })), [ne], "those charged are remembered out of sight");
  assert.deepEqual(Dream.targetOf(dream, { ...nobody, body: weak, unseen }).place, unseen[0]);
  Dream.uncharged(dream, known, { by: BY, body: BODY, npcs: [] });
  assert.equal(Dream.uncharged(dream, known, { by: BY, body: { ...BODY, id: dream.weak[1] }, npcs: [] }).length, 4, "the next phase starts them anew");
});

test("only the quarter between two lines of white flowers is safe", () => {
  const { x, y } = dream.flowers.cross;
  const [safe] = dream.flowers.safe;
  const [bad] = dream.flowers.bad;
  assert.equal(Dream.flowerbed(dream.flowers, BY, [{ id: safe, x, y: y + 3 }]), null, "not before all four lines are up");
  const good = Dream.flowerbed(dream.flowers, BY, [{ id: safe, x, y: y + 3 }, { id: safe, x: x + 3, y }, { id: bad, x, y: y - 3 }, { id: bad, x: x - 3, y }]);
  assert.ok(good(x + 2, y + 2));
  for (const [dx, dy] of [[-2, 2], [2, -2], [-2, -2], [0, 2]]) assert.ok(!good(x + dx, y + dy), `${dx},${dy}`);
});

test("it stays out of the strip she is about to cross and off the rifts until they have closed", () => {
  const known = {};
  const [[from]] = dream.surge.lanes;
  const start = { ...BODY, x: from[0], y: from[1], animation: dream.surge.appears, animationTick: 50 };
  Dream.watch(dream, known, { tick: 50, by: BY, body: start, graphics: [{ id: dream.rifts.graphic, x: 3880, y: 9950, tick: 50 }] }, SHARP, () => 0.5);
  const cost = Dream.costs(known, { tick: 50, body: null, bed: null, spores: [] });
  assert.ok(cost(dream.surge.lands, from[0], from[1] + 8) > 0);
  assert.equal(cost(dream.surge.lands, from[0] - 1, from[1] + 8), 0);
  assert.equal(cost(dream.surge.lands + 1, from[0], from[1] + 8), 0);
  assert.ok(cost(dream.rifts.lands, 3880, 9950) > 0);
  assert.equal(cost(1, 3880, 9950), 0);
});
