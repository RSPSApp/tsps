// Run after `yarn build`: node --test tests/curse-of-arrav-floor-puzzle.test.cjs
//
// The Uzer Mastaba's coloured floor as recorded (rsprox local capture 2026-12-25, rev 243, ticks 9183-9269): the stairs into
// the player's own copy, a new pattern each visit, the steps and what they raise, the lever, and every way out of the copy.
// Every plugin, the real map and real packets.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.tick = h.worldTick;

const COA = 11479, TILES_OFF = 11483, MINIMAP = 6719;
const DOWN = 55785, UP = 55786, LEVER = 55784, SCARAB = 14126;
const DONE = ["defender_of_varrock", "troll_romance"];
const TILE = { blue: 50294, red: 50295, green: 50296, yellow: 50297 };
const BLOCK = { blue: 50298, red: 50299, green: 50300, yellow: 50301 };
const RAISES = { yellow: "blue", red: "green", blue: "red", green: "yellow" };
const PAIRS = [["red", "yellow"], ["blue", "green"]];

let puzzle;
before(async () => {
  h.key = "curse_of_arrav";
  await h.setup([[3850, 4578], [3740, 4700], [3868, 4700], [3505, 3037]], { definitions: true });
  puzzle = require("../plugins/quests/coa/FloorPuzzle.CurseOfArrav")._test;
});
after(h.teardown);

const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const area = (f) => f.player.getPrivateArea();
const at = (f, location = f.player.getLocation()) => {
  const l = area(f) ? area(f).toSource(location) : location;
  return [l.getX(), l.getY(), l.getZ()];
};
const real = (f, x, y) => area(f).sourceTile(x, y, 0);

function actor(t, stage = 10, start = [3861, 4595, 0], extra = {}) {
  const f = h.actor(t, { stage, at: start, done: DONE, ...extra });
  f.sent = [];
  const sender = f.player.getPacketSender();
  let depth = 0; // one sender method can call another
  for (const name of ["sendAreaSound", "sendSound", "sendSoundEffect", "sendCameraShake", "sendCameraReset"]) {
    const original = sender[name];
    t.mock.method(sender, name, function (...args) {
      if (depth === 0) f.sent.push({ tick: f.tick, name, args });
      depth++;
      try { return original.apply(this, args); } finally { depth--; }
    });
  }
  h.PM.updatePlayerZones(f.player);
  return f;
}

/** Down the stairs, into the copy. */
async function descend(t, extra) {
  const f = actor(t, 10, [3861, 4595, 0], extra);
  await h.clickObject(f, DOWN, [3858, 4595]);
  assert.ok(area(f), `in a copy, at ${at(f)}`);
  h.ticks(f, 4);
  return f;
}

/** What lies on a grid cell: [colour, whether it is up]. */
function look(f, x, y) {
  const found = [];
  for (const [ids, up] of [[TILE, false], [BLOCK, true]]) for (const [colour, id] of Object.entries(ids)) {
    if (h.core.MapObjects.get(id, real(f, x, y), area(f))) found.push([colour, up]);
  }
  assert.equal(found.length, 1, `${x},${y}: ${JSON.stringify(found)}`);
  return found[0];
}
function grid(f) {
  const cells = [];
  for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) cells.push(look(f, 3737 + x, 4709 + y));
  return cells;
}
async function clickTile(f, x, y) {
  const tile = real(f, x, y), [colour] = look(f, x, y);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "object_option", id: TILE[colour], x: tile.getX(), y: tile.getY(), clickType: 1 }]);
  h.tick(f);
  return colour;
}
/** The safe way across this copy's pattern, east to west. */
function route(f) {
  const colours = grid(f).map(([colour]) => colour);
  const pair = PAIRS.find((candidate) => puzzle.crossable(colours, candidate));
  return puzzle.wayAcross((index) => pair.includes(colours[index]) ? 1 : Infinity).map((index) => [3737 + index % 12, 4709 + Math.floor(index / 12)]);
}
/** Puts the player beside the first tile and walks the whole way over by clicks. */
async function cross(f) {
  const way = route(f);
  f.player.moveTo(real(f, 3749, way[0][1]));
  h.ticks(f, 2);
  for (const [x, y] of way) {
    await clickTile(f, x, y);
    for (let i = 0; i < 6 && String(at(f)) !== String([x, y, 0]); i++) h.tick(f);
    assert.deepEqual(at(f), [x, y, 0]);
  }
  h.ticks(f, 3);
  return way;
}

test("the pattern: one way over in one pair of colours, never the same, never two ways", () => {
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const colours = puzzle.makeGrid();
    assert.equal(colours.length, 144);
    assert.equal(PAIRS.filter((pair) => puzzle.crossable(colours, pair)).length, 1);
    assert.equal(new Set(colours).size, 4);
    seen.add(colours.join());
  }
  assert.equal(seen.size, 300);
});

test("the stairs lead to the player's own copy, 11479 at 14, in the recorded ticks", async (t) => {
  const f = actor(t);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  await f.connection.dispatch([{ type: "object_option", id: DOWN, x: 3858, y: 4595, clickType: 1 }]);
  let off = null, moved = null, on = null;
  for (let i = 0; i < 12; i++) {
    h.tick(f);
    if (off === null && varbit(f, MINIMAP) === 2) off = f.tick;
    if (moved === null && area(f)) moved = f.tick;
    if (moved !== null && on === null && varbit(f, MINIMAP) === 0) on = f.tick;
  }
  assert.deepEqual([moved - off, on - moved], [2, 1], "the minimap off two ticks before the move and on the tick after");
  assert.deepEqual([at(f), h.stage(f), varbit(f, COA), varbit(f, TILES_OFF)], [[3764, 4714, 0], 12, 14, 0]);
  const scarabs = [...h.core.World.getNpcs()].filter((npc) => npc?.getId() === SCARAB && npc.getOwner() === f.player);
  assert.equal(scarabs.length, 18);
  const other = await descend(t);
  assert.notEqual(area(other), area(f));
  assert.notDeepEqual(grid(other), grid(f), "each player has their own pattern");
});

test("a step: the walk with the click, the tiles a tick later, no two steps within three ticks", async (t) => {
  const f = await descend(t);
  const way = route(f), hp = f.player.getHitpoints();
  f.player.moveTo(real(f, 3749, way[0][1]));
  h.ticks(f, 2);
  const before = grid(f);
  assert.ok(before.every(([, up]) => !up));
  const colour = await clickTile(f, ...way[0]);
  while (at(f)[0] !== 3748) h.tick(f);
  const stepped = f.tick;
  assert.ok(grid(f).every(([, up]) => !up), "nothing moves on the step's own tick");
  h.tick(f);
  const raised = RAISES[colour], count = before.filter(([name]) => name === raised).length;
  assert.ok(grid(f).every(([name, up], index) => name === before[index][0] && up === (name === raised)));
  const heard = f.sent.filter((s) => s.name === "sendAreaSound");
  assert.equal(heard.length, count);
  assert.ok(heard.every((s) => s.tick === stepped + 1 && [7774, 7776, 7838].includes(s.args[0]) && s.args[6] === 4));
  assert.deepEqual(f.messages.map((message) => message.text).filter((text) => /impassable/.test(text)),
    [`@mes_hl_mag@Stepping to a ${colour} tile causes ${raised} tiles to become impassable.`]);
  await clickTile(f, ...way[1]);
  while (String(at(f)) !== String([...way[1], 0])) { h.tick(f); assert.ok(f.tick < stepped + 10); }
  assert.ok(f.tick - stepped >= 3, `${f.tick - stepped} ticks apart`);
  h.ticks(f, 3);
  assert.equal(f.player.getHitpoints(), hp, "its own pair is safe");
});

test("the whole floor by clicks, the lever, and the copy without tiles", async (t) => {
  const f = await descend(t);
  const hp = f.player.getHitpoints();
  await cross(f);
  assert.equal(at(f)[0], 3737);
  assert.equal(f.player.getHitpoints(), hp);
  assert.equal(new Set(f.messages.map((message) => message.text).filter((text) => /impassable/.test(text))).size,
    f.messages.filter((message) => /impassable/.test(message.text)).length, "each colour is told once");

  const lever = real(f, 3735, 4719);
  f.player.moveTo(real(f, 3735, 4718));
  h.ticks(f, 2);
  f.sent.length = f.animations.length = f.said.length = 0;
  await f.connection.dispatch([{ type: "object_option", id: LEVER, x: lever.getX(), y: lever.getY(), clickType: 1 }]);
  const seen = {};
  for (let i = 0; i < 16; i++) {
    h.tick(f);
    if (varbit(f, MINIMAP) === 2) seen.dark ??= f.tick;
    if (varbit(f, TILES_OFF) === 1) seen.off ??= f.tick;
    if (!area(f)) seen.moved ??= f.tick;
    if (seen.moved && varbit(f, MINIMAP) === 0) seen.light ??= f.tick;
  }
  const pulled = f.animations.find((animation) => animation.id === 798).tick;
  const shaken = f.sent.filter((s) => s.name === "sendCameraShake");
  assert.deepEqual([seen.dark, seen.off, seen.moved, seen.light].map((tick) => tick - pulled), [0, 1, 3, 5]);
  assert.deepEqual(shaken.map((s) => [s.tick - pulled, ...s.args]), [0, 1, 2].map((axis) => [1, axis, 4, 0, 0]));
  assert.equal(f.sent.find((s) => s.name === "sendCameraReset").tick - pulled, 4);
  assert.deepEqual([at(f), h.stage(f), varbit(f, COA)], [[3863, 4719, 0], 12, 14]);
  assert.equal(h.shown(f)?.text, "You pull the lever and hear a rumbling coming from the floor grid.");
  await h.continueLine(f);
  assert.equal(h.shown(f), null);

  f.player.moveTo(new h.core.Location(3892, 4714, 0));
  h.ticks(f, 2);
  await h.clickObject(f, UP, [3893, 4713]);
  assert.deepEqual(at(f), [3861, 4595, 0]);
  await h.clickObject(f, DOWN, [3858, 4595]);
  assert.deepEqual([at(f), area(f) ?? null], [[3892, 4714, 0], null], "the stairs lead to the second copy from now on");
});

test("another colour's tile hurts, a raised one can't be stepped on, and nor can one further off", async (t) => {
  // The first pair of neighbours along the edge, walkable one after the other, of two pairs of colours. About one pattern in
  // 22 has none, so another copy is tried then.
  let f, found = -1;
  for (let visit = 0; visit < 20 && found < 0; visit++) {
    f = await descend(t);
    const colours = grid(f).map(([colour]) => colour);
    found = Array.from({ length: 12 }, (_, y) => [colours[y * 12 + 11], colours[y * 12 + 10]])
      .findIndex(([from, to]) => !PAIRS.find((pair) => pair.includes(from)).includes(to) && RAISES[from] !== to);
  }
  assert.ok(found >= 0, "a pattern with such neighbours on its edge");
  // The tile can hurt for all of a new player's 10.
  f.player.getSkillManager().setMaxLevel(h.core.Skill.HITPOINTS, 99).setCurrentLevel(h.core.Skill.HITPOINTS, 99);
  f.player.moveTo(real(f, 3749, 4709 + found));
  h.ticks(f, 2);
  const hp = f.player.getHitpoints();
  await clickTile(f, 3748, 4709 + found);
  h.ticks(f, 4);
  assert.equal(f.player.getHitpoints(), hp, "the first tile is safe");
  await clickTile(f, 3747, 4709 + found);
  h.ticks(f, 6);
  assert.equal(at(f)[0], 3747);
  f.player.getCombat().getHitQueue().process?.(f.player);
  const lost = hp - f.player.getHitpoints();
  assert.ok(lost >= puzzle.DAMAGE[0] && lost <= puzzle.DAMAGE[1], `lost ${lost}`);

  const far = [3740, 4709 + found], here = at(f);
  await clickTile(f, ...far);
  h.ticks(f, 6);
  assert.deepEqual(at(f), here);
});

test("a visit starts a new pattern, and the stairs up end the copy", async (t) => {
  const f = await descend(t);
  const first = grid(f), copy = area(f);
  const stairs = real(f, 3765, 4713);
  await f.connection.dispatch([{ type: "object_option", id: UP, x: stairs.getX(), y: stairs.getY(), clickType: 1 }]);
  h.ticks(f, 14);
  assert.deepEqual([at(f), area(f) ?? null, copy.isDestroyed(), varbit(f, MINIMAP)], [[3861, 4595, 0], null, true, 0]);
  assert.equal([...h.core.World.getNpcs()].filter((npc) => npc?.getId() === SCARAB && npc.getOwner() === f.player).length, 0);
  await h.clickObject(f, DOWN, [3858, 4595]);
  h.ticks(f, 4);
  assert.notDeepEqual(grid(f), first);
});

test("a logout in the copy, also in the middle of a step, is saved at the top of the stairs", async (t) => {
  for (const stepping of [false, true]) {
    const f = await descend(t);
    const copy = area(f);
    if (stepping) {
      const [first] = route(f);
      f.player.moveTo(real(f, 3749, first[1]));
      h.ticks(f, 2);
      await clickTile(f, ...first);
    }
    f.player.onLogout();
    assert.deepEqual([at(f), copy.isDestroyed(), varbit(f, TILES_OFF)], [[3861, 4595, 0], true, 0]);
  }
});

test("a teleport and a death leave the copy and its scarabs behind; a server stop comes back to the stairs", async (t) => {
  const f = await descend(t);
  const copy = area(f);
  const grave = { player: f.player, tile: null };
  h.PM.emitCustomEvent("gravestones:grave-location", grave);
  assert.deepEqual(grave.tile, { x: 3861, y: 4595, z: 0 });
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 3);
  assert.deepEqual([at(f), copy.isDestroyed()], [[3222, 3218, 0], true]);
  assert.equal([...h.core.World.getNpcs()].filter((npc) => npc?.getId() === SCARAB && npc.getOwner() === f.player).length, 0);
  assert.equal(f.player.getAttribute("curse-of-arrav:floor-puzzle-exit") ?? null, null);

  const stopped = actor(t, 12, [3300, 3300, 0], { attributes: { "curse-of-arrav:floor-puzzle-exit": [3861, 4595, 0] } });
  h.PM.emitPlayerLogin({ player: stopped.player, username: stopped.player.getUsername() });
  assert.deepEqual(at(stopped), [3861, 4595, 0]);
});

test("old saves and finished players go straight to the copy without tiles; its scarabs are everyone's", async (t) => {
  for (const [stage, attributes] of [[12, { "quest.curse_of_arrav.bits": 1 << 9 }], [58, {}]]) {
    const f = actor(t, stage, [3861, 4595, 0], { attributes });
    await h.clickObject(f, DOWN, [3858, 4595]);
    assert.deepEqual([at(f), area(f) ?? null], [[3892, 4714, 0], null], `stage ${stage}`);
  }
  const shared = [...h.core.World.getNpcs()].filter((npc) => npc?.getId() === SCARAB && !npc.getOwner()
    && npc.getLocation().getX() >= 3847 && npc.getLocation().getX() <= 3898);
  assert.equal(shared.length, 18);
});

test("the recipe mural moves 11479 from 14 to 16, with or without the jar", async (t) => {
  for (const [stage, jar] of [[12, []], [14, [30312]]]) {
    const f = actor(t, stage, [3852, 4688, 0], { items: jar, attributes: { "quest.curse_of_arrav.bits": 1 << 9 } });
    assert.equal(varbit(f, COA), 14);
    await h.converse(f, () => h.clickObject(f, 55790, [3852, 4687]));
    assert.deepEqual([varbit(f, COA), h.stage(f)], [16, stage]);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.equal(varbit(f, COA), 16);
  }
});
