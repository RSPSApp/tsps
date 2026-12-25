// Run after `yarn build`: node --test tests/depths-of-despair-capture.test.cjs
//
// The Depths of Despair against the two whole runs of it on rsprox.com, both on normal worlds, revision 243:
//   A d174517363d44f45a4cc72e23763a6b9, ticks 1568-2552; B 8d60194028b5415c94bb8c95f77d07ad, ticks 272-1278.
// Real Player, PlayerSession and ClientConnection, the real plugins, cache and map: talks, clicks and item uses are packets
// and each tick runs as World.process does. Ticks in the test names are the recordings'.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
require("./helpers/keeps-shooting-stars.cjs");
const Library = require("../plugins/world/ArceuusLibrary.plugin")._test;

const KEY = "the_depths_of_despair";
const S = { UNSTARTED: 0, STARTED: 1, OLIVIA: 2, GALANA: 3, READ: 4, ARTUR: 5, SNAKE: 6, ACCORD: 7, HOME: 8, COMPLETE: 9 };
const GALANA = 7902;
const V = { STAGE: 6027 };
const DROP_SOUND = 2739;

let I;
before(async () => {
  h.key = KEY;
  await h.setup([[1650, 3825], [1620, 3795], [1780, 3570], [1644, 3448], [1646, 9848], [1711, 9820], [1690, 9801], [1680, 9750]]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const stage = (f) => h.quest(KEY).getStage(f.player);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const count = (f, id) => f.player.getInventory().getAmount(id);
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const texts = (f) => f.messages.map((m) => String(m.text)).filter((text) => !text.startsWith("You have unlocked a new music track"));
const sounds = (f) => f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => c.args[0]);
const clear = (f) => { f.calls.length = 0; f.messages.length = 0; f.animations.length = 0; };
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);

function actor(t, { tile, stage: value = 0, items = [], attributes = {} }) {
  const f = h.actor(t, { at: tile, stage: value, done: ["client_of_kourend"], attributes });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 57);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.AGILITY, 57, false);
  for (const [id, amount] of items) f.player.getInventory().add(new h.core.Item(id, amount ?? 1), false);
  clear(f);
  return f;
}

async function itemOption(f, itemId, option) {
  await f.connection.dispatch([{ type: "inventory_action", slot: slotOf(f, itemId), itemId, widgetId: 149 << 16, option }]);
  h.tick(f);
}

// --- The library ---------------------------------------------------------------------------------------

/** The layouts the two recordings were made on: every shelf either player searched fits these and no other. */
const LAYOUT_A = { sequence: 0, zero: 129 }, LAYOUT_B = { sequence: 1, zero: 181 };
const DIARY = 13525; // Ricktor's Diary 7
const DATA = require("../plugins/world/data/arceuus-library.json");

/** Puts the library in a recorded layout, by giving resetArrangement its rolls until it starts there. */
function layOut({ sequence, zero }) {
  for (let slot = 0; slot < DATA.bookcases.length; slot++) {
    const rolls = [(sequence + 0.5) / DATA.sequences.length, (slot + 0.5) / DATA.bookcases.length, 0];
    if (Library.resetArrangement(() => rolls.shift() ?? 0).zero === zero) return;
  }
  assert.fail(`no layout starts on ${zero}`);
}

/** The bookcase at a tile, from a tile beside it. */
async function searchShelf(f, [x, y, z]) {
  const shelf = h.core.MapObjects.getObjectsAt(new h.core.Location(x, y, z), null).find((loc) => loc.getDefinition().getName() === "Bookshelf");
  assert.ok(shelf, `a bookshelf at ${x},${y},${z}`);
  await h.dispatch(f, { type: "object_option", id: shelf.getId(), x, y, clickType: 1 });
  for (let i = 0; i < 12 && !f.animations.length; i++) h.tick(f);
}

test("A t1831, B t524: Galana names the floor and bay the library keeps the Envoy in, in her words", async (t) => {
  for (const [layout, words] of [[LAYOUT_A, "Try the top floor, central area."], [LAYOUT_B, "Try the bottom floor, south western bay."]]) {
    layOut(layout);
    const f = actor(t, { tile: [1651, 3826, 0], stage: S.GALANA });
    const said = await h.converse(f, () => h.talk(f, h.spawn(f, GALANA, [1652, 3826, 0])));
    assert.deepEqual(said, ["PLAYER: Could you remind me where I can find that book on the Accord?", `Galana: ${words}`, "PLAYER: Thank you."]);
  }
});

test("A t1987, B t884: the Envoy is on that shelf, with its box, the tick after the search", async (t) => {
  for (const [layout, shelf, stand] of [[LAYOUT_A, [1632, 3800, 2], [1632, 3801, 2]], [LAYOUT_B, [1624, 3792, 0], [1624, 3791, 0]]]) {
    layOut(layout);
    const f = actor(t, { tile: stand, stage: S.GALANA });
    await searchShelf(f, shelf);
    assert.deepEqual(f.animations.map((a) => a.id), [832]);
    assert.equal(count(f, I.VARLAMORE_ENVOY), 0, "not yet");
    h.tick(f);
    assert.equal(count(f, I.VARLAMORE_ENVOY), 1);
    assert.equal(h.shown(f).text, "You find: <col=00007f>The Envoy to Varlamore, by Deryk Paulson.</col> You take a copy.");
    assert.equal(stage(f), S.GALANA, "finding it moves nothing");
  }
});

test("B t570-587: other shelves are empty a tick on, or give the book they hold, while the Envoy is sought", async (t) => {
  layOut(LAYOUT_B);
  const f = actor(t, { tile: [1618, 3800, 0], stage: S.GALANA });
  await searchShelf(f, [1619, 3801, 0]);
  assert.deepEqual(texts(f), [], "nothing said with the animation");
  h.tick(f);
  assert.deepEqual(texts(f), ["You don't find anything useful here."]);
  clear(f);
  await searchShelf(f, [1618, 3801, 0]);
  h.tick(f);
  assert.equal(count(f, DIARY), 1);
  assert.equal(h.shown(f).text, "You find: <col=00007f>Diary of Steklan Ricktor, volume 7.</col> You take a copy.");
});

test("the Envoy's shelf is empty before Galana names it, and has two refusals after (Wiki)", async (t) => {
  layOut(LAYOUT_B);
  const search = async (options) => {
    const f = actor(t, { tile: [1624, 3791, 0], ...options });
    await searchShelf(f, [1624, 3792, 0]);
    h.tick(f);
    return f;
  };
  const early = await search({ stage: S.OLIVIA });
  assert.deepEqual([count(early, I.VARLAMORE_ENVOY), texts(early)], [0, ["You don't find anything useful here."]]);
  const again = await search({ stage: S.READ, items: [[I.VARLAMORE_ENVOY]] });
  assert.equal(count(again, I.VARLAMORE_ENVOY), 1);
  assert.match(h.shown(again).text, /You already have a copy\.$/);
  const full = await search({ stage: S.GALANA, items: Array.from({ length: 28 }, () => [I.BUCKET]) });
  assert.equal(count(full, I.VARLAMORE_ENVOY), 0);
  assert.match(h.shown(full).text, /You don't have room to take a copy\.$/);
});

test("two clicks on a shelf in one tick are one search (ours): one copy, one line, and the next search is a new one", async (t) => {
  layOut(LAYOUT_B);
  for (const packets of [true, false]) for (const [stand, tile, id] of [[[1618, 3800, 0], [1618, 3801, 0], DIARY], [[1624, 3791, 0], [1624, 3792, 0], I.VARLAMORE_ENVOY], [[1618, 3800, 0], [1619, 3801, 0], null]]) {
    const f = actor(t, { tile: stand, stage: S.GALANA });
    const [x, y] = tile, shelf = h.core.MapObjects.getObjectsAt(new h.core.Location(...tile), null).find((loc) => loc.getDefinition().getName() === "Bookshelf");
    const click = { type: "object_option", id: shelf.getId(), x, y, clickType: 1 };
    for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
    clear(f);
    // As packets, and as the two operations of the shelf the engine would make of them: it now drops the first click's.
    if (packets) await f.connection.dispatch([click, click]);
    else {
      const from = f.player.getLocation(), object = shelf, definition = shelf.getDefinition();
      for (let twice = 0; twice < 2; twice++) h.PM.emitObjectInteraction({ player: f.player, object, definition, objectId: shelf.getId(), clickType: 1, option: "search",
        location: { x, y, z: tile[2] }, sourceLocation: { x: from.getX(), y: from.getY(), z: from.getZ() }, handled: false });
    }
    h.ticks(f, 4);
    if (id) assert.equal(count(f, id), 1, String(id));
    else assert.deepEqual(texts(f), ["You don't find anything useful here."]);
    if (id) assert.match(h.shown(f).text, /You take a copy\.$/);
    assert.equal(f.animations.filter((a) => a.id === 832).length, 1);
    if (!id) continue;
    await h.continueLine(f);
    f.player.getInventory().deleteNumber(id, 1);
    clear(f);
    await searchShelf(f, tile);
    h.tick(f);
    assert.equal(count(f, id), 1, "searched again");
  }
});

test("a player gone between the search and the find gets no book (ours)", async (t) => {
  layOut(LAYOUT_B);
  for (const leave of [
    (f) => f.player.moveTo(new h.core.Location(3222, 3222, 0)),
    (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3222, 0), h.core.TeleportType.NORMAL, false),
    (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
    (f) => f.player.setRegistered(false),
    // Gone and back on the same tile, or on it in a private copy of the map.
    (f) => { const from = f.player.getLocation().clone(); f.player.moveTo(new h.core.Location(3222, 3222, 0)); f.player.moveTo(from); },
    (f) => f.player.setArea(new h.core.PrivateArea([])),
  ]) {
    const f = actor(t, { tile: [1624, 3791, 0], stage: S.GALANA });
    await searchShelf(f, [1624, 3792, 0]);
    leave(f);
    h.ticks(f, 3);
    assert.equal(count(f, I.VARLAMORE_ENVOY), 0, String(leave));
    assert.equal(h.shown(f), null, String(leave));
  }
});

test("A t2002, B t896-899: a dropped library book is gone, with the drop's sound", async (t) => {
  for (const id of [I.VARLAMORE_ENVOY, DIARY]) {
    const f = actor(t, { tile: [1632, 3801, 2], stage: S.READ, items: [[id]] });
    await f.connection.dispatch([{ type: "inventory_action", slot: 0, itemId: id, widgetId: 149 << 16, option: "Drop" }]);
    h.tick(f);
    assert.equal(count(f, id), 0);
    assert.ok(sounds(f).includes(DROP_SOUND), `sounds ${sounds(f)}`);
    const { World } = h.core;
    assert.ok(![...World.getItems()].some((ground) => ground.getItem().getId() === id), "nothing on the floor");
  }
});

// --- The book --------------------------------------------------------------------------------------------

const BOOK = 392;
const bookText = (f, child) => f.calls.filter((c) => c.name === "sendString" && c.args[1] === ((BOOK << 16) | child)).at(-1)?.args[0];
const animationIds = (f) => f.animations.map((a) => a.id);

test("A t1998-2002, B t892-896: reading the Envoy opens the two-page book, moves the quest on, and dropping it shuts it", async (t) => {
  const f = actor(t, { tile: [1632, 3801, 2], stage: S.GALANA, items: [[I.VARLAMORE_ENVOY]] });
  await itemOption(f, I.VARLAMORE_ENVOY, "Read");
  assert.equal(f.player.getInterfaceId(), BOOK);
  assert.deepEqual([stage(f), varbit(f, V.STAGE)], [S.READ, 4]);
  assert.deepEqual(animationIds(f), [1350]);
  assert.deepEqual([6, 9, 10].map((child) => bookText(f, child)), ["The Envoy to Varlamore", "1", "2"]);
  // Every line of the two pages as recorded (tick 1998): 44-58 left, 60-74 right.
  const RECORDED = {
    44: "Although it has been many", 45: "years since the fighting", 46: "ended, the war with", 47: "Varlamore remains fresh in", 48: "the minds of Kourend's",
    49: "people. The betrayal of", 50: "Emperor Imafore is hard to", 51: "forget and it is likely that this", 52: "mistrust will continue for", 53: "numerous lifetimes.",
    54: "", 55: "In the hope of repairing the", 56: "relationship with Varlamore,", 57: "King Kharedst III ordered", 58: "an envoy be sent to the",
    60: "Shining Kingdom. However,", 61: "the envoy is not all that was", 62: "sent.", 63: "", 64: "For over one hundred", 65: "decades the original Royal",
    66: "Accord of Twill was kept safe", 67: "within the Historical Archive", 68: "of Kourend. The Accord", 69: "survived the Long Winter,", 70: "the Age of Strife and the",
    71: "War of the Five Houses but", 72: "it did not survive the", 73: "foolishness of our great King", 74: "Kharedst.",
  };
  assert.deepEqual(Object.fromEntries(Object.keys(RECORDED).map((child) => [child, bookText(f, Number(child))])), RECORDED);
  clear(f);
  await itemOption(f, I.VARLAMORE_ENVOY, "Drop");
  assert.equal(f.player.getInterfaceId() > 0, false, "the book is shut");
  assert.ok(animationIds(f).includes(-1), "and the reading pose with it");
  assert.equal(stage(f), S.READ);
});

test("the Envoy's ten pages hold its whole transcript (Wiki), and turn to the last", async (t) => {
  const f = actor(t, { tile: [1632, 3801, 2], stage: S.READ, items: [[I.VARLAMORE_ENVOY]] });
  await itemOption(f, I.VARLAMORE_ENVOY, "Read");
  const words = [];
  for (let spread = 0; spread < 5; spread++) {
    assert.equal(bookText(f, 9), String(spread * 2 + 1));
    for (let child = 44; child <= 74; child++) if (child !== 59) words.push(bookText(f, child));
    await f.connection.dispatch([{ type: "widget_action", widgetId: (BOOK << 16) | 77, groupId: BOOK, childId: 77, buttonNum: 1 }]);
    h.tick(f);
  }
  const text = words.filter(Boolean).join(" ");
  assert.equal(text.split(" ").length, 481, "as many words as the Wiki has");
  assert.match(text, /^Although it has been many years .* the Accord may yet return to Kourend\.$/);
  for (const sentence of ["Alas, the Accord never made it to Varlamore. It was day 1,372 of the 135th decade when they departed.",
    "The ship, the crew and the Accord itself were all lost beneath the waves. The only survivor was the envoy himself",
    "Not long after the Council took over, the search for the Accord was finally called off. Over time,",
    "They assembled a search party and entered the caves. Alas, the search party consisted of historians"]) assert.ok(text.includes(sentence), sentence);
});
