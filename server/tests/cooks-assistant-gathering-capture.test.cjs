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
const GRAIN = "message:You pick some grain.";
const KNOWN = [
  {
    window: 1986,
    why: "Wheat, depletion: the recording's Leagues behaviour, not a gap here. On a normal world live removes the wheat on"
      + " the pick, as this server does (pickables.json): rsprox 3181 deletes (3161, 3292) at 1627, and each of the next"
      + " four wheats it picks. 1718, a Leagues V world, picked this wheat twice and never removed it (rsprox 75, also"
      + " Leagues V, one wheat eight times), so here the wheat goes at t8 and the second pick finds none.",
    diffs: [extra("loc_del:3161,3292,0", 8), missing("inv:1947", 17), missing("sound:2581", 17), missing(GRAIN, 17)],
  },
  {
    window: 2132,
    why: "Hopper controls, pulled loc: 1718 (Leagues V, rev 227) sends seq 3571 but no loc. Every normal-world recording"
      + " swaps the controls to inactivehopperlevers (24967) on the pull and back to 24964 two ticks later, as this server"
      + " does: rsprox 3181 (rev 232, world 367) at 1961/1963 and 2225/2227, 911347 (rev 240) at 630/632.",
    diffs: [extra("loc_add:3166,3305,2", 30), extra("loc_add:3166,3305,2", 32), extra("loc_add:3166,3305,2", 40), extra("loc_add:3166,3305,2", 42)],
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

// The cow itself. Live fills the bucket two ticks after the op (above; also rsprox 3179, rev 232, world 367) and goes on to
// the next one 8 ticks later without a click (3179 ticks 11611 and 11619; 90, a Leagues V world, ticks 8593 and 8601).
// Wiki (Bucket of milk): "Left-clicking a dairy cow [...] is 3 ticks, using a bucket is 4 ticks. Auto-milking after either of
// those two methods is 8 ticks." The cowbell amulet's 6 ticks instead of 7 are the bottomless milk bucket's; no recording
// shows it with empty buckets, so they keep their 8.
const COW = capture.windows[1].actions.findLast((a) => a.type === "loc");
const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
// Where the recording's player clicked the cow from.
const MILK_FROM = [capture.windows[1].actions.at(-2).x, capture.windows[1].actions.at(-2).z, 0];
const MILK_SOUND = 372, MILKING = 2305;

function milker(t, items, amulet = null) {
  const f = h.actor(t, { done: [], items, at: MILK_FROM });
  if (amulet) f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(amulet, 1));
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  h.ticks(f, 2);
  return f;
}
const milk = (f) => f.connection.dispatch([{ type: "object_option", id: COW.loc, x: COW.x, y: COW.z, clickType: COW.op }]);
const amount = (f, id) => f.player.getInventory().getAmount(id);
/** Walks to the cow and milks: the Milk op runs the tick after the arrival (1718 ticks 2208-2209). */
function milkFor(f, ticks) {
  for (let i = 0, at = f.player.getLocation(); i < ticks; i++) {
    worldTick(h, f);
    if (!f.player.getLocation().equals(at)) f.op = f.tick + 1;
    at = f.player.getLocation().clone();
  }
}
/** The ticks buckets filled on, counted from the op; the milking animation plays on those ticks (3179 tick 11866, 1718 tick 2211). */
const fills = (f) => {
  const ticks = f.messages.filter((m) => m.text === "You milk the cow.").map((m) => m.tick - f.op);
  assert.deepEqual(f.animations.filter((a) => a.id === MILKING).map((a) => a.tick - f.op), ticks);
  return ticks;
};
const sounds = (f) => f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === MILK_SOUND).length;

test("one click fills every bucket: after 2 ticks, then every 8, with or without a cowbell amulet", async (t) => {
  for (const [amulet, expected] of [[null, [2, 10, 18]], [I.COWBELL_AMULET, [2, 10, 18]], [I.COWBELL_AMULET_2, [2, 10, 18]]]) {
    const f = milker(t, [I.BUCKET, I.BUCKET, I.BUCKET], amulet);
    await milk(f);
    milkFor(f, 30);
    assert.deepEqual(fills(f), expected);
    assert.equal(sounds(f), 3);
    assert.deepEqual([amount(f, I.BUCKET), amount(f, I.BUCKET_OF_MILK)], [0, 3]);
  }
});

test("a bucket used on the cow takes a tick more for the first", async (t) => {
  const f = milker(t, [I.BUCKET, I.BUCKET]);
  await f.connection.dispatch([{ type: "inventory_use_on", slot: 0, itemId: I.BUCKET, target: { kind: "loc", id: COW.loc, x: COW.x, y: COW.z } }]);
  milkFor(f, 25);
  assert.deepEqual(fills(f), [3, 11]);
});

/** A click on a widget of the interface, as the client sends it. */
const widget = (f, widgetId, buttonNum) => f.connection.dispatch([{ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, slot: -1, buttonNum }]);
/** The worn cowbell amulet's option on the worn equipment tab: op 1 is Remove, the cache's own options (params 451+) follow. */
function wornAmulet(f, option) {
  const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
  const WORN_TAB = 387, FIRST_OPTION = 451;
  const child = [...Array(64).keys()].find((id) => EquipPacketListener.resolveEquipmentSlot(WORN_TAB, id) === h.core.Equipment.AMULET_SLOT);
  const params = CacheDefinitions.getItem(I.COWBELL_AMULET_2).params;
  const op = [...Array(8).keys()].find((i) => params.get(FIRST_OPTION + i) === option);
  assert.ok(op >= 0, `worn option ${option}`);
  return widget(f, (WORN_TAB << 16) | child, op + 2);
}
/** A player with two empty buckets, a pot and a charged cowbell amulet on, one bucket filled and the next due in `left` ticks. */
async function midMilking(t, left, extra = []) {
  const f = milker(t, [I.BUCKET, I.BUCKET, I.POT, ...extra], I.COWBELL_AMULET_2);
  f.player.getEquipment().getItems()[h.core.Equipment.AMULET_SLOT].setMetaValue("cowbell-amulet:charges", 5);
  await milk(f);
  for (let i = 0; i < 12 && !amount(f, I.BUCKET_OF_MILK); i++) worldTick(h, f);
  assert.equal(amount(f, I.BUCKET_OF_MILK), 1);
  for (let i = 0; i < 8 - left; i++) worldTick(h, f);
  return f;
}
const worldTicks = (f, count) => { for (let i = 0; i < count; i++) worldTick(h, f); };
const milked = (f) => [f.messages.filter((m) => m.text === "You milk the cow.").length, f.animations.filter((a) => a.id === MILKING).length];
/** Left alone, the second bucket does fill: without this the tests below would pass where nothing goes on. */
async function fillsWhenLeftAlone(t) {
  const f = await midMilking(t, 2);
  worldTicks(f, 2);
  assert.deepEqual(milked(f), [2, 2], "left alone");
}
const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];

test("walking away, an inventory action, a logout, a death, a move or an attack ends the milking", async (t) => {
  const stops = {
    nothing: () => {}, // left alone, the second bucket fills
    walk: (f) => f.connection.dispatch([{ type: "move", worldX: f.player.getLocation().getX() + 2, worldY: f.player.getLocation().getY(), modifierFlags: 0 }]),
    "inventory action": (f) => f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot: f.player.getInventory().getSlotForItemId(I.POT), itemId: I.POT, option: "Drop", optionIndex: 5 }]),
    logout: (f) => h.core.World.getPlayers().remove(f.player),
    death: (f) => f.player.setHitpoints(0),
    // Moved off the tile and back before the next bucket is due.
    moved: (f) => {
      const from = f.player.getLocation().clone();
      f.player.moveTo(new h.core.Location(from.getX(), from.getY() - 3, 0));
      worldTick(h, f);
      f.player.moveTo(from);
    },
    attack: (f) => {
      const goblin = h.spawn(f, 3029, [MILK_FROM[0], MILK_FROM[1] - 1, 0]);
      return f.connection.dispatch([{ type: "npc_option", index: goblin.getIndex(), clickType: 2 }]);
    },
  };
  for (const [name, stop] of Object.entries(stops)) {
    const f = await midMilking(t, 5);
    await stop(f);
    if (name === "logout") h.ticks(f, 20); // no longer in the world: only its tasks could still run
    else worldTicks(f, 20);
    assert.deepEqual(milked(f), name === "nothing" ? [2, 2] : [1, 1], name);
    if (name === "inventory action") assert.equal(amount(f, I.POT), 0, "the pot was dropped");
  }
});

test("a teleport ends the milking: no bucket fills during the cast", async (t) => {
  await fillsWhenLeftAlone(t);
  const teleports = {
    "Lumbridge Teleport": (f) => widget(f, CacheDefinitions.getSpellByName("Lumbridge Teleport").widgetId, 1),
    "cowbell amulet": (f) => wornAmulet(f, "Teleport"),
  };
  for (const [name, teleport] of Object.entries(teleports)) {
    const f = await midMilking(t, 2, [I.LAW_RUNE, I.AIR_RUNE, I.AIR_RUNE, I.AIR_RUNE, I.EARTH_RUNE]);
    f.player.getSkillManager().setMaxLevels(h.core.Skill.MAGIC, 99);
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.MAGIC, 99, false);
    const from = tile(f);
    await teleport(f);
    worldTicks(f, 2);
    assert.equal(f.player.isTeleportingReturn(), true, `${name}: still casting when the bucket was due`);
    assert.deepEqual(tile(f), from);
    assert.deepEqual(milked(f), [1, 1], name);
    worldTicks(f, 15);
    assert.notDeepEqual(tile(f), from, `${name}: landed`);
    assert.deepEqual([amount(f, I.BUCKET), amount(f, I.BUCKET_OF_MILK)], [1, 1], name);
  }
});

test("a dialogue ends the milking, even one closed before the next bucket is due", async (t) => {
  await fillsWhenLeftAlone(t);
  for (const close of [false, true]) {
    const f = await midMilking(t, 5);
    await wornAmulet(f, "Ring");
    worldTicks(f, 2);
    assert.equal(h.shown(f)?.text, "You ring the bell.");
    if (close) {
      await h.continueLine(f);
      assert.equal(f.player.hasBlockingInterface(), false, "closed");
    }
    worldTicks(f, 20);
    assert.deepEqual(milked(f), [1, 1], close ? "closed again" : "left open");
    assert.deepEqual([amount(f, I.BUCKET), amount(f, I.BUCKET_OF_MILK)], [1, 1]);
  }
});

test("clicking the cow every tick is never faster than the Wiki's 3 ticks a bucket", async (t) => {
  for (const every of [1, 2, 3, 4]) {
    const f = milker(t, [I.BUCKET, I.BUCKET, I.BUCKET, I.BUCKET]);
    for (let i = 0; i < 40; i++) {
      if (i % every === 0) await milk(f);
      h.tick(f);
    }
    const ticks = f.messages.filter((m) => m.text === "You milk the cow.").map((m) => m.tick);
    for (let i = 1; i < ticks.length; i++) assert.ok(ticks[i] - ticks[i - 1] >= 3, `a click every ${every}: ${ticks}`);
  }
});
