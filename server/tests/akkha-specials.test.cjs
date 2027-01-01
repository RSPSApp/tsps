// Run after `yarn build`: node --test tests/akkha-specials.test.cjs
// Which special Akkha goes for: any but the last one, two at once with Double Trouble. The raiders read each off their messages.
const h = require("./helpers/tombs-raid.cjs")("akkha-specials");
require("./helpers/clean-hook-log.cjs");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Shared, fight, heal, stand, ticks } = h;
// Assertions compare names and numbers: printing a player or a raid that differs takes gigabytes.

const LINES = [
  [/^Sections of the room start to glow/, "memory"],
  [/^Magical orbs begin to materialise/, "orbs"],
  [/^You have been marked for detonation/, "detonation"],
];
/** With Double Trouble, each in the order its lines come in, which is that of the pair: the one with the animation first. */
const PAIRS = ["memory+orbs", "orbs+detonation", "detonation+memory"];
/** His animations, by the special they start (npc_akkha_*). */
const MEMORY = 9777, ORBS = 9778, DETONATION = 9776, VANISH = 9784, APPEAR = 9785;
const SPECIAL = [MEMORY, ORBS, DETONATION, VANISH, APPEAR];

/** The specials `client` is told of from now on, those of one tick together. */
function watch(t, { player }) {
  const specials = [];
  const send = player.sendMessage.bind(player);
  t.mock.method(player, "sendMessage", (line) => {
    const text = String(line).replace(/@[^@]*@|<[^>]*>/g, "");
    const kind = LINES.find(([pattern]) => pattern.test(text))?.[1];
    const tick = Shared.cycle();
    if (kind && specials.at(-1)?.tick === tick) specials.at(-1).kinds.push(kind);
    else if (kind) specials.push({ tick, kinds: [kind] });
    return send(line);
  });
  return specials;
}

const names = (specials) => specials.map(({ kinds }) => kinds.join("+"));

/** `count` of his specials in a fight nobody dies or attacks in. */
async function specialsOf(t, size, on, count) {
  const { room, party } = await fight(t, size, "HET_BOSS", { on });
  const specials = watch(t, party[0]);
  party.forEach((client, index) => stand(client, { x: 3678 + 3 * index, y: 5406, z: 1 }));
  for (let tick = 0; tick < 90 * count && specials.length < count; tick++) { heal(party); ticks(1); }
  assert.equal(specials.length >= count, true, `${specials.length} specials`);
  return { room, specials: names(specials).slice(0, count) };
}

const repeated = (specials) => specials.filter((special, index) => special === specials[index - 1]);

/** Which special follows which, over 400 of `room`'s, chosen on the spot. */
function changes(room) {
  const seen = new Set();
  let last = null;
  room.memory = [];
  room.trailTicks = room.detonationTicks = 0;
  for (let i = 0; i < 400; i++) {
    room.runSpecial();
    const on = [room.memory.length > 0 && "memory", room.trailTicks > 0 && "orbs", room.detonationTicks > 0 && "detonation"].filter(Boolean).join("+");
    const special = PAIRS.find((pair) => pair.split("+").reverse().join("+") === on) ?? on;
    room.memory = [];
    room.trailTicks = room.detonationTicks = 0;
    if (last) seen.add(`${last} > ${special}`);
    last = special;
  }
  return [...seen].sort();
}

const everyChange = (specials) => specials.flatMap((one) => specials.filter((other) => other !== one).map((other) => `${one} > ${other}`)).sort();

test("in a group any of the three but the last", async (t) => {
  // 88 in 20 recorded fights: each of the six changes 12 to 18 times, never the same twice.
  const { room, specials } = await specialsOf(t, 2, [], 6);
  assert.deepEqual([specials.filter((special) => special.includes("+")), repeated(specials)], [[], []]);
  assert.deepEqual(changes(room), everyChange(["memory", "orbs", "detonation"]));
});

test("in a group with Double Trouble any of the three pairs but the last", async (t) => {
  // rsprox.net 1753 ticks 4891, 4938, 4998 and 5058 (revision 227, Leagues V).
  const { room, specials } = await specialsOf(t, 2, ["DOUBLE_TROUBLE"], 6);
  assert.deepEqual([specials.filter((special) => !PAIRS.includes(special)), repeated(specials)], [[], []]);
  assert.deepEqual(changes(room), everyChange(PAIRS));
});

test("alone the memory and the orbs in turn, and with Double Trouble both every time", async (t) => {
  // Wiki, Akkha: "unless solo, in which case he will repeatedly select the Memory Blast and Trailing Orbs combination".
  const single = await specialsOf(t, 1, [], 4);
  assert.deepEqual([new Set(single.specials), repeated(single.specials)], [new Set(["memory", "orbs"]), []]);
  const both = await specialsOf(t, 1, ["DOUBLE_TROUBLE"], 3);
  assert.deepEqual(both.specials, ["memory+orbs", "memory+orbs", "memory+orbs"]);
});

test("one left of the group isn't marked for detonation any more, whatever came last", async (t) => {
  const { raid, room, party } = await fight(t, 2, "HET_BOSS", { on: ["DOUBLE_TROUBLE"] });
  party.forEach((client, index) => stand(client, { x: 3676 + 6 * index, y: 5406, z: 1 }));
  raid.leave(party[1].player);
  ticks(6); // they stand in the room while their screen fades out
  assert.equal(room.challengePlayers().length, 1);
  assert.deepEqual(changes(room), ["memory+orbs > memory+orbs"]);
});

/** The raiders' colour as they are told (rsprox.net 1753 ticks 4938, 4891 and 4998): cycles, hue, saturation and lightness. */
const COLOURS = { "memory+orbs": [605, 0, 0, 0], "orbs+detonation": [605, 10, 1, 60], "detonation+memory": [245, 6, 4, 86] };

/** The room has its turn with the first of the raid's NPCs: from now on before his attack, as with a shadow in a slot below his. */
function roomFirst(t, raid, { akkha }) {
  const process = akkha.process.bind(akkha);
  t.mock.method(akkha, "process", () => { raid.processOnce(); return process(); });
}

for (const [want, first, at] of [["MEMORY,TRAIL", MEMORY, 4936], ["TRAIL,DETONATION", ORBS, 4889], ["DETONATION,MEMORY", DETONATION, 4996]]) {
  for (const before of [false, true]) test(`two at once, under the animation of the ${want.split(",")[0].toLowerCase()} (rsprox.net 1753 tick ${at})${before ? ", the room's turn before his attack" : ""}`, async (t) => {
    const { raid, room, party } = await fight(t, 2, "HET_BOSS", { on: ["DOUBLE_TROUBLE", "FEELING_SPECIAL"] });
    party.forEach((client, index) => stand(client, { x: 3676 + 6 * index, y: 5406, z: 1 }));
    if (before) roomFirst(t, raid, room);
    const specials = watch(t, party[0]);
    const { randomOf } = Shared;
    t.mock.method(Shared, "randomOf", (list) => list.find((special) => String(special) === want) ?? randomOf(list));
    let start = null;
    const runSpecial = room.runSpecial.bind(room);
    t.mock.method(room, "runSpecial", () => { start ??= Shared.cycle(); return runSpecial(); });
    const seen = [];
    const animate = room.akkha.performAnimation.bind(room.akkha);
    t.mock.method(room.akkha, "performAnimation", (animation) => {
      if (start !== null && SPECIAL.includes(animation.getId())) seen.push([Shared.cycle() - start, animation.getId()]);
      return animate(animation);
    });
    for (const kind of ["detonate", "quadrantBlast"]) {
      const real = room[kind].bind(room);
      t.mock.method(room, kind, (...args) => { seen.push([Shared.cycle() - start, kind]); return real(...args); });
    }
    const colours = [[], []];
    party.forEach(({ player }, index) => {
      const tint = player.tint.bind(player);
      t.mock.method(player, "tint", (as) => { colours[index].push([Shared.cycle() - start, [as.endCycle, as.hue, as.saturation, as.lightness]]); return tint(as); });
    });
    for (let tick = 0; tick < 90 && (start === null || Shared.cycle() < start + 24); tick++) { heal(party); ticks(1); }
    const pair = want.replace("TRAIL", "orbs").toLowerCase().split(",").join("+");
    assert.deepEqual(specials.slice(0, 1).map(({ tick, kinds }) => [tick - start, kinds.join("+")]), [[2, pair]],
      "both told of on one tick, two after the animation, that one first");
    // An actor shows the last tint of a tick.
    for (const seenBy of colours) assert.deepEqual(seenBy.filter(([tick]) => tick === 2).at(-1), [2, COLOURS[pair]]);
    // The memory: gone after 3 ticks and with Feeling Special back after 18 (4996, 4999 and 5014), the blasts on every second tick from the 10th.
    const memory = want.includes("MEMORY") ? [[3, VANISH], [18, APPEAR], ...[10, 12, 14, 16].map((tick) => [tick, "quadrantBlast"])] : [];
    const mark = want.includes("DETONATION") ? [[10, "detonate"]] : [];
    const inOrder = (list) => list.map(([tick, what]) => `${String(tick).padStart(2)} ${what}`).sort();
    assert.deepEqual(inOrder(seen), inOrder([[0, first], ...memory, ...mark]));
  });
}
