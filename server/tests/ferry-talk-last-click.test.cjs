// Run after `yarn build`: node --test tests/ferry-talk-last-click.test.cjs
// The last click of every ferryman's talk (ferries.json `steps`), as one on his travel option: real plugins, players,
// ferrymen on their own tiles, and the talk's own step from the dialogue data behind a line to click through.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const Common = require("../plugins/world/ferries/Common.Ferries");
const PAGES = require("../data/definitions/npc-dialogues.json");

const UNREACHED = "I can't reach that!";
/** Each step's ferryman: his id and tile. */
const FERRYMEN = {
  b8yDey: [1165, [3045, 3236, 0]], lbXVJH: [1169, [2835, 3336, 0]],
  XkS9kZ: [1770, [3041, 3202, 0]], fFywLl: [1769, [2659, 2676, 0]],
  WXJllC: [8632, [3054, 3245, 0]], V_I15C: [7471, [3053, 3245, 0]], "2k5_hi": [7471, [1825, 3691, 0]],
  fR2FKv: [11125, [1826, 3691, 0]], lMeKBi: [11126, [3053, 3245, 0]], nCPA0F: [11126, [3053, 3245, 0]],
  uqNLqh: [6535, [2621, 3683, 0]], "vb-jLW": [6535, [2621, 3683, 0]], dYxrnC: [10407, [2544, 3761, 0]], xmoy5v: [10407, [2544, 3761, 0]],
  Zy03Vt: [3854, [2620, 3693, 0]], "-xhx3k": [7504, [2640, 3697, 0]], "3t1x0a": [7505, [2278, 4034, 0]],
  bnhqb_: [6252, [2719, 3304, 0]], gLU2tl: [6241, [2782, 3276, 0]],
  "_-_3pR": [1900, [2644, 3709, 0]], itvaHf: [1900, [2644, 3709, 0]], fXfmZm: [1940, [2421, 3781, 0]], ynQW7s: [1940, [2421, 3781, 0]],
  "lU3-YR": [1883, [2644, 3710, 0]], y8Zfde: [1883, [2644, 3710, 0]], eYZMOo: [1882, [2311, 3781, 0]], BDz1Ek: [1882, [2311, 3781, 0]],
  Ol1SOm: [3936, [2629, 3693, 0]],
  JHL4rr: [14727, [1389, 3075, 0]], "Fj-emV": [14729, [1399, 3245, 0]], WjyUrt: [14727, [1389, 3075, 0]],
  OeCJGu: [13984, [1495, 2985, 0]], "225rCR": [13984, [1495, 2985, 0]], XhDB6R: [13985, [1442, 2977, 0]], XvYnfE: [13985, [1442, 2977, 0]],
  OoijAs: [7498, [3661, 3849, 0]], "0P4s9G": [8107, [3582, 3973, 0]],
  "95ddFK": [7767, [3362, 3446, 0]], OgUvos: [7767, [3362, 3446, 0]], p7Gj6N: [7768, [3362, 3451, 1]],
  Fo5wBH: [7820, [3723, 3785, 1]], "2yUuLs": [7820, [3723, 3785, 1]],
  R43aKV: [7819, [3363, 3454, 1]], uKHOcG: [7819, [3363, 3454, 1]], "B-Y2iJ": [7819, [3723, 3784, 1]], vZONeo: [7819, [3723, 3784, 1]],
  // The Aranei scouts, as spawned: multi-NPCs who show once the player has saved a scout (`traveller`).
  NoSsq9: [15751, [2577, 7818, 0]], rU1Wmd: [15753, [2655, 7817, 0]], _SRIkO: [15753, [2655, 7817, 0]],
  vjxSGn: [15238, [2018, 2667, 0]],
};
const steps = () => Object.keys(Common.data.steps);
const found = new Map();

before(async () => {
  h.key = "the_fremennik_isles";
  await h.setup([...new Set(Object.values(FERRYMEN).map(([, [x, y]]) => `${x},${y}`))].map((at) => at.split(",").map(Number)), { definitions: true });
  const look = (node, talk) => {
    if (!node || typeof node !== "object") return;
    if (node.id !== undefined && Object.hasOwn(Common.data.steps, node.id) && !found.has(node.id)) found.set(node.id, { step: node, talk });
    for (const child of Object.values(node)) look(child, talk);
  };
  for (const [page, record] of Object.entries(PAGES)) {
    for (const [variant, steps] of Object.entries(record.variants ?? {})) look(steps, { page, variant });
    look(record.steps, undefined);
  }
});
after(() => h.teardown());

const place = (mobile) => { const l = mobile.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const heard = (f, text) => f.messages.some((message) => message.text === text);

function routeOf(id, npc) {
  const step = Common.data.steps[id];
  return typeof step === "string" ? step : step.route ?? step.byNpc[Common.npcGameval(npc)];
}

/** A player whom every one of them takes: the Fremennik quests done and an Aranei scout saved. */
function traveller(t, at) {
  const f = h.actor(t, { at, stage: 340, done: ["fremennik_trials", "the_fremennik_isles"], items: [] });
  f.player.getPacketSender().sendVarbit(h.core.CacheDefinitions.getVarbitId("vampyrium_traversal_aranei_saved"), 1);
  return f;
}

/** Beside the ferryman, his talk open on the line before its travel step. */
async function lastLine(t, id, { npc: talker = true } = {}) {
  const [npcId, [x, y, z]] = FERRYMEN[id];
  const f = traveller(t, [x, y, z]);
  f.player.getInventory().adds(h.core.ItemIdentifiers.COINS, 5000);
  f.npc = h.spawn(f, npcId, [x, y, z]);
  f.npc.getMovementQueue().setBlockMovement(true);
  const beside = [[0, -1], [0, 1], [1, 0], [-1, 0]].find(([dx, dy]) => {
    f.player.moveTo(new h.core.Location(x + dx, y + dy, z));
    return !h.core.RegionManager.blocked(f.player.getLocation(), null) && h.core.PathFinder.reachedEntity(f.player, f.npc);
  });
  assert.ok(beside, `${id}: a tile beside the ferryman`);
  h.ticks(f, 2);
  f.start = place(f.player);
  h.PM.emitCustomEvent("npc-dialogue:start", { player: f.player, npc: talker ? f.npc : null, npcId, handled: false,
    variant: found.get(id).talk, select: () => [{ player: "Off we go." }, found.get(id).step] });
  assert.equal(h.shown(f)?.text, "Off we go.", id);
  f.messages.length = 0;
  f.to = Common.route(routeOf(id, f.npc)).to;
  return f;
}

async function click(f, ticks = 24) {
  await h.continueLine(f);
  for (let i = 0; i < ticks && String(place(f.player)) !== String(f.to); i++) h.tick(f);
}

test("every step has its ferryman and its place in the dialogue data", () => {
  assert.deepEqual(steps().filter((id) => !FERRYMEN[id] || !found.has(id)), []);
});

test("the last click beside the ferryman sails", async (t) => {
  for (const id of steps()) {
    const f = await lastLine(t, id);
    await click(f);
    assert.deepEqual(place(f.player), f.to, id);
  }
});

test("a ferryman who has stepped aside is walked up to, wherever a click on him gets there", async (t) => {
  for (const id of steps()) {
    let walked = false;
    for (const [dx, dy] of [[0, -2], [0, 2], [2, 0], [-2, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const f = await lastLine(t, id);
      const [x, y, z] = f.start;
      const tile = new h.core.Location(x + dx, y + dy, z);
      if (h.core.RegionManager.blocked(tile, null)) continue;
      f.npc.moveTo(tile);
      h.tick(f);
      assert.equal(h.core.PathFinder.reachedEntity(f.player, f.npc), false);
      const clicker = traveller(t, f.start);
      h.ticks(clicker, 3);
      let reached = false;
      clicker.player.getMovementQueue().walkToEntity(f.npc, () => { reached = true; });
      h.ticks(clicker, 12);
      if (!reached) continue;
      walked = true;
      await click(f, 36);
      assert.deepEqual(place(f.player), f.to, `${id}, aside to ${dx},${dy}`);
      assert.equal(heard(f, UNREACHED), false, id);
      break;
    }
    assert.ok(walked, `${id}: he can step aside`);
  }
});

test("a stunned or held player stays, fare and all; a frozen one beside him sails", async (t) => {
  const { TimerKey, ItemIdentifiers } = h.core;
  const states = {
    stunned: (f) => f.player.getTimers().registers(TimerKey.STUN, 50),
    held: (f) => f.player.getMovementQueue().setBlockMovement(true),
    frozen: (f) => f.player.getTimers().registers(TimerKey.FREEZE, 50),
  };
  for (const id of steps()) {
    for (const [name, set] of Object.entries(states)) {
      const f = await lastLine(t, id);
      set(f);
      await click(f, name === "frozen" ? 24 : 14);
      assert.deepEqual(place(f.player), name === "frozen" ? f.to : f.start, `${id}, ${name}`);
      if (name === "frozen") continue;
      assert.equal(Common.travelling(f.player), false);
      assert.equal(h.shown(f), null, "the talk is over");
      assert.equal(f.player.getInventory().getAmount(ItemIdentifiers.COINS), 5000);
      assert.equal(heard(f, "You're stunned!"), name === "stunned", id);
    }
  }
});

test("a player moved away, or whose ferryman has gone, stays", async (t) => {
  for (const id of steps()) {
    const away = await lastLine(t, id);
    const [x, y, z] = away.start;
    away.player.moveTo(new h.core.Location(x + 5, y, z));
    h.ticks(away, 2);
    await click(away, 14);
    assert.deepEqual(place(away.player), [x + 5, y, z], `${id}, moved away`);
    assert.ok(heard(away, UNREACHED), id);
    const gone = await lastLine(t, id);
    h.core.World.getNpcs().remove(gone.npc);
    gone.npc.setRegistered(false);
    await click(gone, 14);
    assert.deepEqual(place(gone.player), gone.start, `${id}, gone`);
    assert.equal(Common.travelling(gone.player), false);
  }
});

test("a step with nobody standing by sails from the tile the talk began on, and nowhere else", async (t) => {
  for (const id of steps()) {
    // The Sailor's one step takes its side from the Sailor asked.
    if (Common.data.steps[id].byNpc) continue;
    const f = await lastLine(t, id, { npc: false });
    await click(f);
    assert.deepEqual(place(f.player), f.to, id);
    const moved = await lastLine(t, id, { npc: false });
    moved.player.moveTo(new h.core.Location(f.start[0] + 5, f.start[1], f.start[2]));
    h.ticks(moved, 2);
    await click(moved, 14);
    assert.deepEqual(place(moved.player), [f.start[0] + 5, f.start[1], f.start[2]], `${id}, moved away`);
    assert.ok(heard(moved, UNREACHED), id);
    const held = await lastLine(t, id, { npc: false });
    held.player.getMovementQueue().setBlockMovement(true);
    await click(held, 14);
    assert.deepEqual(place(held.player), f.start, `${id}, held`);
  }
});

test("the monks search again at the last click, as Take-boat does", async (t) => {
  const f = await lastLine(t, "b8yDey");
  f.player.getInventory().adds(h.core.ItemIdentifiers.RUNE_SCIMITAR, 1);
  await click(f, 14);
  assert.deepEqual(place(f.player), f.start);
  assert.match(h.shown(f).text, /^NO WEAPONS OR ARMOUR/);
});
