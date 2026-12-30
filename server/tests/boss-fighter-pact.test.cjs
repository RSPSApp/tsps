// Yama's fight as the boss fighter plays it: what it prays, soaks and stays off.
const test = require("node:test");
const assert = require("node:assert/strict");
const Pact = require("../plugins/bots/bot-scripts/boss-fighter/Pact.BotScripts");
const { plan } = require("../plugins/bots/bot-scripts/boss-fighter/SolHeredit.BotScripts");
const { bowtie } = require("../plugins/bosses/yama/Hazards.Yama");
const { bossFights } = require("../plugins/player-sdk/data/server.json");
const data = require("../plugins/bosses/data/yama.json");

const { pact } = bossFights.Yama;
const SHARP = { reactionTicks: [0, 0] };
const { rockfall, spike, meteor, stomp } = data.specials;
const see = (known, tick, { graphics = [], chat = [], glyphs = [], animation = -1, animationTick = 0, floor = [] } = {}) =>
  Pact.watch(pact, known, { tick, body: { graphics, animation, animationTick }, graphics: floor, chat, glyphs }, SHARP, () => 0);

test("a special is known by its light or by what the game says, whichever it gets to see, and lands when it lands", () => {
  const lit = {};
  see(lit, 10, { graphics: [{ id: spike.spot, tick: 10 }] });
  assert.deepEqual(lit.special, { element: "shadow", at: 10 + spike.hitDelay, from: 10 });
  const said = {};
  see(said, 12, { chat: [{ serial: 1, tick: 12, text: stomp.message }] });
  assert.equal(said.special.at, 12 - stomp.warnTicks + stomp.hitTicks, "the stomp is announced after its light");
  see(said, 13, { chat: [{ serial: 1, tick: 12, text: stomp.message }] });
  see(said, 20, { chat: [{ serial: 1, tick: 12, text: stomp.message }] });
  assert.equal(said.special, null, "it is over once it has landed");
  const unsure = {};
  see(unsure, 12, { chat: [{ serial: 1, tick: 12, text: rockfall.message }] });
  assert.equal(unsure.special.at, 12 - meteor.warnTicks + meteor.hitTicks, "of two that say the same, the one that lands sooner");
});

test("a glyph that has soaked it ends the special, and the next one is of the other element", () => {
  const known = {};
  see(known, 10, { graphics: [{ id: rockfall.spot, tick: 10 }] });
  assert.equal(Pact.nextElement(known), "shadow");
  see(known, 12, { graphics: [{ id: rockfall.spot, tick: 10 }], chat: [{ serial: 3, tick: 12, text: pact.glyphs.says.fire }] });
  assert.equal(known.special, null);
  const fresh = {};
  see(fresh, 1, { glyphs: [{ element: "shadow", isMajor: true }] });
  assert.equal(Pact.nextElement(fresh), "shadow", "the first is of the element there is more of");
  assert.equal(Pact.prayerFor(pact, fresh, { tick: 1 }), "magic", "and what comes before it of the other");
});

test("in his last phase each cast is prayed for by turns, seen or not", () => {
  const known = {};
  see(known, 10, { graphics: [{ id: data.attacks.magic.spot, tick: 10 }] });
  assert.equal(Pact.prayerFor(pact, known, { tick: 11, last: true }), "magic");
  assert.equal(Pact.prayerFor(pact, known, { tick: 15, last: true }), "ranged");
  see(known, 17, { graphics: [{ id: data.attacks.magic.spot, tick: 10 }], animation: data.attacks.magic.anim, animationTick: 17 });
  assert.equal(Pact.prayerFor(pact, known, { tick: 18, last: true }), "ranged", "a cast whose light went out");
});

test("a wave costs whoever stands on its tile as the tick begins on which it gets there", () => {
  const graphics = [{ id: pact.waves[0], x: 5, y: 5, tick: 10, delay: 105 }];
  const cost = Pact.costs(pact, {}, { tick: 10, body: null, graphics, glyphs: [], wanted: null });
  assert.deepEqual([0, 1, 2, 3].map((ahead) => cost(ahead, 5, 5) > 0), [false, false, true, false]);
  assert.equal(cost(2, 6, 5), 0);
});

test("the ground three rocks close in on is the ground that is hit", () => {
  for (const [ux, uy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const centre = { x: 1503, y: 10078, delay: 0 };
    const rocks = [centre, { x: 1503 + ux * 2, y: 10078 + uy * 2, delay: 90 }, { x: 1503 - ux * 2, y: 10078 - uy * 2, delay: 90 }];
    const mine = Pact.crashed(pact.crash, rocks);
    const real = new Set(bowtie([ux, uy], data.phase3.crash.reach).map(({ dx, dy }) => `${dx},${dy}`));
    for (let dx = -6; dx <= 6; dx++) for (let dy = -6; dy <= 6; dy++) assert.equal(mine(centre.x + dx, centre.y + dy), real.has(`${dx},${dy}`), `${ux},${uy}: ${dx},${dy}`);
  }
});

test("over the stones it jumps up as far as it can, never to where a fire spell comes", () => {
  const stones = [1, 2, 3].flatMap((dy) => [0, 1].map((dx) => ({ x: 10 + dx, y: 10 + dy })));
  assert.deepEqual(Pact.nextStone(pact.judge, { x: 10, y: 10 }, stones, []), { x: 10, y: 13 });
  assert.deepEqual(Pact.nextStone(pact.judge, { x: 10, y: 10 }, stones, [{ x: 10, y: 14 }]), { x: 11, y: 13 });
});

test("the plan moves on from a tile that is itself taken up (a stepping stone)", () => {
  const step = plan({ arena: { minX: 0, maxX: 4, minY: 0, maxY: 6 } }, { x: 1, y: 4, size: 3 }, { x: 2, y: 0 }, { waits: 0, cost: () => 0, blocked: (x, y) => y === 0 });
  assert.ok(step.y > 0, JSON.stringify(step));
});
