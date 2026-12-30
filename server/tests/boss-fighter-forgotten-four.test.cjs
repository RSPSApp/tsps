// Run after `yarn build`: node --test tests/boss-fighter-forgotten-four.test.cjs
//
// What the boss_fighter goes by against Desert Treasure II's bosses. The whole fights and the trips to them are in
// boss-fighter-bosses.test.cjs.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { seedLayout } = require("../plugins/bosses/whisperer/Specials.Whisperer");
const { DataServer } = require("../plugins/player-sdk/data/DataServer.PlayerSdk");
const Cues = require("../plugins/bots/bot-scripts/boss-fighter/Cues.BotScripts");
const Fight = require("../plugins/bots/bot-scripts/boss-fighter/Fight.BotScripts");

const SHARP = { reactionTicks: [0, 0], mistakePercent: 0 };
const never = () => 0.999;
const seen = (tick) => ({ tick, myIndex: 1, projectiles: [], graphics: [], me: { x: 1129, y: 3414, z: 0 } });

test("Vardorvis: each axe's lane is where the axe goes, on the ticks it is there", () => {
  const boss = { ...DataServer.bossFight("Vardorvis"), size: 2 };
  const { axes } = require("../plugins/bosses/data/vardorvis.json");
  const [tendril] = Object.keys(boss.sweeps).map(Number);
  for (const [x, y] of axes.anchors) {
    const memory = Cues.newMemory();
    Cues.remember(memory, boss, { ...seen(100), sweepers: [{ index: 7, id: tendril, x, y }] }, SHARP, never);
    const [dx, dy] = [Math.sign(axes.centre[0] - (x + 1)), Math.sign(axes.centre[1] - (y + 1))];
    const at = [x + dx * axes.inset, y + dy * axes.inset];
    [0, ...axes.steps].forEach((step, after) => {
      at[0] += dx * step;
      at[1] += dy * step;
      const lands = Cues.landsOnIn(memory, { x: at[0] + 1, y: at[1] + 1 }, 100);
      assert.ok(lands !== null && lands <= axes.throwTicks + after, `${x},${y}: under the axe ${after} ticks after the throw`);
    });
    const over = 100 + axes.throwTicks + axes.steps.length + 2;
    Cues.remember(memory, boss, seen(over), SHARP, never);
    assert.equal(Cues.landsOnIn(memory, { x: at[0] + 1, y: at[1] + 1 }, over), null, "gone once it is through");
  }
  // One straight up the middle leaves both sides of its lane open.
  const memory = Cues.newMemory();
  Cues.remember(memory, boss, { ...seen(100), sweepers: [{ index: 7, id: tendril, x: 1128, y: 3412 }] }, SHARP, never);
  assert.equal(Cues.landsOnIn(memory, { x: 1127, y: 3416 }, 100), null);
  assert.equal(Cues.landsOnIn(memory, { x: 1131, y: 3416 }, 100), null);
});

test("Vardorvis: held in his tendrils it clicks away the spores that still stand, two a tick", () => {
  const boss = DataServer.bossFight("Vardorvis");
  const { interface: group, components } = boss.struggle;
  const clicks = [];
  let standing = 0;
  const sdk = { client: {
    read: { isInterfaceOpen: (id) => id === group && standing > 0, getVarp: () => standing },
    write: { clickComponent: (id) => clicks.push(id & 0xffff) },
  } };
  const visit = {};
  const skill = { reactionTicks: [1, 1] };
  assert.equal(Fight.struggle(sdk, boss, visit, 99, skill, never), false, "free: it fights on");
  standing = 0b1111;
  assert.equal(Fight.struggle(sdk, boss, visit, 100, skill, never), true);
  assert.deepEqual(clicks, [], "it takes a moment to notice");
  Fight.struggle(sdk, boss, visit, 101, skill, never);
  standing = 0b1100;
  Fight.struggle(sdk, boss, visit, 102, skill, never);
  assert.deepEqual(clicks, components.slice(0, 4));
});

test("a teleport item's menu: picks the lair's place", () => {
  const { teleport } = DataServer.bossFight("Vardorvis");
  const picked = [];
  const sdk = (options) => ({ client: { read: { getDialog: () => options && { options } }, write: { clickDialog: (index) => picked.push(index) } } });
  assert.equal(Fight.pickTeleport(sdk(null), { teleport }), false);
  assert.equal(Fight.pickTeleport(sdk(["The Scar", "The Stranglewood"]), { teleport }), true);
  assert.equal(Fight.pickTeleport(sdk(["The Stranglewood"]), { teleport: { item: "Barrows teleport" } }), false, "one that goes to one place asks nothing");
  assert.deepEqual(picked, [1]);
});

const Timed = require("../plugins/bots/bot-scripts/boss-fighter/Timed.BotScripts");
const Brew = require("../plugins/bots/bot-scripts/boss-fighter/Brew.BotScripts");
const duke = DataServer.bossFight("Duke Sucellus");
/** A memory that knows of one thing that lands on these tiles. */
const knowing = (landsAt, tiles, lasts = 0) => ({ ...Cues.newMemory(), falling: [{ landsAt, until: landsAt + lasts, noticedAt: 0, tiles: new Set(tiles) }] });
const corridor = (x, y) => x === 0 && y >= 0 && y <= 12;

test("a way over a floor where things come up: through before they do, or waiting till they are gone", () => {
  const goals = new Set(["0,12"]);
  const step = (memory, now, me = { x: 0, y: 0 }) => Timed.step(memory, { me, goals, now, open: corridor });
  assert.deepEqual(step(Cues.newMemory(), 100), { x: 0, y: 2 }, "nothing in the way: it runs");
  // The tiles 5 to 7 hurt from the tick before 103: it cannot be past them by then.
  assert.notDeepEqual(step(knowing(103, ["0,5", "0,6", "0,7"], 1), 102, { x: 0, y: 4 }), { x: 0, y: 6 });
  assert.deepEqual(step(knowing(110, ["0,5", "0,6", "0,7"]), 100, { x: 0, y: 4 }), { x: 0, y: 6 }, "long before, it goes on");
  const under = step(knowing(103, ["0,0"]), 101);
  assert.ok(under.y > 0, "off what is about to come down on it");
  assert.equal(Timed.safeFor(knowing(103, ["0,0"]), { x: 0, y: 0 }, 101), false);
  assert.equal(Timed.safeFor(knowing(110, ["0,0"]), { x: 0, y: 0 }, 101), true);
});

test("Duke Sucellus: an extremity's sight is the tiles the asylum itself looks at", () => {
  const { extremities, preparation } = require("../plugins/bosses/data/duke-sucellus.json");
  const { extremityHit } = require("../plugins/bosses/dukesucellus/Model.DukeSucellus");
  const boss = { ...duke, floor: duke.brew.floor, marks: duke.brew.marks };
  const [cone] = Object.keys(duke.brew.marks).map(Number).filter((id) => duke.brew.marks[id].cone);
  for (const eye of extremities) {
    const memory = Cues.newMemory();
    const x = preparation.eyeConeX[eye.face === 3 ? "west" : "east"];
    Cues.remember(memory, boss, { ...seen(100), markers: [{ index: 3, id: cone, x, y: eye.tile[1] - 1, size: 5 }] }, SHARP, never);
    for (let tx = 3029; tx <= 3049; tx++) for (let ty = 6436; ty <= 6453; ty++) {
      assert.equal(Cues.landsOnIn(memory, { x: tx, y: ty }, 100) !== null, extremityHit(eye, [tx, ty]), `${tx},${ty}`);
    }
  }
});

test("Duke Sucellus: tools, then what the brew lacks, ground where it stands, two vats, and only then he is fed", () => {
  const { brew } = duke;
  const [arder, musca, salt] = brew.parts;
  const loc = (id, x, y) => ({ id, x, y });
  const room = [loc(brew.tools[0].object, 5, 0), loc(brew.tools[1].object, 9, 0), loc(arder.object, 0, 20), loc(musca.object, 20, 20), loc(salt.object, 4, 12), loc(brew.vat.object, 4, 4), loc(brew.vat.object, 14, 4)];
  const sleeper = { index: 1, x: 7, y: 21, size: 7 };
  const next = (bag, more = {}) => Brew.decide(brew, {
    me: { x: 7, y: 0 }, locs: room, timers: [], sleeper, count: (item) => bag[item] ?? 0, levels: { herblore: 90, mining: 85 }, fed: 0, walk: ({ loc: { x, y } }) => Math.max(Math.abs(x - 7), Math.abs(y)), ...more,
  });
  const tools = { [brew.tools[0].item]: 1, [brew.tools[1].item]: 1 };
  assert.equal(next({}).kind, "take");
  assert.equal(next(tools).loc.id, salt.object, "the nearest first");
  assert.equal(next({ ...tools, [salt.item]: 12 }).kind, "gather");
  assert.equal(next({ ...tools, [salt.item]: 12, [arder.raw]: 1 }).loc.id, arder.object, "one mushroom gives six powder: two are needed");
  assert.deepEqual([next({ ...tools, [salt.item]: 12, [arder.raw]: 2 }).kind, next({ ...tools, [salt.item]: 12, [arder.raw]: 2 }).item], ["grind", arder.raw]);
  const all = { ...tools, [salt.item]: 12, [arder.item]: 12, [musca.item]: 12 };
  assert.equal(next(all).kind, "fill");
  const half = { ...tools, [salt.item]: 6, [arder.item]: 6, [musca.item]: 6 };
  const timers = [{ x: 4, y: 4 }];
  assert.deepEqual([next(half, { timers }).kind, next(half, { timers }).loc.x], ["fill", 14], "the other vat while the first ferments");
  assert.equal(next(tools, { timers: [{ x: 4, y: 4 }, { x: 14, y: 4 }] }).kind, "wait");
  assert.equal(next({ ...tools, [brew.potion]: 1 }, { fed: 0, timers }).kind, "wait");
  assert.equal(next({ ...tools, [brew.potion]: 2 }).kind, "feed");
  assert.equal(next({ ...tools, [brew.potion]: 1 }, { fed: 1 }).kind, "feed");
});

test("Duke Sucellus: his blow is stepped out of in time from the second on, by its beat", () => {
  const boss = { ...duke, size: 7 };
  const me = { x: 3039, y: 6451, z: 0 };
  const slow = { reactionTicks: [3, 3], mistakePercent: 0 };
  const [melee] = Object.entries(duke.animations).find(([, cue]) => cue.shape === "under");
  const memory = Cues.newMemory();
  const blow = (tick) => Cues.remember(memory, boss, { ...seen(tick), me, bodies: [{ index: 1, x: 3036, y: 6452, size: 7, animation: Number(melee), animationTick: tick }] }, slow, never);
  blow(100);
  assert.equal(Cues.landsOnIn(memory, me, 100), null, "the first takes it by surprise");
  blow(105);
  assert.equal(Cues.landsOnIn(memory, me, 105), 2);
});

const Aura = require("../plugins/bots/bot-scripts/boss-fighter/Aura.BotScripts");
const Stun = require("../plugins/bots/bot-scripts/boss-fighter/Stun.BotScripts");
const Leviathan = require("../plugins/bosses/leviathan/Model.Leviathan");
const leviathan = DataServer.bossFight("The Leviathan");
const { arena } = require("../plugins/bosses/data/leviathan.json");

test("the Leviathan: behind it is where the content says, whichever side it turned to", () => {
  const [cx, cy] = arena.centre;
  const body = { x: cx - 3, y: cy - 3, size: 7 };
  for (const at of [[2071, 6372], [2091, 6373], [2080, 6364], [2075, 6366], [2087, 6381]]) {
    const face = Stun.facing(body, { x: at[0], y: at[1] });
    for (let x = arena.west; x <= arena.east; x++) for (let y = arena.south; y <= arena.north; y++) {
      assert.equal(Stun.isBehind(face, leviathan.stun, { x, y }), Leviathan.behind(arena.centre, Leviathan.facing(arena.centre, at), [x, y]), `${at} ${x},${y}`);
    }
  }
});

test("the Leviathan: only orbs that fly too short to go on praying against call for the spell", () => {
  const orb = (flies) => ({ ...Cues.newMemory(), attacks: [{ style: "magic", begunAt: 100, landsAt: 100 + flies, noticedAt: 100 }] });
  assert.equal(Stun.tooFast(orb(5), leviathan.stun, 100), false);
  assert.equal(Stun.tooFast(orb(3), leviathan.stun, 100), true);
  assert.equal(Stun.tooFast(orb(3), leviathan.stun, 99), false, "not before it is noticed");
});

test("the Leviathan's pathfinder is met on its way round, and stood by where it stays longest", () => {
  const { aura } = leviathan;
  const at = ([x, y]) => ({ x: x - 1, y: y - 1, size: 3 });
  const corners = arena.pathCorners;
  const path = Aura.pathOf(aura, at(corners[0]));
  const side = corners[1][0] - corners[0][0];
  assert.deepEqual(path[side], { x: corners[1][0], y: corners[1][1] });
  assert.deepEqual(path[side + 1], { x: corners[1][0], y: corners[1][1] - 1 }, "the next side");
  const blocked = ({ x, y }) => Math.abs(x - arena.centre[0]) <= 4 && Math.abs(y - arena.centre[1]) <= 4;
  let me = { x: 2071, y: 6368, z: 0 };
  let npc = at(corners[0]);
  let sheltered = 0;
  for (let tick = 1; tick <= 60; tick++) {
    const to = Aura.step(aura, npc, Cues.newMemory(), { me, tick, blocked });
    // Two tiles a tick at the most.
    if (to) me = { ...me, x: me.x + Math.max(-2, Math.min(2, to.x - me.x)), y: me.y + Math.max(-2, Math.min(2, to.y - me.y)) };
    const [next] = Aura.pathOf(aura, npc).slice(1);
    npc = at([next.x, next.y]);
    if (Leviathan.inAura([next.x, next.y], [me.x, me.y], false)) sheltered += 1;
  }
  assert.ok(sheltered >= 55, `sheltered ${sheltered} of 60 ticks`);
});

test("the Leviathan: from its blast only a rock of the same rain shelters", () => {
  const { rain, objects: [rock] } = leviathan.cover;
  const me = { x: 2073, y: 6372, z: 0 };
  const boss = { ...leviathan, size: 7 };
  const old = { id: rock, x: 2073, y: 6374 };
  const memory = Cues.newMemory();
  const see = (tick, covers) => Cues.remember(memory, boss, { ...seen(tick), me, covers, blocked: ({ x, y }) => covers.some((loc) => loc.x === x && loc.y === y), bodies: [{ index: 1, x: 2078, y: 6369, size: 7, animation: rain.animation, animationTick: 100 }] }, SHARP, never);
  see(100, [old]);
  see(100 + rain.over, [old]);
  assert.equal(memory.shelter, null, "the old one does not count");
  const fresh = { id: rock, x: 2074, y: 6373 };
  see(101 + rain.over, [old, fresh]);
  const { x, y } = memory.shelter;
  assert.ok(Leviathan.covered(arena.centre, [x, y], new Set([Leviathan.key([fresh.x, fresh.y])])), `${x},${y}`);
});

// ---- The Whisperer ----

const Whisper = require("../plugins/bots/bot-scripts/boss-fighter/Whisper.BotScripts");
const whisperer = require("../plugins/player-sdk/data/server.json").bossFights["The Whisperer"];
const open = () => false;

test("the Whisperer's facts name her specials as the game announces them", () => {
  const visit = {};
  const said = (text, tick) => [{ text: `${text} and more`, tick }];
  const { specials } = whisperer;
  for (const [index, kind] of Object.keys(specials).entries()) {
    const at = 100 + index * 100;
    const special = Whisper.current(visit, specials, said(specials[kind].says, at), at, SHARP, () => 0);
    assert.deepEqual([special.kind, special.at], [kind, at]);
    assert.equal(Whisper.current(visit, specials, said(specials[kind].says, at), at + specials[kind].over + 1, SHARP, () => 0), null, "over");
  }
});

test("a column that wears out is kept for the screech it still stands at", () => {
  const columns = [[0, 60], [4, 20], [8, 40], [40, 60], [44, 20]].map(([x, hp], index) => ({ index, x, y: 0, hp }));
  const standing = new Map(columns.map(({ index, hp }) => [index, hp]));
  const plan = Whisper.columnPlan(columns, standing, 3, 20, { x: 0, y: 4 }).map(({ index }) => index);
  assert.deepEqual(plan, [1, 2, 0], "20, then 40, then 60, all near one another");
  const unseen = Whisper.columnPlan(columns, new Map(), 3, 20, { x: 0, y: 4 });
  assert.ok(unseen[0], "one it never saw the strength of is good for one screech");
});

test("it treads on every light leech of each of her patterns in time, and on no dark one", () => {
  // It has 40 ticks from when they appear; crossing over, a slow reaction and the walk there come off that.
  const IN_TIME = 22;
  for (let pattern = 0; pattern < 4; pattern++) for (const [x, y] of [[-7, -7], [7, 7], [-7, 3], [0, 7], [2, -7]]) {
    const seeds = seedLayout(pattern);
    const dark = new Set(seeds.filter((seed) => !seed.light).map(({ dx, dy }) => `${dx},${dy}`));
    const left = new Map(seeds.filter((seed) => seed.light).map(({ dx, dy }) => [`${dx},${dy}`, { x: dx, y: dy, z: 0 }]));
    const ground = { dark, blocked: open, z: 0 };
    let me = { x, y, z: 0 }, order = Whisper.treadOrder(me, [...left.values()], ground), ticks = 0;
    for (; left.size && ticks <= IN_TIME; ticks++) {
      order = order.filter((tile) => left.has(`${tile.x},${tile.y}`));
      const next = Whisper.treadStep(me, order, [...left.values()], ground);
      assert.ok(Math.max(Math.abs(next.x - me.x), Math.abs(next.y - me.y)) <= 2, "a tick's run");
      // Every tile the server might run it over on the way is clean; one it runs over for certain counts.
      const far = Math.max(Math.abs(next.x - me.x), Math.abs(next.y - me.y)) === 2;
      const over = !far ? [] : [Math.floor, Math.ceil].flatMap((round) => [Math.floor, Math.ceil].map((other) => `${round((me.x + next.x) / 2)},${other((me.y + next.y) / 2)}`));
      for (const tile of [...over, `${next.x},${next.y}`]) assert.ok(!dark.has(tile), `pattern ${pattern}: over ${tile}`);
      if (new Set(over).size === 1) left.delete(over[0]);
      left.delete(`${next.x},${next.y}`);
      me = next;
    }
    assert.equal(left.size, 0, `pattern ${pattern} from ${x},${y}: ${left.size} left after ${ticks} ticks`);
  }
});

test("souls are silenced a set at a time, the smallest first", () => {
  const { sets } = whisperer.specials.souls;
  const chants = ["Mors!", "Vita!", "Mors!", "Vita!", "Mors!"];
  const souls = chants.map((_, index) => ({ index, distance: index }));
  const told = new Map(chants.map((chant, index) => [index, chant]));
  assert.equal(Whisper.soulToSilence(souls, sets, new Map(), null).soul, null, "none has said whose it is");
  assert.equal(chants[Whisper.soulToSilence(souls, sets, told, null).soul.index], "Vita!");
  assert.equal(Whisper.soulToSilence(souls, sets, told, 2).soul.index, 2, "the one it is on");
});

test("a set is as large as she makes it, also when part of it is out of sight", () => {
  const { sets } = whisperer.specials.souls;
  const told = new Map([[0, "Oratio!"], [1, "Mors!"], [2, "Vita!"], [3, "Vita!"]]);
  const inSight = (...indexes) => indexes.map((index) => ({ index, distance: index }));
  assert.equal(Whisper.soulToSilence(inSight(0, 1, 2), sets, told, null).soul.index, 2, "one of three in sight is no small set");
  assert.deepEqual(Whisper.soulToSilence(inSight(0, 1), sets, told, null, new Set([2])), { soul: null, elsewhere: true }, "to where the other is, not on to a new set");
  assert.equal(Whisper.soulToSilence(inSight(0, 1, 3), sets, told, null, new Set([2])).soul.index, 3);
});

test("a tentacle strikes through where the player stood, also one that comes up under a number seen before", () => {
  const memory = Cues.newMemory();
  const step = (tick, me, strikers) => Cues.remember(memory, whisperer, { tick, myIndex: 0, projectiles: [], graphics: [], me, strikers }, { ...SHARP, reactionTicks: [0, 0], mistakePercent: 0 }, () => 0.5);
  step(10, { x: 10, y: 10, z: 0 }, [{ index: 7, id: 12208, x: 13, y: 13, size: 3 }]);
  assert.equal(Cues.landsOnIn(memory, { x: 10, y: 10 }, 10), 3);
  assert.equal(Cues.landsOnIn(memory, { x: 13, y: 13 }, 10), 3);
  assert.equal(Cues.landsOnIn(memory, { x: 11, y: 10 }, 10), null);
  step(14, { x: 11, y: 10, z: 0 }, []);
  step(15, { x: 11, y: 10, z: 0 }, [{ index: 7, id: 12208, x: 14, y: 5, size: 3 }]);
  assert.equal(Cues.landsOnIn(memory, { x: 11, y: 10 }, 15), 3);
});
