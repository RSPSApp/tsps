// From server/: node --test tests/cooks-assistant-gathering-capture.test.cjs (after yarn build).
// Cook's Assistant's ingredients against live OSRS: RSProx recording 1718 (revision 227, a Leagues V world) before the
// quest was handed in. Window 1 (ticks 1986-2005) picks wheat twice in the field north of Lumbridge; window 2 (ticks
// 2132-2216) climbs the windmill at Mill Lane, fills the hopper and pulls the lever twice, climbs down, empties the
// flour bin into two pots and milks the dairy cow. Between them the player searched a haystack and earned Leagues tasks,
// which are not replayed. fixtures/captures/cooks-assistant-1718-gathering.json holds the recorded clicks, the player's
// tile each tick and what the server sent; this starts the player on the recorded tile, plays the same clicks on the
// same ticks and diffs the two, walking included.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { recorder, normalise, diff, describe, worldTick } = require("./capture-diff.cjs");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
const capture = require("./fixtures/captures/cooks-assistant-1718-gathering.json");

// A click this close to a tick's flush was read the tick after. The cut-off moves with how long the server's tick took
// (cooks-assistant-capture.test.cjs): here the second pot's click, 68 ms before the flush (t52), was answered at t53,
// and the first hopper click, 157 ms before (t22), on its own tick.
const LATE_MS = 100;
// FLOUR (203) holds mill_flour (bits 0-4); MILLCHECK_MULTI (695) holds the bin's full/empty bit (5325) among others.
// Live sends the varps, this server the varbits: every varbit on them is compared.
const WATCHED_VARPS = [203, 695];
let varbitsOf, watchedVarbits;

before(async () => {
  h.key = "cooks_assistant";
  await h.setup([[3166, 3306]]);
  varbitsOf = {};
  for (let id = 0; id < 20000; id++) {
    const bit = CacheDefinitions.getVarbit(id);
    if (bit && WATCHED_VARPS.includes(bit.baseVar)) (varbitsOf[bit.baseVar] ??= []).push({ id, lo: bit.startBit, hi: bit.endBit });
  }
  watchedVarbits = Object.values(varbitsOf).flat().map((b) => b.id);
});
after(() => h.teardown());

// The world as it was: gates other players had opened (and trees they had felled) when each window began.
const layerOf = (shape) => (shape <= 3 ? 0 : shape <= 8 ? 1 : shape === 22 ? 3 : 2);
const replaced = new Map(); // tile and layer -> the map's own loc there (null for none), to put back
function objectAt(x, z, level, layer) {
  return MapObjects.getObjectsAt(new h.core.Location(x, z, level), null).find((o) => layerOf(o.getType()) === layer) ?? null;
}
function setLoc(x, z, level, layer, object) {
  const key = [x, z, level, layer].join(",");
  const current = objectAt(x, z, level, layer);
  if (!replaced.has(key)) replaced.set(key, current);
  if (current) ObjectManager.deregister(current, true);
  if (object) ObjectManager.register(object, true);
}
function worldAsRecorded(changes) {
  for (const [key, original] of replaced) setLoc(...key.split(",").map(Number), original);
  replaced.clear();
  for (const { x, z, level, loc, shape, rot } of changes) {
    setLoc(x, z, level, layerOf(shape), loc === null ? null : new GameObject(loc, new h.core.Location(x, z, level), shape, rot, null));
  }
}

const packet = (a) => a.type === "walk"
  ? { type: "move", worldX: a.x, worldY: a.z, modifierFlags: 0 }
  : { type: "object_option", id: a.loc, x: a.x, y: a.z, clickType: a.op };

/** Plays each window's clicks from its recorded first tile and returns both sides as events, window by window. */
async function replay(t) {
  const first = capture.windows[0];
  const f = h.actor(t, { done: [], at: first.from });
  for (let i = 0; i < 10 && f.player.busy(); i++) worldTick(h, f); // a fresh login is busy for a tick
  let start = 0;
  const rec = recorder(f.player, { now: () => f.tick - start, varbits: watchedVarbits, tiles: true });
  const out = [];
  for (const w of capture.windows) {
    const inventory = f.player.getInventory();
    inventory.resetItems();
    for (const [id, count] of Object.entries(w.inventory)) for (let i = 0; i < count; i++) inventory.add(new h.core.Item(Number(id), 1), false);
    inventory.refreshItems();
    worldAsRecorded(w.locsAtStart);
    f.player.moveTo(new h.core.Location(...w.from));
    worldTick(h, f);
    start = f.tick + 1;
    const from = rec.ops.length;
    const before = { varbits: Object.fromEntries(watchedVarbits.map((id) => [id, f.player.getPacketSender().getVarbit(id)])) };
    rec.settle();
    rec.ops.length = from; // the setup tick's own changes are not part of the window
    const clicks = w.actions.map((a) => ({ ...a, t: a.t + (a.msBeforeFlush < LATE_MS ? 1 : 0) }));
    for (let tick = 0; tick <= w.ticks[1] - w.ticks[0]; tick++) {
      const batch = clicks.filter((a) => a.t === tick).map(packet);
      if (batch.length) await f.connection.dispatch(batch);
      worldTick(h, f);
      rec.settle();
    }
    const clicked = new Set(w.actions.filter((a) => a.type === "loc").map((a) => `${a.x},${a.z}`));
    const ours = rec.ops.slice(from).filter((op) => !op.op.startsWith("loc_") || clicked.has(`${op.x},${op.z}`));
    const live = normalise(w.ops, { varbitsOf, varpsBefore: w.varpsBefore });
    const mine = normalise(ours, { varbitsOf, varbitsBefore: before.varbits });
    out.push({ ticks: w.ticks, live, mine, differences: diff(live, mine) });
  }
  if (process.env.CAPTURE_DIFF_DUMP) require("node:fs").writeFileSync(process.env.CAPTURE_DIFF_DUMP, JSON.stringify(out, null, 1));
  return out;
}

test("the recording's own events are what the docs say live does", () => {
  const [field, mill] = capture.windows.map((w) => normalise(w.ops, { varbitsOf, varpsBefore: w.varpsBefore }));
  const picks = field.filter((e) => e.kind === "message").map((e) => [e.t, e.text]);
  assert.deepEqual(picks, [[8, "You pick some grain."], [17, "You pick some grain."]]);
  // The same wheat (3161, 3292) was picked twice and never removed.
  assert.equal(field.filter((e) => e.kind.startsWith("loc_")).length, 0);
  assert.deepEqual(mill.filter((e) => e.kind === "varbit").map((e) => [e.t, e.id, e.value]), [
    [29, 5325, 1], [30, 4920, 1], [40, 4920, 2], [51, 4920, 1], [53, 4920, 0], [53, 5325, 0],
  ]);
  assert.deepEqual(mill.filter((e) => e.kind === "inv").map((e) => [e.t, e.obj, e.delta]), [
    [24, 1947, -1], [34, 1947, -1], [51, 1931, -1], [51, 1933, 1], [53, 1931, -1], [53, 1933, 1], [79, 1925, -1], [79, 1927, 1],
  ]);
});

// Differences from live that are understood, by cause: one line per difference, each explaining exactly one. Anything
// else fails the test, and so does a line that no longer happens (update the list). `t` is the window's tick of a
// missing, extra or changed event; a moved event gives the ticks live and this server sent it on. Where a normal world
// was checked, the recording is cited: 1718 is a Leagues V world.
const tick = (event, live, ours) => ({ type: "tick", event, live, ours });
const missing = (event, t) => ({ type: "missing", event, t });
const extra = (event, t) => ({ type: "extra", event, t });
const typeOf = (event, t, live, ours) => ({ type: "field", event, t, field: "type", live, ours });
const GRAIN = "message:You pick some grain.";
const HOPPER = "message:You put the grain in the hopper. You should now pull the lever nearby to operate the hopper.";
const CONTROLS = "message:You operate the hopper. The grain slides down the chute.";
const BIN = "loc_add:3166,3306,0";
const KNOWN = [
  {
    window: 1986,
    why: "Wheat, the walk: live steps onto the wheat's own tile and the grain comes the tick after that step (beside it at"
      + " t5, a tick's pause, onto it at t7, grain at t8). A normal world does the same: rsprox 3181 (rev 232, world 367)"
      + " clicks at 1623, is beside the wheat at 1624, onto it at 1626 and has the grain at 1627. This server picks from"
      + " beside it, a tick sooner.",
    diffs: [missing("tile:3161,3292,0", 7), tick("inv:1947", 8, 7), tick("sound:2581", 8, 7), tick(GRAIN, 8, 7)],
  },
  {
    window: 1986,
    why: "Wheat, depletion: the recording's Leagues behaviour, not a gap here. On a normal world live removes the wheat on"
      + " the pick, as this server does (pickables.json): rsprox 3181 deletes (3161, 3292) at 1627, and each of the next"
      + " four wheats it picks. 1718, a Leagues V world, picked this wheat twice and never removed it (rsprox 75, also"
      + " Leagues V, one wheat eight times), so here the wheat goes at t7 and the second pick finds none.",
    diffs: [extra("loc_del:3161,3292,0", 7), missing("inv:1947", 17), missing("sound:2581", 17), missing(GRAIN, 17)],
  },
  {
    window: 2132,
    why: "Hopper: live takes the grain on the op tick, then two ticks later sends the message with sound 2576, and the"
      + " player is held until then (the walk to the controls starts a tick later). A normal world does the same (rsprox"
      + " 3181: arrival at 1797, message and sound at 1800). This server sends the message at once and plays no sound.",
    diffs: [
      missing("sound:2576", 26), tick(HOPPER, 26, 24),
      missing("sound:2576", 36), tick(HOPPER, 36, 34), tick("tile:3165,3307,2", 37, 36), tick("tile:3165,3305,2", 38, 37),
    ],
  },
  {
    window: 2132,
    why: "Hopper controls: live plays sounds 2400, 2579 and 2400 and sends the message as a spam line (type 105), as on a"
      + " normal world (rsprox 3181 ticks 1961, 2225 and 5342). After a walk to the controls, as here, live sets the bin's"
      + " full bit (varbit 5325) on the op tick and sends the flour count, sounds and message a tick later; clicked from"
      + " beside them, all of it comes on the click tick (3181 ticks 1961 and 5342). This server sends it all on the op"
      + " tick, without the sounds, as an ordinary game message. The second pull is two ticks off: the hopper above.",
    diffs: [
      tick("varbit:4920", 30, 29), tick(CONTROLS, 30, 29), typeOf(CONTROLS, 30, 105, 0),
      missing("sound:2400", 30), missing("sound:2400", 30), missing("sound:2579", 30),
      tick("varbit:4920", 40, 38), tick(CONTROLS, 40, 38), typeOf(CONTROLS, 40, 105, 0),
      missing("sound:2400", 40), missing("sound:2400", 40), missing("sound:2579", 40),
    ],
  },
  {
    window: 2132,
    why: "Flour bin: live plays sound 2584 with each pot and sends both messages as spam lines (type 105), as on a normal"
      + " world (rsprox 3181 ticks 3351 and 3419). Live sends no loc for the bin: the client shows it full or empty from"
      + " varbit 5325 itself. This server re-sends the bin as the loc that varbit resolves to (Windmill.plugin.js"
      + " refreshBinObject), after each pull and each pot.",
    diffs: [
      missing("sound:2584", 51), typeOf("message:You fill a pot with flour from the bin.", 51, 105, 0),
      missing("sound:2584", 53), typeOf("message:You fill a pot with the last of the flour in the bin.", 53, 105, 0),
      extra(BIN, 29), extra(BIN, 38), extra(BIN, 51), extra(BIN, 53),
    ],
  },
  {
    window: 2132,
    why: "Dairy cow: live fills the bucket two ticks after the op (arrival t76, op t77, milk t79) with sound 372, as on a"
      + " normal world (rsprox 3179, rev 232, world 367: arrival at 11608, milk at 11611; a second bucket followed 8"
      + " ticks later without a click). This server waits 7 ticks for every bucket (6 with the cowbell amulet,"
      + " DairyCow.plugin.js) and plays no sound.",
    diffs: [tick("inv:1925", 79, 84), tick("inv:1927", 79, 84), tick("message:You milk the cow.", 79, 84), missing("sound:372", 79)],
  },
];
const knownDiffs = KNOWN.flatMap((group) => group.diffs.map((k) => ({ ...k, window: group.window })));
const tickOf = (d) => (d.type === "missing" ? d.live.t : d.type === "extra" ? d.ours.t : d.t);
const matches = (k, d) => k.window === d.window && k.type === d.type && k.event === d.event && (
  d.type === "missing" || d.type === "extra" ? k.t === tickOf(d)
    : d.type === "field" ? k.t === d.t && k.field === d.field && k.live === d.live && k.ours === d.ours
      : k.live === d.live && k.ours === d.ours);
/** Pairs each difference with an unused KNOWN line: what is left on either side is unexplained, or gone. */
function explain(differences) {
  const used = new Set();
  const unexplained = differences.filter((d) => {
    const i = knownDiffs.findIndex((k, j) => !used.has(j) && matches(k, d));
    if (i >= 0) used.add(i);
    return i < 0;
  });
  return { unexplained, gone: knownDiffs.filter((_, j) => !used.has(j)) };
}

test("picking wheat, milling flour and milking the cow play as recording 1718 shows, tick for tick", async (t) => {
  const windows = await replay(t);
  for (const w of windows) {
    assert.ok(w.live.length >= 12, `only ${w.live.length} events to compare in ${w.ticks}`);
  }
  const differences = windows.flatMap((w) => w.differences.map((d) => ({ ...d, window: w.ticks[0] })));
  const { unexplained, gone } = explain(differences);
  assert.deepEqual(unexplained.map((d) => `${d.window}: ${describe(d)}`), [], "differences from live not in KNOWN");
  assert.deepEqual(gone.map((k) => `${k.window}: ${k.type} ${k.event} ${k.t ?? `live ${k.live}, ours ${k.ours}`}`), [], "KNOWN lists a difference that is gone");
});
