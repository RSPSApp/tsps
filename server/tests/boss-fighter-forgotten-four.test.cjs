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
const Beam = require("../plugins/bots/bot-scripts/boss-fighter/Beam.BotScripts");
const leviathan = DataServer.bossFight("The Leviathan");
const { arena } = require("../plugins/bosses/data/leviathan.json");

test("the Leviathan: behind it is where the content says, wherever it was stunned from", () => {
  const [cx, cy] = arena.centre;
  const body = { x: cx - 3, y: cy - 3, size: 7 };
  for (const at of [[2071, 6372], [2091, 6373], [2080, 6364], [2075, 6366], [2087, 6381]]) {
    const face = Stun.facing(body, { x: at[0], y: at[1] }, leviathan.stun);
    for (let x = arena.west; x <= arena.east; x++) for (let y = arena.south; y <= arena.north; y++) {
      assert.equal(Stun.isBehind(face, leviathan.stun, { x, y }), Leviathan.behind(Leviathan.sector(at, arena.centre), Leviathan.sector([x, y], arena.centre)), `${at} ${x},${y}`);
    }
  }
});

test("the Leviathan: only orbs that fly too short to go on praying against call for the spell", () => {
  const orb = (flies) => ({ ...Cues.newMemory(), attacks: [{ style: "magic", begunAt: 100, landsAt: 100 + flies, noticedAt: 100 }] });
  assert.equal(Stun.tooFast(orb(5), leviathan.stun, 100), false);
  assert.equal(Stun.tooFast(orb(3), leviathan.stun, 100), true);
  assert.equal(Stun.tooFast(orb(3), leviathan.stun, 99), false, "not before it is noticed");
});

test("the Leviathan's newly spawned pathfinder holds for three ticks before the predicted path continues", () => {
  const { aura } = leviathan;
  const data = require("../plugins/bosses/data/leviathan.json");
  assert.equal(aura.spawnDelay, data.pathfinder.spawnDelayTicks);
  const memory = Cues.newMemory(), spawn = { x: 2075, y: 6378 }, east = { x: 2076, y: 6378 }, further = { x: 2077, y: 6378 };
  const npc = { index: 7, x: 2074, y: 6377, size: 3, animation: 10296, animationTick: 100 };
  for (let age = 0; age <= 4; age++) {
    // The walk/idle animation may replace the spawn packet; first sight, not that packet, is the clock.
    if (age === 2) Object.assign(npc, { animation: 808, animationTick: 102 });
    if (age === 3) npc.x = 2075; // the client shows the first step on the fourth tick
    if (age === 4) npc.x = 2076; // and the second on the fifth
    Aura.observe(memory, aura, npc, [npc], 100 + age);
    const path = Aura.pathOf(aura, npc, 100 + age, memory);
    assert.deepEqual(path[0], age < 3 ? spawn : age === 3 ? east : further, `spawn age ${age}: where the client shows it`);
    assert.deepEqual(path[1], age < 2 ? spawn : age === 2 ? east : age === 3 ? further : { x: 2078, y: 6378 }, `spawn age ${age}: next tick`);
  }
  assert.deepEqual(Aura.pathOf(aura, npc, 104, memory).slice(0, 3), [further, { x: 2078, y: 6378 }, { x: 2079, y: 6378 }]);
  Object.assign(npc, { x: 2075, animation: null, animationTick: null });
  Aura.observe(memory, aura, npc, [npc], 105);
  assert.deepEqual(Aura.pathOf(aura, npc, 105, memory).slice(0, 4), [east, further, { x: 2078, y: 6378 }, { x: 2079, y: 6378 }], "the first observed step ends the spawn hold");
  Object.assign(npc, { x: 2076 });
  Aura.observe(memory, aura, npc, [npc], 106);
  assert.deepEqual(Aura.pathOf(aura, npc, 106, memory).slice(0, 3), [further, { x: 2078, y: 6378 }, { x: 2079, y: 6378 }], "subsequent movement keeps prediction from its new tile");
  Aura.observe(memory, aura, null, [], 107);
  Aura.observe(memory, aura, npc, [npc], 108);
  assert.deepEqual(Aura.pathOf(aura, npc, 108, memory).slice(0, 4), [further, { x: 2078, y: 6378 }, { x: 2079, y: 6378 }, { x: 2080, y: 6378 }], "first seen again without its spawn packet means already moving, not a new hidden delay");
  const lateMemory = Cues.newMemory(), late = { ...npc, index: 8, animation: 808, animationTick: 108 };
  Aura.observe(lateMemory, aura, late, [late], 108);
  assert.deepEqual(Aura.pathOf(aura, late, 108, lateMemory).slice(0, 3), [further, { x: 2078, y: 6378 }, { x: 2079, y: 6378 }], "a pathfinder first seen already moving keeps immediate prediction");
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

test("the Leviathan's bite region is exactly the forty pool-adjacent tiles, not a square around its body", () => {
  const expected = [
    [2077, 6367], [2078, 6367], [2079, 6367], [2080, 6367], [2081, 6367], [2082, 6367], [2083, 6367], [2084, 6367], [2085, 6367],
    [2076, 6368], [2077, 6368], [2085, 6368], [2086, 6368],
    [2076, 6369], [2086, 6369], [2076, 6370], [2086, 6370], [2076, 6371], [2086, 6371], [2076, 6372], [2086, 6372],
    [2076, 6373], [2086, 6373], [2076, 6374], [2086, 6374], [2076, 6375], [2086, 6375],
    [2076, 6376], [2077, 6376], [2085, 6376], [2086, 6376],
    [2077, 6377], [2078, 6377], [2079, 6377], [2080, 6377], [2081, 6377], [2082, 6377], [2083, 6377], [2084, 6377], [2085, 6377],
  ].map(([x, y]) => ({ x, y }));
  assert.equal(leviathan.keepOff, undefined);
  assert.deepEqual(leviathan.biteTiles, expected);
  const livingBoss = { ...leviathan, npc: "The Leviathan" };
  const living = [{ name: livingBoss.npc, hitpoints: 1 }];
  assert.deepEqual(Fight.hazardPools(livingBoss, living, []), expected);
  assert.deepEqual(Fight.hazardPools(livingBoss, [{ ...living[0], hitpoints: 0 }], []), [], "a dead boss no longer bites");
  for (const [x, y] of [[2076, 6367], [2076, 6377], [2086, 6367], [2086, 6377]])
    assert.equal(Fight.hazardPools(livingBoss, living, []).some((tile) => tile.x === x && tile.y === y), false, `${x},${y} is walkable but not a bite tile`);
});

test("generic keepOff squares are unchanged by explicit bite geometry", () => {
  const boss = { npc: "Boss", keepOff: 2 };
  const npc = { name: "Boss", hitpoints: 1, x: 10, y: 10, size: 2 };
  const pools = Fight.hazardPools(boss, [npc], []);
  assert.equal(pools.length, 36);
  assert.deepEqual(pools[0], { x: 8, y: 8 });
  assert.deepEqual(pools.at(-1), { x: 13, y: 13 });
  assert.deepEqual(Fight.hazardPools({ ...boss, biteTiles: [{ x: 1, y: 2 }] }, [npc], []).slice(1), pools);
});

test("the Leviathan's exported cues are complete and use the captured animation ticks", () => {
  const data = require("../plugins/bosses/data/leviathan.json");
  const { normalLightning: lightning, normalSmoke: smoke, normalStun: stun, normal } = data;
  const animations = Object.entries(leviathan.animations);
  assert.equal(animations.length, 2);
  for (const [, cue] of animations) {
    assert.ok(Number.isInteger(cue.keepMoving) && cue.keepMoving > 0);
    assert.ok(Number.isInteger(cue.landsAfter) && cue.landsAfter >= 0);
  }
  const lightningCue = animations.find(([id]) => Number(id) === 10285)?.[1];
  const smokeCue = animations.find(([id]) => Number(id) === 10288)?.[1];
  assert.deepEqual(lightningCue, { keepMoving: lightning.endTicks - lightning.startTicks, landsAfter: lightning.loopStartTicks - lightning.startTicks, pauses: true });
  assert.deepEqual(smokeCue, { keepMoving: smoke.chargeTicks - smoke.startTicks, landsAfter: smoke.firstThrowTicks - smoke.startTicks, pauses: true });
  assert.equal(leviathan.fallingGraphics[2503], undefined, "ground graphics are not future damage: a pulse hurts on its own tick");
  const cover = Object.values(leviathan.cover.animations);
  assert.deepEqual(cover, [{ landsAfter: smoke.blastTicks - smoke.chargeTicks }]);
  assert.equal(leviathan.cover.rain, undefined);
  assert.equal(leviathan.cover.sight, true);
  assert.equal(leviathan.stun.lasts, stun.resetTicks - stun.messageTicks + normal.stunTicks);
  assert.equal(leviathan.stun.lasts, 14, "message+1 reset, then 13 ticks: next attack at message+14");
  assert.equal(leviathan.aura.reach, normal.auraRadius);
  assert.equal(leviathan.exit.option, "Travel", "the post-kill Rowboat interaction is Travel, not Leave");
  const missing = [];
  const walk = (value, at = "facts") => {
    if (value === null || value === undefined || typeof value === "number" && !Number.isFinite(value)) missing.push(at);
    else if (Array.isArray(value)) value.forEach((entry, index) => walk(entry, `${at}[${index}]`));
    else if (typeof value === "object") for (const [key, entry] of Object.entries(value)) walk(entry, `${at}.${key}`);
  };
  walk(leviathan);
  assert.deepEqual(missing, []);
});

test("the Leviathan: old roar rubble and fresh smoke rubble both shelter on the captured charge ticks", () => {
  const { animations, objects: [rock] } = leviathan.cover;
  const [charge] = Object.keys(animations).map(Number);
  const { landsAfter } = animations[charge];
  const me = { x: 2089, y: 6376, z: 0 };
  const boss = { ...leviathan, size: 7 };
  // rsprox 243 blast at tick 415: only these older roar rocks shelter this player.
  const old = [[2086, 6374], [2086, 6375], [2088, 6375]].map(([x, y]) => ({ id: rock, x, y }));
  const memory = Cues.newMemory();
  const blocked = ({ x, y }) => [...old].some((loc) => loc.x === x && loc.y === y);
  const body = { index: 1, x: 2078, y: 6369, size: 7, animation: charge, animationTick: 100 };
  Cues.remember(memory, boss, { ...seen(100), me, covers: old, blocked, bodies: [body] }, SHARP, never);
  const shelter = Cues.shelterNow(memory, 100);
  assert.ok(shelter, "older roar rubble is cover too");
  assert.ok(Leviathan.covered(arena.centre, [shelter.x, shelter.y], new Set(old.map((loc) => Leviathan.key([loc.x, loc.y])))), `${shelter.x},${shelter.y}`);
  assert.equal(Cues.shelterNow(memory, 100 + landsAfter)?.until, 100 + landsAfter, "through the blast tick");
  assert.equal(Cues.shelterNow(memory, 101 + landsAfter), null);

  const freshMemory = Cues.newMemory();
  const fresh = { id: rock, x: 2088, y: 6374 };
  Cues.remember(freshMemory, boss, { ...seen(100), me, covers: [fresh], blocked: ({ x, y }) => x === fresh.x && y === fresh.y, bodies: [body] }, SHARP, never);
  const current = Cues.shelterNow(freshMemory, 100);
  assert.ok(current, "current-rain rubble also shelters without any older rock");
  assert.ok(Leviathan.covered(arena.centre, [current.x, current.y], new Set([Leviathan.key([fresh.x, fresh.y])])), `${current.x},${current.y}`);
});

test("the Leviathan: smoke movement ends at the charge, and lightning ground graphics create no delayed hit", () => {
  const data = require("../plugins/bosses/data/leviathan.json");
  const smoke = Object.entries(leviathan.animations).find(([id]) => Number(id) === 10288)[1];
  const memory = Cues.newMemory();
  const body = { index: 1, x: 2078, y: 6369, size: 7, animation: 10288, animationTick: 100 };
  Cues.remember(memory, leviathan, { ...seen(100), bodies: [body] }, SHARP, never);
  assert.equal(Cues.mustKeepMoving(memory, 99 + smoke.keepMoving), true);
  assert.equal(Cues.mustKeepMoving(memory, 100 + smoke.keepMoving), false, "the +13 charge leaves three ticks to take cover");
  assert.equal(smoke.keepMoving, data.normalSmoke.chargeTicks - data.normalSmoke.startTicks);

  const barrage = Cues.newMemory();
  const spin = { index: 1, x: 2078, y: 6369, size: 7, animation: 10285, animationTick: 100 };
  const lightningCue = leviathan.animations[10285];
  Cues.remember(barrage, leviathan, { ...seen(100), bodies: [spin] }, SHARP, never);
  assert.equal(Cues.mustKeepMoving(barrage, 100 + lightningCue.keepMoving - 1), true, "through the last pulse at +41");
  assert.equal(Cues.mustKeepMoving(barrage, 100 + lightningCue.keepMoving), false, "the end animation is at +42");
  Cues.remember(barrage, leviathan, { ...seen(104), bodies: [{ ...spin, animation: 10286, animationTick: 104 }] }, SHARP, never);
  assert.equal(Cues.mustKeepMoving(barrage, 100 + lightningCue.keepMoving), false, "loop packets do not restart the initial cue");

  const lightning = Cues.newMemory();
  Cues.remember(lightning, leviathan, { ...seen(100), graphics: [{ id: 2503, tick: 100, x: 2086, y: 6374, delay: 20 }] }, SHARP, never);
  assert.equal(Cues.landsOnIn(lightning, { x: 2086, y: 6374 }, 100), null);
  assert.equal(Cues.landsOnIn(lightning, { x: 2086, y: 6374 }, 101), null);
});

const { lightning: BEAM_DATA } = require("../plugins/bosses/data/leviathan.json");
const beamCone = (index) => BEAM_DATA.cones[BEAM_DATA.ring[index].join(",")];
const directionOf = (index) => leviathan.beam.first + leviathan.beam.step * index;

test("the Leviathan: the bot reads the beam's direction off the burning ground, and expects it to turn as the boss turns it", () => {
  const { beam } = leviathan;
  const graphics = (index, tick) => beamCone(index).map(([x, y]) => ({ id: beam.graphic, tick, x, y }));
  for (let index = 0; index < BEAM_DATA.ring.length; index++) {
    assert.equal(Beam.burning(beam, graphics(index, 100), 100), directionOf(index), `beam ${index}`);
    assert.equal(Beam.burning(beam, graphics(index, 99), 100), null, "the last tick's ground says nothing of this one");
    for (let x = arena.west; x <= arena.east; x++) for (let y = arena.south; y <= arena.north; y++) {
      const at = { x, y };
      const next = Leviathan.turnBeam(index, Leviathan.beamNearestIndex(Beam.bearing(beam, at)));
      assert.equal(Beam.turned(beam, directionOf(index), at), directionOf(next), `beam ${index}, player ${x},${y}`);
    }
    for (const [x, y] of beamCone(index)) {
      if (Math.max(Math.abs(x - arena.centre[0]), Math.abs(y - arena.centre[1])) < 5) continue;
      const off = Math.abs(((Beam.bearing(beam, { x, y }) - directionOf(index) + 540) % 360) - 180);
      assert.ok(off <= beam.wide, `beam ${index} burns ${x},${y}, ${off} degrees off`);
    }
  }
});

/** A whole barrage against the real beam, the bot starting on a tile; how often it was caught and where it was as it ended. */
function barrage(start, rubble = new Set()) {
  const { beam } = leviathan;
  const boss = { ...leviathan, size: 7 };
  const corner = { x: arena.boss[0], y: arena.boss[1] };
  const pool = new Set(leviathan.biteTiles.map(({ x, y }) => `${x},${y}`));
  const inside = ({ x, y }) => Math.max(Math.abs(x - arena.centre[0]), Math.abs(y - arena.centre[1])) <= 5 && !pool.has(`${x},${y}`);
  const blocked = (tile) => inside(tile) || rubble.has(`${tile.x},${tile.y}`);
  const memory = Cues.newMemory();
  let me = { ...start, z: 0 };
  let ground = Leviathan.beamFirstIndex(Beam.bearing(beam, me));
  let caught = 0;
  memory.stood.set(99, { ...me });
  for (let tick = 100; tick < 100 + beam.endsAfter; tick++) {
    const pulses = tick >= 100 + beam.startsAfter;
    const before = memory.stood.get(tick - 1);
    const burns = pulses ? beamCone(ground) : [];
    if (burns.some(([x, y]) => x === before.x && y === before.y)) caught += 1;
    memory.stood.set(tick, { ...me });
    Beam.observe(memory, beam, {
      body: { animation: pulses ? beam.animations[0] : beam.windUp, animationTick: pulses ? tick : 100 },
      graphics: burns.map(([x, y]) => ({ id: beam.graphic, tick, x, y })), tick, me,
    });
    if (pulses) ground = Leviathan.turnBeam(ground, Leviathan.beamNearestIndex(Beam.bearing(beam, before)));
    const { tile } = Beam.plan(memory, boss, { tick, me, corner, blocked });
    assert.ok(Math.max(Math.abs(tile.x - me.x), Math.abs(tile.y - me.y)) <= 2, "no farther than a tick of running");
    assert.ok(!blocked(tile), `${tile.x},${tile.y} is open`);
    me = { ...tile, z: 0 };
  }
  return { caught, memory, me };
}

test("the Leviathan: running round close to the pool, the bot is never caught by the beam, wherever it starts", () => {
  for (const [x, y] of [[2071, 6368], [2081, 6378], [2090, 6372], [2081, 6364], [2073, 6380], [2089, 6364]])
    assert.equal(barrage({ x, y }).caught, 0, `from ${x},${y}`);
  const rubble = new Set(["2076,6371", "2075,6371", "2081,6377", "2081,6378", "2086,6374", "2087,6374", "2082,6367"]);
  assert.equal(barrage({ x: 2071, y: 6368 }, rubble).caught, 0, "round the rubble in its way too");
});

test("the Leviathan: the edge of the pool is safe while the beam sweeps, and is left as soon as that ends", () => {
  const { beam } = leviathan;
  const body = (animation) => ({ animation, animationTick: 100 });
  for (const animation of [beam.windUp, ...beam.animations]) assert.equal(Beam.sweeping(beam, body(animation)), true);
  // npc_leviathan_01_360_end
  const ends = 10287;
  assert.equal(Beam.sweeping(beam, body(ends)), false, "it bites again soon after its end animation");
  const memory = Cues.newMemory();
  Beam.observe(memory, beam, { body: body(beam.windUp), graphics: [], tick: 100, me: { x: 2076, y: 6372 } });
  assert.ok(memory.beam);
  Beam.observe(memory, beam, { body: body(ends), graphics: [], tick: 101, me: { x: 2076, y: 6372 } });
  assert.equal(memory.beam, null);
  const [x, y] = [2076, 6372];
  memory.pools = new Set(leviathan.biteTiles.map((tile) => `${tile.x},${tile.y}`));
  const out = Cues.dodgeTile(memory, { ...leviathan, size: 7 }, { tick: 101, me: { x, y, z: 0 }, corner: { x: arena.boss[0], y: arena.boss[1] }, reach: 7, blocked: () => false });
  assert.ok(out && !memory.pools.has(`${out.x},${out.y}`), "out of its bite");
});

test("the Leviathan: as the tenth rock is thrown it goes behind that one", () => {
  const boss = { ...leviathan, size: 7 }, { rocks } = leviathan.cover;
  assert.deepEqual([rocks.count, rocks.blastAfter], [10, 3]);
  const rain = (memory, start, tiles, blocked = () => false) => tiles.forEach(([x, y], thrown) => {
    const tick = start + thrown;
    Cues.remember(memory, boss, { ...seen(tick), me: { x, y, z: 0 }, blocked, projectiles: [{ id: rocks.projectile, tick, to: { x, y } }] }, SHARP, never);
  });
  // West of the pool, running north a tile a tick.
  const run = Array.from({ length: 10 }, (_, n) => [2075, 6367 + n]), [x, y] = run.at(-1);
  const memory = Cues.newMemory();
  rain(memory, 100, run.slice(0, 9));
  assert.equal(memory.shelter, null, "not before the last");
  rain(memory, 109, [run[9]]);
  const { shelter } = memory;
  assert.ok(Leviathan.covered(arena.centre, [shelter.x, shelter.y], new Set([Leviathan.key([x, y])])), `${shelter.x},${shelter.y} is behind ${x},${y}`);
  assert.equal(Math.max(Math.abs(shelter.x - x), Math.abs(shelter.y - y)), 1, "right behind it");
  assert.equal(shelter.until, 112, "until the blast");
  assert.deepEqual(shelter.off, run.map(String), "and not through where the rocks land");
  // The next rain is counted anew.
  const before = memory.shelter;
  rain(memory, 200, run.slice(0, 9));
  assert.equal(memory.shelter, before);
  rain(memory, 209, [run[9]]);
  assert.equal(memory.shelter.until, 212);
  // No floor behind it: whatever cover there is, as the charge shows.
  const cornered = Cues.newMemory();
  rain(cornered, 100, run, (tile) => Leviathan.covered(arena.centre, [tile.x, tile.y], new Set([Leviathan.key([x, y])])));
  assert.equal(cornered.shelter, null);
});

test("the Leviathan: bot cover uses the same line of sight as the blast", () => {
  for (let ax = arena.west; ax <= arena.east; ax += 3) for (let ay = arena.south; ay <= arena.north; ay += 3) {
    for (let bx = arena.west; bx <= arena.east; bx += 4) for (let by = arena.south; by <= arena.north; by += 4) {
      const from = [ax, ay], to = [bx, by];
      assert.deepEqual(Cues.sightTiles({ x: ax, y: ay }, { x: bx, y: by }), new Set(Leviathan.sight(from, to).map(Leviathan.key)), `${from} -> ${to}`);
    }
  }
  // The rounded line of the other bosses, kept here as the compatibility oracle: it misses this cover, the line of sight does not.
  const legacyCovered = (from, to, covers) => {
    const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)) * 4;
    for (let i = 1; i < steps; i++) {
      const x = Math.round(from.x + ((to.x - from.x) * i) / steps), y = Math.round(from.y + ((to.y - from.y) * i) / steps);
      if (x === to.x && y === to.y) return false;
      if (covers.some((cover) => cover.x === x && cover.y === y)) return true;
    }
    return false;
  };
  const from = { x: 2081, y: 6372 }, to = { x: 2070, y: 6362 }, covers = [{ x: 2079, y: 6371 }];
  assert.equal(legacyCovered(from, to, covers), false, "the rounded line misses it");
  assert.equal(Cues.covered(from, to, covers), legacyCovered(from, to, covers), "other bosses keep the original ray");
  assert.equal(Cues.covered(from, to, covers, true), true, "the line of sight is another line");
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
