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
const Potions = require("../plugins/items/Potions.plugin")._test;

const KEY = "the_depths_of_despair";
const S = { UNSTARTED: 0, STARTED: 1, OLIVIA: 2, GALANA: 3, READ: 4, ARTUR: 5, SNAKE: 6, ACCORD: 7, HOME: 8, COMPLETE: 9 };
const GALANA = 7902;
const V = { STAGE: 6027 };
const DROP_SOUND = 2739;

let I;
before(async () => {
  h.key = KEY;
  await h.setup([[1650, 3825], [1620, 3795], [1780, 3570], [1644, 3448], [1646, 9848], [1711, 9820], [1690, 9801], [1680, 9750], [1621, 3673]], { definitions: true });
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

// --- The caves' obstacles ------------------------------------------------------------------------------------

const CREVICE = [[31695, [1711, 9823]], [31696, [1711, 9821]]];
const STONE = [31699, [1706, 9800]];
const ROCKS = [31697, [1688, 9801]];
const BUSY = 12393;
const RESET = 65535; // the animation that stops one

/** Clicks a loc and records each tick of what follows, counted from the first message, sound or animation: { ticks on: [events] }. */
async function cross(f, [id, [x, y]], ticks = 24) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  const events = [];
  const player = f.player, sender = player.getPacketSender();
  const move = player.setForceMovement.bind(player);
  player.setForceMovement = (m) => { if (m) events.push([f.tick, `move ${m.getSpeed()}-${m.getReverseSpeed()}`]); return move(m); };
  const chat = player.forceChat.bind(player);
  player.forceChat = (text) => { events.push([f.tick, `say ${text}`]); return chat(text); };
  const graphic = sender.sendGlobalGraphic.bind(sender);
  sender.sendGlobalGraphic = (g, tile) => { events.push([f.tick, `splash ${g.getId()} ${tile.getX()},${tile.getY()}`]); return graphic(g, tile); };
  clear(f);
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  let last = String(at(f));
  for (let i = 0; i < ticks; i++) {
    h.tick(f);
    player.getCombat().getHitQueue().process(h.core.World.getProcessCycle()); // Player.process does, after the tasks
    if (String(at(f)) !== last) events.push([f.tick, `at ${at(f).slice(0, 2)}`]);
    last = String(at(f));
  }
  for (const m of f.messages) if (!String(m.text).startsWith("You have unlocked")) events.push([m.tick, String(m.text)]);
  for (const a of f.animations) events.push([a.tick, a.id === RESET ? "reset" : `anim ${a.id}`]);
  for (const c of f.calls) if (c.name === "sendSoundEffect" && [2461, 2454, 2493, 1658].includes(c.args[0])) events.push([c.tick, `sound ${c.args[0]} x${c.args[1]} +${c.args[2]}`]);
  return events;
}
/** The events by tick, 0 being the first with \`mark\`. */
function timeline(events, mark) {
  const start = events.find(([, what]) => what === mark)?.[0];
  assert.notEqual(start, undefined, `${mark} in ${JSON.stringify(events)}`);
  const out = {};
  for (const [tick, what] of events) if (tick >= start) (out[tick - start] ??= []).push(what);
  for (const list of Object.values(out)) list.sort();
  return out;
}
const roll = (t, value) => t.mock.method(Math, "random", () => value);
const HOP = ["anim 741", "move 30-45", "sound 2461 x1 +15"];

test("A t2212-2218, B t1024-1030: the stepping stones are three hops of two tiles, two ticks apart", async (t) => {
  roll(t, 0);
  for (const [from, tiles] of [[[1708, 9800, 0], ["1706,9800", "1704,9800", "1702,9800"]], [[1702, 9800, 0], ["1704,9800", "1706,9800", "1708,9800"]]]) {
    const f = actor(t, { tile: from, stage: S.READ });
    const events = await cross(f, STONE);
    assert.deepEqual(timeline(events, "You attempt to cross the stepping stones."), {
      0: ["You attempt to cross the stepping stones.", ...HOP, `at ${tiles[0]}`].sort(),
      2: [...HOP, `at ${tiles[1]}`].sort(),
      4: [...HOP, `at ${tiles[2]}`].sort(),
      6: ["You successfully make it to the other side."],
    });
    assert.equal(varbit(f, BUSY), 0);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  }
});

test("A t2179-2207: a slip off the first stone, the swim back and 5 damage; none on the way back", async (t) => {
  roll(t, 0.999);
  for (const hitpoints of [74, 69, 65]) {
    const f = actor(t, { tile: [1708, 9800, 0], stage: S.READ });
    f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 74);
    f.player.setHitpoints(hitpoints);
    const line = timeline(await cross(f, STONE), "You attempt to cross the stepping stones.");
    assert.deepEqual(line, {
      0: ["You attempt to cross the stepping stones.", ...HOP, "at 1706,9800"].sort(),
      2: ["You slip and fall into the water.", "say Crikey!", "anim 2581", "move 22-35", "sound 2493 x10 +0", "at 1706,9799"].sort(),
      3: ["sound 1658 x1 +0", "splash 68 1706,9799"],
      4: ["at 1708,9799"],
      6: ["You manage to swim back to the shore."],
    });
    assert.equal(f.player.getHitpoints(), hitpoints - 5);
    assert.equal(f.player.getSkillAnimation(), -1, "the swim is over");
  }
  const back = actor(t, { tile: [1702, 9800, 0], stage: S.READ });
  assert.ok(texts(back).length === 0 && (await cross(back, STONE)).some(([, what]) => what === "You successfully make it to the other side."));
});

test("A t2230-2251, B t1041-1050: the rocks, climbed from either side, and slipped on for a tenth of the player's Hitpoints and one", async (t) => {
  const random = roll(t, 0);
  for (const [from, to] of [[1689, 1687], [1687, 1689]]) {
    const f = actor(t, { tile: [from, 9801, 0], stage: S.READ });
    assert.deepEqual(timeline(await cross(f, ROCKS), "anim 839"), {
      0: ["anim 839", `at ${to},9801`, "move 0-60", "sound 2454 x3 +4"], 2: ["You climb over the rocks.", "reset"],
    });
  }
  random.mock.mockImplementation(() => 0.999);
  for (const [hitpoints, damage] of [[60, 7], [53, 6], [47, 5], [73, 8], [65, 7]]) {
    const f = actor(t, { tile: [1689, 9801, 0], stage: S.READ });
    f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 74);
    f.player.setHitpoints(hitpoints);
    assert.deepEqual(timeline(await cross(f, ROCKS), "anim 846"), {
      0: ["anim 846", "sound 2493 x5 +0"], 1: ["You slip and hurt yourself.", "say Ouch!"],
    });
    assert.equal(f.player.getHitpoints(), hitpoints - damage, `from ${hitpoints}`);
    assert.deepEqual(at(f), [1689, 9801, 0]);
  }
});

test("A t2158-2159, B t1001-1003: the crevice is crawled through to 1711,9820, and back", async (t) => {
  for (const [loc, from, to] of [[CREVICE[0], 9824, 9820], [CREVICE[1], 9820, 9824]]) {
    const f = actor(t, { tile: [1711, from, 0], stage: S.READ });
    assert.deepEqual(timeline(await cross(f, loc), "You squeeze through the crevice."), {
      0: ["You squeeze through the crevice."], 1: ["anim 2796", "sound 2454 x2 +4"], 2: [`at 1711,${to}`, "reset"],
    });
  }
});

test("a click on the stones from across the bank walks up to them, and 18 Agility is needed", async (t) => {
  roll(t, 0);
  const f = actor(t, { tile: [1713, 9805, 0], stage: S.READ });
  await cross(f, STONE, 40);
  assert.deepEqual(at(f), [1702, 9800, 0]);
  const low = actor(t, { tile: [1708, 9800, 0], stage: S.READ });
  low.player.getSkillManager().setCurrentLevel(h.core.Skill.AGILITY, 17, false);
  await cross(low, STONE);
  assert.deepEqual([at(low), texts(low)], [[1708, 9800, 0], ["You need an Agility level of at least 18 to attempt this."]]);
});

const REFUSED = "You need an Agility level of at least 18 to attempt this.";
const agility = (f) => f.player.getSkillManager().getCurrentLevel(h.core.Skill.AGILITY);
/** 17 Agility, boosted to 18. */
function boosted(f) {
  f.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 17);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.AGILITY, 18, false);
}
/** Potions' own decay, with its cycle up on this tick. */
function decay(f) {
  f.player.setAttribute("potions:other-boost-cycle", h.core.World.getProcessCycle() * 600);
  Potions.processBoostDecay(f.player);
  assert.equal(agility(f), 17, "the boost ran out");
}
/** Clicks a shortcut and lets the boost run out `waited` ticks into it; then what became of it, and a second try with the boost back. */
async function crossUnboosted(f, [id, [x, y]], waited, where) {
  boosted(f);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  clear(f);
  const from = at(f), xp = f.player.getSkillManager().getExperience(h.core.Skill.AGILITY), hitpoints = f.player.getHitpoints();
  const click = () => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  await click();
  for (let i = 0; i < 10 && varbit(f, BUSY) !== 1; i++) h.tick(f);
  assert.equal(varbit(f, BUSY), 1, `${where}: on the way`);
  h.ticks(f, waited);
  assert.deepEqual(at(f), from, `${where}: still waiting`);
  decay(f);
  h.ticks(f, 12);
  assert.deepEqual([at(f), texts(f).filter((text) => text === REFUSED).length], [from, 1], where);
  assert.deepEqual([varbit(f, BUSY), f.player.getMovementQueue().isMovementBlocked(), f.player.getForceMovement() == null, f.player.getSkillAnimation()], [0, false, true, -1], `${where}: let go`);
  assert.deepEqual([f.player.getSkillManager().getExperience(h.core.Skill.AGILITY) - xp, f.player.getHitpoints()], [0, hitpoints], where);
  clear(f);
  await click();
  h.ticks(f, 4);
  assert.deepEqual([at(f), texts(f)], [from, [REFUSED]], `${where}: refused at once`);
  boosted(f);
  await click();
  h.ticks(f, 24);
  assert.notDeepEqual(at(f), from, `${where}: across with the boost back`);
}

test("a boost that runs out over a shortcut's wait stops it there (ours), and it can be tried again", async (t) => {
  const random = roll(t, 0);
  for (const [name, loc, tile, waits] of [
    ["the crevice, south", CREVICE[0], [1711, 9824, 0], [0, 1]], ["the crevice, north", CREVICE[1], [1711, 9820, 0], [0, 1]],
    ["the stones, west", STONE, [1708, 9800, 0], [0]], ["the stones, east", STONE, [1702, 9800, 0], [0]],
    ["the rocks", ROCKS, [1689, 9801, 0], [0]],
  ]) for (const waited of waits) await crossUnboosted(actor(t, { tile, stage: S.READ }), loc, waited, `${name}, ${waited} ticks in`);
  const below = await descend(t, { stage: S.ARTUR });
  const area = below.player.getPrivateArea(), rocks = area.tile(1687 - 1664, 9755 - 9728, 0);
  below.player.moveTo(area.tile(1686 - 1664, 9755 - 9728, 0));
  await crossUnboosted(below, [CHAMBER_ROCKS, [rocks.getX(), rocks.getY()]], 0, "the chamber's rocks");
  // A try that would have slipped hurts nobody either.
  for (const [name, loc, tile] of [["the stones", STONE, [1708, 9800, 0]], ["the rocks", ROCKS, [1689, 9801, 0]]]) {
    random.mock.mockImplementation(() => 0.999);
    const f = actor(t, { tile, stage: S.READ });
    boosted(f);
    for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
    const hitpoints = f.player.getHitpoints();
    await f.connection.dispatch([{ type: "object_option", id: loc[0], x: loc[1][0], y: loc[1][1], clickType: 1 }]);
    for (let i = 0; i < 10 && varbit(f, BUSY) !== 1; i++) h.tick(f);
    decay(f);
    h.ticks(f, 12);
    assert.deepEqual([at(f), f.player.getHitpoints(), texts(f)], [tile, hitpoints, [REFUSED]], `${name}, a slip`);
  }
});

/** A forced move by something else, with the engine's own task: `dy` tiles north, `ticks` ticks from now. */
function push(f, dy = 1, ticks = 3) {
  const { ForceMovement, ForceMovementTask, Location, TaskManager } = h.core, from = f.player.getLocation().clone();
  const move = new ForceMovement(from, new Location(0, dy), 0, 30 * ticks, 0, -1);
  TaskManager.submit(new ForceMovementTask(f.player, ticks, move));
  return { still: () => f.player.getForceMovement() === move, lands: [from.getX(), from.getY() + dy, from.getZ()] };
}
/** Clicks a shortcut and has something else push the player `waited` ticks into it: they land where that put them, uncrossed. */
async function crossPushed(f, [id, [x, y]], waited, where) {
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  clear(f);
  const hitpoints = f.player.getHitpoints();
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  for (let i = 0; i < 10 && varbit(f, BUSY) !== 1; i++) h.tick(f);
  h.ticks(f, waited);
  const pushed = push(f);
  h.tick(f);
  assert.deepEqual([varbit(f, BUSY), pushed.still()], [0, true], `${where}: the run is off, the push goes on`);
  h.ticks(f, 12);
  assert.deepEqual([at(f), f.player.getForceMovement() == null, f.player.getMovementQueue().isMovementBlocked()], [pushed.lands, true, false], where);
  assert.deepEqual([f.player.getHitpoints(), texts(f).filter((text) => text !== "You squeeze through the crevice.")], [hitpoints, []], where);
}

test("a forced move by something else over a shortcut's wait ends the crossing, and lands as its own (ours)", async (t) => {
  const random = roll(t, 0);
  for (const slip of [0, 0.999]) {
    random.mock.mockImplementation(() => slip);
    for (const [name, loc, tile, waits] of [
      ["the crevice, south", CREVICE[0], [1711, 9824, 0], [0, 1]], ["the crevice, north", CREVICE[1], [1711, 9820, 0], [0, 1]],
      ["the stones, west", STONE, [1708, 9800, 0], [0]], ["the stones, east", STONE, [1702, 9800, 0], [0]], ["the rocks", ROCKS, [1689, 9801, 0], [0]],
    ]) for (const waited of waits) await crossPushed(actor(t, { tile, stage: S.READ }), loc, waited, `${name}, ${waited} ticks in, rolling ${slip}`);
  }
  const f = await descend(t, { stage: S.ARTUR }), area = f.player.getPrivateArea(), rocks = area.tile(1687 - 1664, 9755 - 9728, 0);
  f.player.moveTo(area.tile(1686 - 1664, 9755 - 9728, 0));
  await crossPushed(f, [CHAMBER_ROCKS, [rocks.getX(), rocks.getY()]], 0, "the chamber's rocks");
});

test("content that waives a shortcut's level (agility:waive-level) waives it after the wait too", async (t) => {
  roll(t, 0);
  let waivedFor = null;
  h.PM.createApi("DepthsOfDespairWaiver").onCustomEvent("agility:waive-level", (request) => { if (request.player === waivedFor) request.waived = true; });
  for (const [loc, tile] of [[CREVICE[0], [1711, 9824, 0]], [STONE, [1708, 9800, 0]], [ROCKS, [1689, 9801, 0]]]) {
    const f = actor(t, { tile, stage: S.READ });
    waivedFor = f.player;
    f.player.getSkillManager().setCurrentLevel(h.core.Skill.AGILITY, 1, false);
    await cross(f, loc);
    assert.notDeepEqual(at(f), tile, String(loc));
  }
});

// --- Down to the Sand Snake ----------------------------------------------------------------------------------

const CAVE = [31690, [1644, 3449]], SAND_PILE = [31691, [1646, 9849]], TUNNEL = [31692, [1671, 9799]];
const [ROPE, CHAMBER_ROCKS, CHEST] = [31693, 31698, 31703];
const [ARTUR, SNAKE] = [7899, 7903];
const ARTUR_HOME = 12153;
const CLIMB_DOWN = 827, CLIMB_UP = 828;
const TOP = [1671, 9800, 0];
const FAR = [3222, 3222, 0];
const NpcAggression = () => require("../dist/game/entity/impl/npc/NpcAggression").NpcAggression;

/** The map tile a tile of the player's own chamber copies. */
const sourceOf = (f, location = f.player.getLocation()) => {
  const area = f.player.getPrivateArea();
  return [location.getX() - area.getBaseX() + 1664, location.getY() - area.getBaseY() + 9728];
};
const inChamber = (f) => f.player.getPrivateArea()?.getName?.() === "Crabclaw Caves";
const chamberNpc = (f, id) => f.player.getPrivateArea()?.getNpcs().concat(f.player.getPrivateArea().entities.filter((e) => e.isNpc?.())).find((npc) => npc.getId() === id) ?? null;

/** Down the rope from beside the tunnel. */
async function descend(t, options) {
  const f = actor(t, { tile: [1673, 9799, 0], ...options });
  await cross(f, TUNNEL, 4);
  assert.ok(inChamber(f), `in the chamber, at ${at(f)}`);
  return f;
}
/** A loc of the chamber, by its tile on the map. */
async function chamberClick(f, id, [x, y], ticks) {
  const tile = f.player.getPrivateArea().tile(x - 1664, y - 9728, 0);
  return cross(f, [id, [tile.getX(), tile.getY()]], ticks);
}
/** A tick with the chamber's NPCs in it, as World.process has them. */
function fightTick(f) {
  h.tick(f);
  const npcs = new Set((f.player.getPrivateArea()?.entities ?? []).filter((e) => e.isNpc?.()));
  h.core.World.updateLocalNpcs(f.player, [...npcs]);
  for (const npc of npcs) npc.process();
  NpcAggression().process(f.player);
  f.player.getCombat().getHitQueue().process(h.core.World.getProcessCycle());
  const leaving = h.core.World.getRemoveNPCQueue();
  for (const npc of leaving.filter((entry) => entry.getOwner?.() === f.player)) { leaving.splice(leaving.indexOf(npc), 1); h.core.World.getNpcs().remove(npc); }
}

test("A t2107-2108, B t950-951: into the caves: the message, 6 and the climb, and there the tick after", async (t) => {
  const f = actor(t, { tile: [1644, 3448, 0], stage: S.READ });
  assert.equal(varbit(f, V.STAGE), 4);
  const events = await cross(f, CAVE, 1);
  assert.deepEqual([varbit(f, V.STAGE), at(f)], [6, [1644, 3448, 0]], "6 with the message");
  assert.deepEqual(events.map(([, what]) => what).sort(), ["You climb down into the cave.", `anim ${CLIMB_DOWN}`]);
  h.tick(f);
  assert.deepEqual(at(f), [1646, 9848, 0]);
  // Back up (ours: it mirrors the way in): the quest's value stays.
  const up = await cross(f, SAND_PILE, 4);
  assert.deepEqual(timeline(up, "You climb up the sand pile."), { 0: ["You climb up the sand pile.", `anim ${CLIMB_UP}`], 1: ["at 1644,3448"] });
  assert.equal(varbit(f, V.STAGE), 6);
});

test("A t2266-2267, B t1066-1067: down the rope: 7 as the player lands on 1677,9747 of their own copy, with Artur and the snake", async (t) => {
  const f = actor(t, { tile: [1673, 9799, 0], stage: S.READ });
  const line = timeline(await cross(f, TUNNEL, 4), "You climb down the rope.");
  assert.deepEqual(line[0], ["You climb down the rope.", `anim ${CLIMB_DOWN}`]);
  assert.ok(line[1].some((what) => what.startsWith("at ")));
  assert.deepEqual([varbit(f, V.STAGE), sourceOf(f), inChamber(f)], [7, [1677, 9747], true]);
  assert.deepEqual([ARTUR, SNAKE].map((id) => sourceOf(f, chamberNpc(f, id).getLocation())), [[1681, 9752], [1696, 9754]]);
  // Another player down there at once has a chamber of their own.
  const other = await descend(t, { stage: S.READ });
  assert.ok(other.player.getPrivateArea() !== f.player.getPrivateArea());
  assert.ok(chamberNpc(other, SNAKE) !== chamberNpc(f, SNAKE));
  // Up the rope again (ours), and the copy is gone.
  const area = f.player.getPrivateArea();
  await chamberClick(f, ROPE, ropeTile(f), 6);
  assert.deepEqual([at(f), f.player.getPrivateArea() == null, area.isDestroyed(), varbit(f, V.STAGE)], [TOP, true, true, 7]);
});

/** Where the rope hangs: the one 31693 of the copy. */
function ropeTile(f) {
  const area = f.player.getPrivateArea();
  for (let x = 1670; x < 1690; x++) for (let y = 9738; y < 9760; y++) {
    if (area.getTemplateObjects(area.tile(x - 1664, y - 9728, 0)).some((loc) => loc.getId() === ROPE)) return [x, y];
  }
  assert.fail("no rope");
}

test("A t2329-2379: the snake lets a player west of the rocks be and comes for one who climbs over, whatever their level", async (t) => {
  const f = await descend(t, { stage: S.ARTUR });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.HITPOINTS, 99);
  f.player.setHitpoints(99);
  for (const skill of [h.core.Skill.ATTACK, h.core.Skill.STRENGTH, h.core.Skill.DEFENCE]) f.player.getSkillManager().setMaxLevels(skill, 99);
  const snake = chamberNpc(f, SNAKE), hunts = () => snake.getCombat().getTarget() === f.player; // never compare players in an assert: it prints them whole
  for (let i = 0; i < 40; i++) fightTick(f);
  assert.equal(hunts(), false, "west of the rocks");
  await chamberClick(f, CHAMBER_ROCKS, [1687, 9755], 20);
  assert.deepEqual(sourceOf(f), [1688, 9755]);
  for (let i = 0; i < 25 && f.player.getHitpoints() === 99; i++) { fightTick(f); }
  assert.equal(hunts(), true, "over them");
});

test("A t2376-2379, B t1172-1175: the snake killed, by whatever: 9 as it goes, and none on the way back down", async (t) => {
  for (const [what, kill] of [
    ["the player's own hit", (f, snake) => snake.getCombat().getHitQueue().addPendingDamage([new h.core.HitDamage(60, h.core.HitMask.RED)])],
    ["no killer at all", (f, snake) => { snake.setHitpoints(0); snake.appendDeath(); }],
  ]) {
    const f = await descend(t, { stage: S.ARTUR });
    const snake = chamberNpc(f, SNAKE);
    if (what !== "no killer at all") snake.getCombat().addDamage?.(f.player, 60);
    kill(f, snake);
    let dead = -1, moved = -1;
    for (let i = 0; i < 12 && moved < 0; i++) {
      fightTick(f);
      if (dead < 0 && snake.getHitpoints() <= 0) dead = i;
      if (varbit(f, V.STAGE) === 9) moved = i;
    }
    assert.ok(moved > dead, `${what}: ${dead} -> ${moved}`);
    assert.equal(stage(f), S.SNAKE, what);
    t.diagnostic(`${what}: ${moved - dead} ticks from its last hit`);
    await chamberClick(f, ROPE, ropeTile(f), 6);
    await cross(f, TUNNEL, 6);
    assert.ok(inChamber(f));
    assert.ok(!chamberNpc(f, SNAKE));
    assert.ok(chamberNpc(f, ARTUR));
  }
});

/** Kills the chamber's snake and waits until it has gone. */
function killSnake(f) {
  const snake = chamberNpc(f, SNAKE);
  snake.getCombat().addDamage?.(f.player, 60);
  snake.getCombat().getHitQueue().addPendingDamage([new h.core.HitDamage(60, h.core.HitMask.RED)]);
  for (let i = 0; i < 12 && snake.isRegistered(); i++) fightTick(f);
  h.ticks(f, 2);
  assert.equal(chamberNpc(f, SNAKE), null, "the snake is dead");
}

test("the snake killed before Artur is met moves nothing (ours): no Accord, and he asks for it as ever, with a snake there again", async (t) => {
  const f = await descend(t, { stage: S.READ });
  await chamberClick(f, CHAMBER_ROCKS, [1687, 9755], 20);
  assert.deepEqual(sourceOf(f), [1688, 9755], "nothing stops them at the rocks");
  killSnake(f);
  assert.deepEqual([stage(f), varbit(f, V.STAGE)], [S.READ, 7]);
  f.player.moveTo(f.player.getPrivateArea().tile(1699 - 1664, 9753 - 9728, 0));
  h.ticks(f, 2);
  await chamberClick(f, CHEST, [1700, 9753], 3);
  assert.deepEqual([count(f, I.ROYAL_ACCORD_OF_TWILL), stage(f), varbit(f, ARTUR_HOME)], [0, S.READ, 0], "nor the chest");
  const artur = chamberNpc(f, ARTUR), spot = artur.getLocation();
  f.player.moveTo(new h.core.Location(spot.getX(), spot.getY() - 1, 0));
  h.ticks(f, 2);
  assert.equal((await h.converse(f, () => h.talk(f, artur))).length, 14, "his whole talk");
  assert.deepEqual([stage(f), varbit(f, V.STAGE)], [S.ARTUR, 8]);
  const snake = chamberNpc(f, SNAKE);
  assert.deepEqual([sourceOf(f, snake.getLocation()), snake.getHitpoints()], [[1696, 9754], 60]);
  killSnake(f);
  assert.deepEqual([stage(f), varbit(f, V.STAGE)], [S.SNAKE, 9]);
});

test("the tunnel is shut like the caves to who has not read the Envoy (ours)", async (t) => {
  for (const value of [S.UNSTARTED, S.GALANA]) {
    const f = actor(t, { tile: [1673, 9799, 0], stage: value });
    await cross(f, TUNNEL, 6);
    assert.deepEqual([inChamber(f), texts(f)], [false, ["You have no reason to go in there."]]);
  }
});

test("the snake is the real one (Wiki): 60 Hitpoints, hits of 3 every 4 ticks", async (t) => {
  const definition = chamberNpc(await descend(t, { stage: S.ARTUR }), SNAKE).getDefinition();
  assert.deepEqual([definition.getHitpoints(), definition.getMaxHit(), definition.getAttackSpeed(), definition.getCombatLevel()], [60, 3, 4, 36]);
});

test("A t2390-2391, B t1184-1185: the chest gives the Accord with its box, 10, and Artur home at once", async (t) => {
  const f = await descend(t, { stage: S.SNAKE });
  f.player.moveTo(f.player.getPrivateArea().tile(1699 - 1664, 9753 - 9728, 0));
  h.ticks(f, 2);
  assert.equal(varbit(f, ARTUR_HOME), 0);
  await chamberClick(f, CHEST, [1700, 9753], 3);
  assert.deepEqual([count(f, I.ROYAL_ACCORD_OF_TWILL), stage(f), varbit(f, V.STAGE), varbit(f, ARTUR_HOME)], [1, S.ACCORD, 10, 1]);
  assert.equal(h.shown(f).text, "You search the chest and find the original Royal Accord of Twill.");
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  await chamberClick(f, CHEST, [1700, 9753], 3);
  assert.deepEqual([count(f, I.ROYAL_ACCORD_OF_TWILL), texts(f)], [1, ["You have already recovered the Accord."]]);
});

test("the chest: nothing while the snake lives, no Accord and no step without room, and a lost one again (Wiki)", async (t) => {
  const open = async (options) => {
    const f = await descend(t, options);
    f.player.moveTo(f.player.getPrivateArea().tile(1699 - 1664, 9753 - 9728, 0));
    h.ticks(f, 2);
    await chamberClick(f, CHEST, [1700, 9753], 3);
    return f;
  };
  const early = await open({ stage: S.ARTUR });
  assert.deepEqual([count(early, I.ROYAL_ACCORD_OF_TWILL), stage(early)], [0, S.ARTUR]);
  const full = await open({ stage: S.SNAKE, items: Array.from({ length: 28 }, () => [I.BUCKET]) });
  assert.deepEqual([stage(full), varbit(full, ARTUR_HOME), texts(full)], [S.SNAKE, 0, ["You do not have enough inventory space to loot this chest."]]);
  for (const value of [S.ACCORD, S.HOME]) {
    const lost = await open({ stage: value });
    assert.deepEqual([count(lost, I.ROYAL_ACCORD_OF_TWILL), stage(lost)], [1, value]);
    assert.ok(!chamberNpc(lost, ARTUR), "Artur is home");
  }
  const banked = await descend(t, { stage: S.ACCORD });
  banked.player.getBank(0).add(new h.core.Item(I.ROYAL_ACCORD_OF_TWILL, 1), false);
  banked.player.moveTo(banked.player.getPrivateArea().tile(1699 - 1664, 9753 - 9728, 0));
  h.ticks(banked, 2);
  await chamberClick(banked, CHEST, [1700, 9753], 3);
  assert.deepEqual([count(banked, I.ROYAL_ACCORD_OF_TWILL), texts(banked)], [0, ["You have already recovered the Accord."]]);
});

test("out of the chamber by a teleport, a death or a logout (ours): the copy and its snake go, and the quest stays", async (t) => {
  const { TeleportHandler, TeleportType, Location } = h.core;
  for (const [what, leave, ends] of [
    ["a teleport", (f) => TeleportHandler.teleport(f.player, new Location(...FAR), TeleportType.NORMAL, false), null],
    ["being moved", (f) => f.player.moveTo(new Location(...FAR)), FAR],
    ["death", (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }, null],
    ["logout", (f) => { const area = f.player.getPrivateArea(); area.leave(f.player, true); }, TOP],
  ]) {
    const f = await descend(t, { stage: S.ARTUR });
    const area = f.player.getPrivateArea(), snake = chamberNpc(f, SNAKE);
    const grave = { player: f.player, tile: null };
    h.PM.emitCustomEvent("gravestones:grave-location", grave);
    assert.deepEqual(grave.tile, { x: TOP[0], y: TOP[1], z: 0 }, "a grave is made above");
    leave(f);
    for (let i = 0; i < 15 && !area.isDestroyed(); i++) h.tick(f);
    assert.equal(area.isDestroyed(), true, what);
    if (ends) assert.deepEqual(at(f), ends, what);
    assert.equal(stage(f), S.ARTUR, what);
    assert.ok(!snake.isRegistered() || h.core.World.getRemoveNPCQueue().includes(snake), `${what}: the snake is gone`);
    const after = { player: f.player, tile: null };
    h.PM.emitCustomEvent("gravestones:grave-location", after);
    assert.equal(after.tile, null, `${what}: not afterwards`);
  }
});

test("a climb left on its tick ends there, and two clicks climb once", async (t) => {
  const { Location } = h.core;
  for (const [what, leave] of [["being moved", (f) => f.player.moveTo(new Location(...FAR))], ["death", (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }],
    ["a teleport", (f) => h.core.TeleportHandler.teleport(f.player, new Location(...FAR), h.core.TeleportType.NORMAL, false)]]) {
    const f = actor(t, { tile: [1673, 9799, 0], stage: S.READ });
    for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
    await f.connection.dispatch([{ type: "object_option", id: TUNNEL[0], x: TUNNEL[1][0], y: TUNNEL[1][1], clickType: 1 }]);
    for (let i = 0; i < 4 && !f.animations.length; i++) h.tick(f);
    assert.ok(f.animations.length, what);
    leave(f);
    h.ticks(f, 8);
    assert.equal(inChamber(f), false, what);
    assert.equal(varbit(f, V.STAGE), 4, what);
    if (what !== "death") assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, what);
  }
  const f = actor(t, { tile: [1673, 9799, 0], stage: S.READ });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  const click = { type: "object_option", id: TUNNEL[0], x: TUNNEL[1][0], y: TUNNEL[1][1], clickType: 1 };
  await f.connection.dispatch([click, click]);
  h.tick(f);
  await f.connection.dispatch([click]);
  h.ticks(f, 6);
  assert.equal(texts(f).filter((text) => text === "You climb down the rope.").length, 1);
});

/** What takes a player who is about to climb or loot, with the engine's own ways: [name, how]. */
const TAKES = [
  ["a forced move", (f) => push(f, 1, 3)],
  ["a teleport", (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(...FAR), h.core.TeleportType.NORMAL, false)],
  ["a move onto the same tile", (f) => f.player.moveTo(f.player.getLocation().clone())],
];

test("a climb or the chest is off for a player taken in the tick it waits, on arrival or on the way (ours)", async (t) => {
  // Each from a tile further off, so that the click walks up and waits out the arrival's tick.
  const above = (tile) => () => actor(t, { tile, stage: S.READ });
  const below = (from) => async () => {
    const f = await descend(t, { stage: S.SNAKE }), area = f.player.getPrivateArea();
    const [x, y] = from ?? [ropeTile(f)[0], ropeTile(f)[1] + 3];
    f.player.moveTo(area.tile(x - 1664, y - 9728, 0));
    h.ticks(f, 3);
    return f;
  };
  const PLACES = [
    ["into the caves", CAVE, above([1645, 3446, 0]), "You climb down into the cave."],
    ["out of the caves", SAND_PILE, above([1648, 9845, 0]), "You climb up the sand pile."],
    ["down the tunnel", TUNNEL, above([1674, 9800, 0]), "You climb down the rope."],
    ["up the rope", null, below(null), "You climb up the rope."],
    ["the chest", null, below([1697, 9752]), null],
  ];
  for (const [name, fixed, make, message] of PLACES) for (const [what, take] of TAKES) for (const when of message ? ["arriving", "climbing"] : ["arriving"]) {
    const where = `${name}, ${what}, ${when}`;
    const f = await make();
    const area = f.player.getPrivateArea();
    const [sx, sy] = message ? (fixed ? fixed[1] : ropeTile(f)) : [1700, 9753];
    const copy = fixed ? null : area.tile(sx - 1664, sy - 9728, 0), tile = { x: copy?.getX() ?? sx, y: copy?.getY() ?? sy };
    for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
    clear(f);
    const before = [stage(f), varbit(f, V.STAGE), varbit(f, ARTUR_HOME), count(f, I.ROYAL_ACCORD_OF_TWILL)];
    const { TaskManager } = h.core;
    // The op of a player who has just stepped waits a tick (ArriveDelay.js): the take comes in that tick.
    const submit = TaskManager.submit;
    let waiting = false;
    if (when === "arriving") TaskManager.submit = function (task) {
      if (!waiting && /ArriveDelay/.test(new Error().stack)) waiting = true;
      return submit.call(this, task);
    };
    try {
      await f.connection.dispatch([{ type: "object_option", id: fixed?.[0] ?? (message ? ROPE : CHEST), ...tile, clickType: 1 }]);
      for (let i = 0; i < 20 && !(when === "arriving" ? waiting : f.animations.some((a) => a.id === CLIMB_DOWN || a.id === CLIMB_UP)); i++) h.worldTick(f);
    } finally { TaskManager.submit = submit; }
    if (when === "arriving") assert.ok(waiting, `${where}: the arrival's tick`);
    else before[1] = varbit(f, V.STAGE);
    const from = at(f), pushed = take(f);
    h.tick(f);
    if (what === "a forced move") assert.ok(pushed.still(), `${where}: the push goes on`);
    h.ticks(f, 10);
    const lands = what === "a forced move" ? pushed.lands : what === "a teleport" ? null : from;
    if (lands) assert.deepEqual(at(f), lands, where);
    else assert.ok(Math.abs(at(f)[0] - FAR[0]) < 5 && Math.abs(at(f)[1] - FAR[1]) < 5, `${where}: ${at(f)}`);
    assert.deepEqual([stage(f), varbit(f, V.STAGE), varbit(f, ARTUR_HOME), count(f, I.ROYAL_ACCORD_OF_TWILL)], before, where);
    if (message && when === "arriving") assert.equal(texts(f).includes(message), false, `${where}: ${texts(f)}`);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, where);
    assert.equal(h.shown(f), null, where);
  }
});

test("old saves: one made in the old shared chamber comes up to the tunnel; one at stage 8 goes on as at 7", async (t) => {
  const f = actor(t, { tile: [1680, 9750, 0], stage: S.READ });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual([at(f), varbit(f, V.STAGE)], [TOP, 6]);
  const g = actor(t, { tile: [1782, 3570, 0], stage: S.HOME });
  h.PM.emitPlayerLogin({ player: g.player, username: g.player.getUsername() });
  assert.deepEqual([varbit(g, V.STAGE), varbit(g, ARTUR_HOME)], [10, 1]);
});

test("the snake's sounds are the recorded ones (A t2337-2377, B t1142-1173), and no cannon hits it (Wiki)", () => {
  const { npcs } = require("../data/definitions/npc-combat-sounds.json");
  assert.deepEqual(npcs[SNAKE], { hit: [[793, 0]], attack: [[791, 0]], death: [[792, 0]] });
  assert.ok(require("../plugins/items/dwarfcannon/Data.DwarfCannon").NO_CANNON_NPCS.includes(h.core.NpcDefinition.forId(SNAKE).getName()));
});

// --- The talks -----------------------------------------------------------------------------------------------

const [LORD, OLIVIA, JARVIS, ELENA, ARTUR_AT_HOME] = [11143, 7901, 7900, 11144, 7925];
const HOUSE = { [LORD]: [1782, 3571, 0], [OLIVIA]: [1776, 3566, 0], [JARVIS]: [1780, 3566, 1], [ELENA]: [1779, 3567, 2], [ARTUR_AT_HOME]: [1776, 3577, 0], [GALANA]: [1652, 3826, 0] };
const beside = (id) => { const [x, y, z] = HOUSE[id]; return [x, y - 1, z]; };
const REWARD = 6028;
const SCROLL = 153;

/** Plays a talk out, answering its menus with `picks`, and notes the quest's varbit as each box shows. */
async function talk(f, start, picks = []) {
  const queue = [...picks], out = [];
  await start();
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    if (!line) break;
    out.push([`${line.who}: ${line.text}`, varbit(f, V.STAGE)]);
    if (line.who !== "menu") await h.continueLine(f);
    else if (queue.length) await h.choose(f, queue.shift());
    else break;
  }
  return out;
}
const talkTo = (f, id) => () => h.talk(f, h.spawn(f, id, HOUSE[id]));
/** The first line of a talk shown with this value of the varbit. */
const firstWith = (said, value) => said.find(([, varbitValue]) => varbitValue === value)?.[0];

test("A t1568-1596, B t272-306: the Lord's talk starts the quest with his thanks, not with the pick", async (t) => {
  const f = actor(t, { tile: beside(LORD), stage: S.UNSTARTED });
  const said = await talk(f, talkTo(f, LORD), ["Anything I can help you with?", "Yes."]);
  assert.deepEqual(said, [
    ["PLAYER: Hello.", 0], ["Lord Kandur Hosidius: Hello there.", 0], ["menu: Who are you?|Anything I can help you with?|Goodbye.", 0],
    ["PLAYER: Anything I can help you with?", 0],
    ["Lord Kandur Hosidius: Our family is in dire need of assistance. My eldest son, Artur, has gone missing and we could desperately use some help in finding him.", 0],
    ["Lord Kandur Hosidius: Would you be willing to assist us? You will be rewarded if you bring him home safe.", 0], ["menu: Yes.|No.", 0],
    ["PLAYER: I can help. What do you need me to do?", 0],
    ["Lord Kandur Hosidius: Thank you friend. I suggest you begin your search by talking to my family and servants. One of them might know where Artur has gone.", 1],
  ]);
  assert.equal(texts(f).filter((text) => /^You've started a new quest: .*The Depths of Despair/.test(text)).length, 1);
  assert.equal(h.shown(f), null);
});

test("the Lord turns away who has not done Client of Kourend or has under 18 Agility, a boost included (Wiki)", async (t) => {
  for (const [what, prepare] of [
    ["Client of Kourend", (f) => h.quest("client_of_kourend").setStage(f.player, 1)],
    ["Agility", (f) => { f.player.getSkillManager().setMaxLevels(h.core.Skill.AGILITY, 17); f.player.getSkillManager().setCurrentLevel(h.core.Skill.AGILITY, 20, false); }],
  ]) {
    const f = actor(t, { tile: beside(LORD), stage: S.UNSTARTED });
    prepare(f);
    const said = await talk(f, talkTo(f, LORD), ["Anything I can help you with?"]);
    assert.equal(said.at(-1)[0], "Lord Kandur Hosidius: Our family is in dire need of assistance. Alas, I do not feel I can trust you enough to involve you in this.", what);
    assert.equal(stage(f), S.UNSTARTED, what);
  }
});

test("A t1608-1657, B t321-377: Olivia's talk moves the quest on as she names the library", async (t) => {
  const f = actor(t, { tile: beside(OLIVIA), stage: S.STARTED });
  const said = await talk(f, talkTo(f, OLIVIA));
  assert.equal(said.length, 15);
  assert.equal(firstWith(said, 2), "Chef Olivia: He's been spending a lot of time in the Arceuus Library recently, researching the Accord. He mentioned a librarian called Galana. Maybe she can help you.");
});

test("A t1790-1836, B t485-531: Galana's moves it on as she names the book", async (t) => {
  layOut(LAYOUT_A);
  const f = actor(t, { tile: beside(GALANA), stage: S.OLIVIA });
  const said = await talk(f, talkTo(f, GALANA));
  assert.equal(said.length, 12);
  assert.equal(firstWith(said, 3), "Galana: Many have tried and failed. You would likely have no better luck. However, if it interests you, you might wish to read The Envoy to Varlamore, by Deryk Paulson.");
  assert.equal(said[10][0], "Galana: Try the top floor, central area.");
});

test("A t2276-2321, B t1078-1127: Artur's moves it on as the player gives in, and then he waits", async (t) => {
  const f = await descend(t, { stage: S.READ });
  const artur = chamberNpc(f, ARTUR);
  const by = (npc) => { const l = npc.getLocation(); return new h.core.Location(l.getX(), l.getY() - 1, 0); };
  f.player.moveTo(by(artur));
  h.ticks(f, 2);
  const said = await talk(f, () => h.talk(f, artur));
  assert.equal(said.length, 14);
  assert.equal(said[3][0], `PLAYER: I'm ${f.player.getDisplayName()}. Your father sent me to find you. He's worried about you.`);
  assert.equal(firstWith(said, 8), "PLAYER: Typical. Fine, I'll kill the snake. Just wait here.");
  assert.deepEqual((await talk(f, () => h.talk(f, artur))).map(([line]) => line), ["Artur Hosidius: Have you killed that snake yet?", "PLAYER: Not yet.", "Artur Hosidius: The sooner you kill it, the sooner I can head home."]);
  h.quest(KEY).setStage(f.player, S.SNAKE);
  assert.equal((await talk(f, () => h.talk(f, artur)))[0][0], "PLAYER: It's dead.");
  h.quest(KEY).setStage(f.player, S.ACCORD);
  const told = await talk(f, () => h.talk(f, artur), ["I won't. Now let's get going."]);
  assert.deepEqual([told[0][0], told.at(-1)[0], stage(f)], ["PLAYER: I've emptied that chest.", "PLAYER: I won't. Now let's get going.", S.ACCORD]);
});

const HAND_IN = [
  "PLAYER: Hello.", "Lord Kandur Hosidius: Hello there. Artur is safely back home again. I hear we have you to thank for that.", "PLAYER: All in a days work.",
  "Lord Kandur Hosidius: He also said that you managed to recover the original copy of the Royal Accord of Twill.",
];

test("A t2526-2552, B t1253-1278: the Lord takes the Accord, pays, and goes on as the scroll is closed", async (t) => {
  for (const value of [S.ACCORD, S.HOME]) {
    const f = actor(t, { tile: beside(LORD), stage: value, items: [[I.ROYAL_ACCORD_OF_TWILL], [I.COINS, 20000]] });
    const skills = f.player.getSkillManager(), xp = skills.getExperience(h.core.Skill.AGILITY);
    const said = await talk(f, talkTo(f, LORD));
    assert.deepEqual(said.map(([line]) => line), [...HAND_IN, "PLAYER: I did. I assume you'll be wanting it.",
      "Lord Kandur Hosidius: Yes. I'll make sure it's well looked after. Now as for that reward I promised."]);
    assert.deepEqual([stage(f), varbit(f, V.STAGE), varbit(f, REWARD)], [S.COMPLETE, 11, 1]);
    assert.deepEqual([I.ROYAL_ACCORD_OF_TWILL, I.COINS, I.LUNCH_BY_THE_LANCALLIUMS].map((id) => count(f, id)), [0, 24000, 1]);
    assert.equal(skills.getExperience(h.core.Skill.AGILITY) - xp, 1500);
    assert.equal(f.player.getInterfaceId(), SCROLL);
    h.ticks(f, 3);
    assert.equal(h.shown(f), null, "nothing over the scroll");
    await f.connection.dispatch([{ type: "interface_close" }]);
    h.tick(f);
    assert.equal(h.shown(f)?.text, "Is there anything else I can do for you?");
    await h.continueLine(f);
    assert.equal(h.shown(f)?.text, "Tell me about yourself.|Tell me about Hosidius.|Tell me about your plans.|Goodbye.");
    await h.choose(f, "Goodbye.");
    assert.equal(h.shown(f)?.text, "Goodbye.");
    assert.deepEqual([I.COINS, I.LUNCH_BY_THE_LANCALLIUMS].map((id) => count(f, id)), [24000, 1], "paid once");
  }
});

test("without the Accord he sends the player for it (Wiki); one gone in the middle of the talk is not paid for", async (t) => {
  const f = actor(t, { tile: beside(LORD), stage: S.ACCORD });
  assert.deepEqual((await talk(f, talkTo(f, LORD))).map(([line]) => line), [...HAND_IN, "PLAYER: I did. I don't have it with me though.", "Lord Kandur Hosidius: Well go fetch it and bring it here."]);
  const g = actor(t, { tile: beside(LORD), stage: S.ACCORD, items: [[I.ROYAL_ACCORD_OF_TWILL]] });
  await h.talk(g, h.spawn(g, LORD, HOUSE[LORD]));
  while (!h.shown(g).text.startsWith("Yes. I'll make sure")) await h.continueLine(g);
  g.player.getInventory().deleteNumber(I.ROYAL_ACCORD_OF_TWILL, 1);
  await h.continueLine(g);
  assert.deepEqual([stage(g), count(g, I.COINS), count(g, I.LUNCH_BY_THE_LANCALLIUMS), h.shown(g)], [S.ACCORD, 0, 0, null]);
});

test("closing the scroll after leaving, or with another chat up, brings no talk back", async (t) => {
  let opensOnClose = null;
  h.PM.createApi("DepthsOfDespairScroll").onCustomEvent("interface:closed", ({ player }) => {
    if (player !== opensOnClose) return;
    opensOnClose = null;
    player.getPacketSender().afterInterfaceRemoval(() => player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Something else."))));
  });
  for (const [what, before, left = null] of [
    ["moved away", (f) => f.player.moveTo(new h.core.Location(...FAR))],
    ["another chat opened as it closes", (f) => { opensOnClose = f.player; }, "Something else."],
  ]) {
    const f = actor(t, { tile: beside(LORD), stage: S.ACCORD, items: [[I.ROYAL_ACCORD_OF_TWILL]] });
    await talk(f, talkTo(f, LORD));
    assert.equal(f.player.getInterfaceId(), SCROLL);
    before(f);
    await f.connection.dispatch([{ type: "interface_close" }]);
    h.ticks(f, 2);
    assert.equal(h.shown(f)?.text ?? null, left, what);
  }
});

test("the family after the chest and after the quest: Artur home, thanks all round, and the lost memoir page", async (t) => {
  const says = async (id, value, items = []) => {
    const f = actor(t, { tile: beside(id), stage: value, items });
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    return { f, said: (await talk(f, talkTo(f, id))).map(([line]) => line) };
  };
  assert.equal((await says(OLIVIA, S.ACCORD)).said[0], "Chef Olivia: Thank you for bringing Artur home safe.");
  assert.match((await says(JARVIS, S.ACCORD)).said[0], /^Butler Jarvis: Good day .* I thank you for bringing Artur home\.$/);
  assert.equal((await says(ELENA, S.ACCORD)).said[0], "Elena Hosidius: Thank you for finding our son. You've done this kingdom a great service.");
  assert.equal((await says(ARTUR_AT_HOME, S.ACCORD)).said.at(-1), "Artur Hosidius: You should talk to my father. He will probably want to reward you.");
  assert.equal((await says(ARTUR_AT_HOME, S.COMPLETE)).said.at(-1), "menu: Why is the Accord important?|Goodbye.");
  const PAGE = I.LUNCH_BY_THE_LANCALLIUMS, GIVEN = "Lord Kandur Hosidius: I assume you're after that reward I promised you. Here you go.";
  const lost = await says(LORD, S.COMPLETE, [[I.KHAREDSTS_MEMOIRS]]);
  assert.deepEqual([lost.said.includes(GIVEN), count(lost.f, PAGE)], [true, 1]);
  const full = await says(LORD, S.COMPLETE, [[I.KHAREDSTS_MEMOIRS], ...Array.from({ length: 27 }, () => [I.BUCKET])]);
  assert.deepEqual([full.said.includes(GIVEN), count(full.f, PAGE)], [true, 0]);
  assert.ok(texts(full.f).includes("You need a free inventory slot to take the memoir page."));
  const kept = actor(t, { tile: beside(LORD), stage: S.COMPLETE, items: [[I.KHAREDSTS_MEMOIRS]] });
  kept.player.getBank(0).add(new h.core.Item(PAGE, 1), false);
  assert.ok(!(await talk(kept, talkTo(kept, LORD))).some(([line]) => line === GIVEN), "one in the bank is not lost");
});

// Wiki, Lunch by the Lancalliums and Transcript:Artur Hosidius: after A Kingdom Divided Lord Kandur is gone and the king gives it.
test("after A Kingdom Divided the king (11137) replaces a lost Lunch by the Lancalliums, once, and Artur at home does too", async (t) => {
  const PAGE = I.LUNCH_BY_THE_LANCALLIUMS, PROMISE = "Before you go, my father would have wanted you to have this.";
  const fillers = (amount) => Array.from({ length: amount }, () => [I.BUCKET]);
  const kingdom = (f) => h.quest("a_kingdom_divided").setStage(f.player, h.quest("a_kingdom_divided").completionValue);
  const meet = (id, tile, items = [[I.BOOK_OF_THE_DEAD]]) => {
    const f = actor(t, { tile: [tile[0], tile[1] - 1, tile[2]], stage: S.COMPLETE, items });
    kingdom(f);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    return { f, npc: h.spawn(f, id, tile) };
  };
  const says = async ({ f, npc }) => (await talk(f, () => h.talk(f, npc))).map(([line]) => line);
  const king = (items) => meet(11137, [1621, 3673, 1], items);
  const promised = (said) => said.some((line) => line.endsWith(PROMISE));

  for (const id of [11137, ARTUR_AT_HOME]) {
    const lost = id === 11137 ? king() : meet(id, HOUSE[id]);
    const said = await says(lost);
    assert.ok(said[0].startsWith("PLAYER: Hello there Artur."), said[0]);
    assert.deepEqual([promised(said), count(lost.f, PAGE)], [true, 1], String(id));
    assert.deepEqual([promised(await says(lost)), count(lost.f, PAGE)], [false, 1], "carried: not offered again");
    lost.f.player.getInventory().deleteNumber(PAGE, 1);
    lost.f.player.getBank(0).add(new h.core.Item(PAGE, 1), false);
    assert.deepEqual([promised(await says(lost)), count(lost.f, PAGE)], [false, 0], "banked");
  }
  const worn = king([]);
  worn.f.player.getEquipment().setItem(h.core.Equipment.SHIELD_SLOT, new h.core.Item(I.BOOK_OF_THE_DEAD, 1));
  assert.deepEqual([promised(await says(worn)), count(worn.f, PAGE)], [true, 1], "a worn Book");

  // Put into the book by using it on it.
  const added = king([[I.BOOK_OF_THE_DEAD], [PAGE]]);
  await h.dispatch(added.f, { type: "inventory_use_on", slot: slotOf(added.f, PAGE), itemId: PAGE,
    target: { kind: "inventory", slot: slotOf(added.f, I.BOOK_OF_THE_DEAD), itemId: I.BOOK_OF_THE_DEAD } });
  assert.equal(count(added.f, PAGE), 0, "in the book");
  added.f.player.getDialogueManager().reset();
  const told = await says(added);
  assert.deepEqual([told[0]?.startsWith("PLAYER: Hello there Artur."), promised(told), count(added.f, PAGE)], [true, false, 0], "already in the book");
  assert.equal(promised(await says(king([]))), false, "no book to put it in");

  const dropped = king([[I.BOOK_OF_THE_DEAD], ...fillers(27)]);
  dropped.f.player.getInventory().forceAdd(dropped.f.player, new h.core.Item(PAGE, 1));
  dropped.f.player.getInventory().deleteNumber(I.BUCKET, 1);
  assert.deepEqual([promised(await says(dropped)), count(dropped.f, PAGE)], [false, 0], "on the floor");

  const full = king([[I.BOOK_OF_THE_DEAD], ...fillers(27)]);
  assert.deepEqual([promised(await says(full)), count(full.f, PAGE)], [true, 0]);
  assert.ok(texts(full.f).includes("You need a free inventory slot to take the memoir page."));
  full.f.player.getInventory().deleteNumber(I.BUCKET, 1);
  assert.deepEqual([promised(await says(full)), count(full.f, PAGE)], [true, 1], "with room, later");

  const gone = king();
  await h.talk(gone.f, gone.npc);
  while (!h.shown(gone.f).text.endsWith(PROMISE)) await h.continueLine(gone.f);
  await gone.f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(gone.f, 2);
  assert.equal(count(gone.f, PAGE), 0, "the talk closed on his promise");
});

// --- The chat boxes ------------------------------------------------------------------------------------------

/**
 * Every recorded chat box as live sends it, [the speaker, the head's animation, the text with its row breaks], by talk: the
 * same in A and B, but for the shelf Galana names (A's here). "PlayerName" stands for the player's.
 */
const ME = "PLAYER";
const HELLO = [ME, 567, "Hello."];
const RECORDED_BOXES = [
  ["the start, A t1568-1592", LORD, S.UNSTARTED, ["Anything I can help you with?", "Yes."], [], [
    HELLO,
    ["Lord Kandur Hosidius", 588, "Hello there."],
    [ME, 554, "Anything I can help you with?"],
    ["Lord Kandur Hosidius", 612, "Our family is in dire need of assistance. My eldest son,<br>Artur, has gone missing and we could desperately use<br>some help in finding him."],
    ["Lord Kandur Hosidius", 611, "Would you be willing to assist us? You will be rewarded<br>if you bring him home safe."],
    [ME, 588, "I can help. What do you need me to do?"],
    ["Lord Kandur Hosidius", 590, "Thank you friend. I suggest you begin your search by<br>talking to my family and servants. One of them might<br>know where Artur has gone."],
  ]],
  ["Olivia, A t1608-1655", OLIVIA, S.STARTED, [], [], [
    [ME, 556, "Hello, I'm helping Lord Hosidius find his missing son. I<br>was wondering if you had any idea where he might<br>have gone?"],
    ["Chef Olivia", 610, "I'm sorry, but I don't know anything."],
    [ME, 554, "Are you sure?"],
    ["Chef Olivia", 610, "Well... I err..."],
    [ME, 554, "Err?"],
    ["Chef Olivia", 611, "Oh this is awful. Please don't tell Lord Hosidius. He'll<br>fire me if he finds out."],
    [ME, 589, "Calm down, you have nothing to fear from me. I just<br>want to help find Artur. Do you know where he is?"],
    ["Chef Olivia", 610, "Artur and I, we're..."],
    [ME, 554, "You're in love aren't you?"],
    ["Chef Olivia", 610, "Yes..."],
    [ME, 588, "Well don't worry, your secret is safe with me."],
    ["Chef Olivia", 612, "Thank you. Before he went missing, Artur told me he<br>was going to find the original copy of the Royal Accord<br>of Twill. That's where he will have gone."],
    ["Chef Olivia", 612, "He's been spending a lot of time in the Arceuus Library<br>recently, researching the Accord. He mentioned a<br>librarian called Galana. Maybe she can help you."],
    [ME, 588, "Thank you."],
    ["Chef Olivia", 610, "Please bring Artur back."],
  ]],
  ["Galana, A t1790-1834", GALANA, S.OLIVIA, [], [], [
    ["Galana", 554, "Do you need something?"],
    [ME, 555, "I'm looking for information on the Royal Accord of<br>Twill."],
    ["Galana", 590, "The Royal Accord of Twill was signed by the heads of<br>Kourend's five houses, known then as the Royal Lords.<br>This was over a thousand years ago."],
    ["Galana", 589, "The Accord declared that they would take over rulership<br>of Great Kourend from the Council of Elders."],
    ["Galana", 590, "For many years after the Accord was signed, the Royal<br>Lords took it in turns to rule the kingdom. Each of<br>them ruled for ten years in turn."],
    ["Galana", 591, "Those practices have long since been abolished though<br>and Kourend is now ruled by the Kourend Council.<br>The original Accord has since been lost, but copies still<br>exist in this library."],
    [ME, 554, "What if I wanted to find the original?"],
    ["Galana", 590, "Many have tried and failed. You would likely have no<br>better luck. However, if it interests you, you might wish<br>to read The Envoy to Varlamore, by Deryk Paulson."],
    ["Galana", 588, "It details how the original Accord was lost."],
    [ME, 554, "Do you know where I can find the book?"],
    ["Galana", 562, "Try the top floor, central area."],
    [ME, 567, "Thank you."],
  ]],
  ["Artur, A t2276-2318", ARTUR, S.READ, [], [], [
    ["Artur Hosidius", 588, "Hello. I wasn't expecting to see anyone else down here."],
    [ME, 554, "Are you Artur Hosidius?"],
    ["Artur Hosidius", 554, "That's me. Who are you?"],
    [ME, 589, "I'm PlayerName. Your father sent me to find you. He's<br>worried about you."],
    ["Artur Hosidius", 589, "He really shouldn't worry, I'm fine. I'll head home as<br>soon as I've finished here."],
    [ME, 589, "Well could I help speed things along in some way? I<br>promised him I'd get you home."],
    ["Artur Hosidius", 590, "Now that you mention it, I could use some help.<br>There's a chest in the next cave with something<br>important in it. It's got a big snake guarding it though."],
    [ME, 555, "By something important do you mean the Royal Accord<br>of Twill?"],
    ["Artur Hosidius", 554, "How did you know that?"],
    [ME, 554, "How do you think I found you?"],
    ["Artur Hosidius", 557, "Oh. Well as you already seem to know, yes I'm here<br>looking for the Royal Accord of Twill. I think it's in that<br>chest, but the snake is in the way. Could you kill it for<br>me?"],
    [ME, 554, "Can't you do it yourself?"],
    ["Artur Hosidius", 588, "I tried, but I'm not very good at fighting."],
    [ME, 588, "Typical. Fine, I'll kill the snake. Just wait here."],
  ]],
  ["the hand-in, A t2526-2541", LORD, S.ACCORD, [], ["ROYAL_ACCORD_OF_TWILL"], [
    HELLO,
    ["Lord Kandur Hosidius", 568, "Hello there. Artur is safely back home again. I hear we<br>have you to thank for that."],
    [ME, 588, "All in a days work."],
    ["Lord Kandur Hosidius", 589, "He also said that you managed to recover the original<br>copy of the Royal Accord of Twill."],
    [ME, 588, "I did. I assume you'll be wanting it."],
    ["Lord Kandur Hosidius", 589, "Yes. I'll make sure it's well looked after. Now as for<br>that reward I promised."],
  ]],
];

/** Every chat box sent from here on: [the speaker, the head's animation, the text as the client breaks it]. */
function watchBoxes(t, f) {
  const sender = f.player.getPacketSender(), boxes = [];
  const send = { animation: sender.sendInterfaceAnimation.bind(sender), text: sender.sendString.bind(sender) };
  let animation = null, name = null;
  t.mock.method(sender, "sendInterfaceAnimation", (uid, id) => {
    if (uid === ((231 << 16) | 2) || uid === ((217 << 16) | 2)) animation = id;
    return send.animation(uid, id);
  });
  t.mock.method(sender, "sendString", (text, uid) => {
    const [group, child] = [uid >> 16, uid & 0xffff];
    if ((group === 231 || group === 217) && child === 4) name = group === 217 ? ME : text;
    // Live breaks every line itself; the client here breaks what comes unbroken, by the same widths.
    if ((group === 231 || group === 217) && child === 6) boxes.push([name, animation, text.includes("<br>") ? text : h.core.ChatTextLayout.wrap(text).join("<br>")]);
    return send.text(text, uid);
  });
  return boxes;
}

for (const [label, who, value, picks, items, expected] of RECORDED_BOXES) {
  test(`the recorded chat boxes, heads and row breaks: ${label}`, async (t) => {
    layOut(LAYOUT_A);
    let f, npc;
    if (who === ARTUR) {
      f = await descend(t, { stage: value });
      npc = chamberNpc(f, ARTUR);
      const spot = npc.getLocation();
      f.player.moveTo(new h.core.Location(spot.getX(), spot.getY() - 1, 0));
      h.ticks(f, 2);
    } else {
      f = actor(t, { tile: beside(who), stage: value, items: items.map((name) => [I[name]]) });
      npc = h.spawn(f, who, HOUSE[who]);
    }
    const boxes = watchBoxes(t, f);
    await talk(f, () => h.talk(f, npc), picks);
    // The row breaks of the line with the player's own name are that name's.
    const plain = (rows) => rows.map(([speaker, head, text]) => (text.startsWith("I'm ") && speaker === ME
      ? [speaker, head, text.replaceAll("<br>", " ").replace("PlayerName", f.player.getDisplayName())] : [speaker, head, text]));
    assert.deepEqual(plain(boxes), plain(expected));
    if (who === LORD) {
      const heads = f.calls.filter((call) => call.name === "sendNpcHeadOnInterface").map((call) => call.args[0]);
      assert.ok(heads.length > 0 && heads.every((id) => id === LORD), `heads ${heads}`);
    }
  });
}

test("each recorded line has its head in the quest's table, and the table no other line", () => {
  const table = require("../plugins/quests/depthsofdespair/Heads.DepthsOfDespair");
  const byTalk = { [LORD]: "Lord Kandur Hosidius", [OLIVIA]: "Chef Olivia", [GALANA]: "Galana", [ARTUR]: "Artur Hosidius" };
  const recorded = {};
  for (const [, who, , , , rows] of [...RECORDED_BOXES, [null, LORD, 0, [], [], [["Lord Kandur Hosidius", 554, "Is there anything else I can do for you?"]]]]) {
    const talks = recorded[byTalk[who]] ??= { npc: {}, player: {} };
    for (const [speaker, head, text] of rows) {
      const words = text.replaceAll("<br>", " ").replace("PlayerName", "[player name]").replace("top floor, central area", "[top/middle/bottom] floor, [north/south] [eastern/western] bay");
      talks[speaker === ME ? "player" : "npc"][words] = head;
    }
  }
  assert.deepEqual(table, recorded);
});

test("A t2547, B t1276: the Lord's last question has its recorded head", async (t) => {
  const f = actor(t, { tile: beside(LORD), stage: S.ACCORD, items: [[I.ROYAL_ACCORD_OF_TWILL]] });
  await talk(f, talkTo(f, LORD));
  const boxes = watchBoxes(t, f);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.tick(f);
  assert.deepEqual(boxes, [["Lord Kandur Hosidius", 554, "Is there anything else I can do for you?"]]);
});

test("A t2544, B t1274: the reward scroll: jingle 152, the Accord at zoom 400 on 78,128 and the four recorded lines", async (t) => {
  const f = actor(t, { tile: beside(LORD), stage: S.ACCORD, items: [[I.ROYAL_ACCORD_OF_TWILL]] });
  const sender = f.player.getPacketSender(), jingles = [], places = [];
  const jingle = sender.sendJingle.bind(sender), place = sender.sendInterfacePosition.bind(sender);
  t.mock.method(sender, "sendJingle", (...args) => { jingles.push(args); return jingle(...args); });
  t.mock.method(sender, "sendInterfacePosition", (...args) => { places.push(args); return place(...args); });
  await talk(f, talkTo(f, LORD));
  assert.deepEqual([jingles, places], [[[152, 6325]], [[(SCROLL << 16) | 5, 78, 128]]]);
  const rows = new Map(f.calls.filter((c) => c.name === "sendString").map((c) => [c.args[1], c.args[0]]));
  assert.equal(rows.get((SCROLL << 16) | 4), "You have completed The Depths of Despair!");
  assert.deepEqual([9, 10, 11, 12, 13].map((child) => rows.get((SCROLL << 16) | child)), ["1 Quest Point", "4,000 Coins", "1,500 Agility XP", "A Memoir Page", ""]);
  const items = f.calls.filter((c) => c.name === "sendItemOnInterfaces" && c.args[0] === ((SCROLL << 16) | 5));
  assert.deepEqual(items.map((c) => c.args.slice(1, 3)), [[I.ROYAL_ACCORD_OF_TWILL, 400]]);
});
