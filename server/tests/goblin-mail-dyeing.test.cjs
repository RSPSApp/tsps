// Run after `yarn build`: node --test tests/goblin-mail-dyeing.test.cjs
// Dyeing goblin mail as recorded: rsprox.com d197c6b7 (revision 241, ticks 1501 and 1503), d6cfc3ea (revision 241,
// ticks 489 and 494) and rsprox 1694 (revision 226, ticks 1001, 1724, 1755, 1789 and 1822).
// Every plugin is loaded and each use is the client's own packet.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DYES = ["YELLOW", "BLUE", "ORANGE", "PURPLE", "BLACK"];
const DYE_SOUND = 2392;
let core, I;
const dye = (colour) => I[`${colour}_DYE`];
const mail = (colour) => (colour === "PLAIN" ? I.GOBLIN_MAIL : I[`${colour}_GOBLIN_MAIL`]);

before(async () => {
  h.key = "goblin_diplomacy";
  await h.setup([[3222, 3218]]);
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

/** A player with these items in these slots. */
function holding(t, slots) {
  const f = h.actor(t, { at: [3222, 3218, 0], done: [] });
  h.tick(f);
  for (const [slot, item] of Object.entries(slots)) {
    f.player.getInventory().setItem(Number(slot), typeof item === "number" ? new core.Item(item, 1) : item);
  }
  f.calls.length = 0;
  f.messages.length = 0;
  return f;
}
const idAt = (f, slot) => f.player.getInventory().getItems()[slot]?.getId() ?? -1;
const held = (f) => Object.fromEntries(f.player.getInventory().getItems()
  .map((item, slot) => [slot, item?.getId() ?? -1]).filter(([, id]) => id > 0));
const sounds = (f) => f.calls.filter((call) => call.name === "sendSoundEffect").map((call) => call.args[0]);
const useOn = (f, slot, target) => ({
  type: "inventory_use_on", slot, itemId: idAt(f, slot), target: { kind: "inventory", slot: target, itemId: idAt(f, target) },
});
async function use(f, slot, target) {
  await f.connection.dispatch([useOn(f, slot, target)]);
  h.tick(f);
}
function preset(id) {
  const item = new core.Item(id, 1);
  for (const meta of [core.Item.UNTRADEABLE_META, core.Item.UNBANKABLE_META, core.Item.PRESET_META]) item.setMetaValue(meta, true);
  return item;
}

test("the recorded dyes, in the recorded slots", async (t) => {
  // [recording, tick, dye, its slot, mail, its slot, which was used on which]
  for (const [source, colour, dyeSlot, from, mailSlot, mailFirst] of [
    ["d197c6b7 tick 1501", "BLUE", 0, "PLAIN", 4], ["d197c6b7 tick 1503", "ORANGE", 2, "PLAIN", 3],
    ["d6cfc3ea tick 489", "BLUE", 2, "PLAIN", 3, true], ["d6cfc3ea tick 494", "ORANGE", 6, "PLAIN", 4, true],
    ["1694 tick 1001", "BLACK", 17, "PLAIN", 9], ["1694 tick 1724", "YELLOW", 12, "WHITE", 27],
    ["1694 tick 1755", "BLUE", 13, "YELLOW", 27], ["1694 tick 1789", "ORANGE", 14, "BLUE", 27],
    ["1694 tick 1822", "PURPLE", 16, "ORANGE", 27],
  ]) {
    const f = holding(t, { [dyeSlot]: dye(colour), [mailSlot]: mail(from) });
    await (mailFirst ? use(f, mailSlot, dyeSlot) : use(f, dyeSlot, mailSlot));
    assert.deepEqual(held(f), { [mailSlot]: mail(colour) }, `${source}: the mail keeps its slot`);
    assert.deepEqual(f.messages.map(({ text, type }) => [text, type]),
      [[`You dye the goblin mail ${colour.toLowerCase()}.`, undefined]], `${source}: a game message`);
    assert.deepEqual(sounds(f), [DYE_SOUND], source);
  }
});

test("the five dyes on every goblin mail except pink, both ways round", async (t) => {
  const mails = ["PLAIN", ...DYES, "RED", "GREEN", "WHITE"];
  assert.equal(new Set(mails.map(mail)).size, 9);
  for (const colour of DYES) for (const from of mails) for (const [slot, target] of [[2, 5], [5, 2]]) {
    const f = holding(t, { 2: dye(colour), 5: mail(from) });
    await use(f, slot, target);
    const what = `${colour} dye on ${from} mail`;
    if (colour === from) {
      assert.deepEqual(held(f), { 2: dye(colour), 5: mail(from) }, `${what}: nothing is used up`);
      assert.deepEqual(sounds(f), [], what);
    } else {
      assert.deepEqual(held(f), { 5: mail(colour) }, what);
      assert.deepEqual(sounds(f), [DYE_SOUND], what);
    }
  }
});

// Pins main's behaviour, a known gap and not what live does: the Wiki makes red, green and pink mail with these dyes.
test("as on main: red, green and pink dye on brown mail, and blue dye on pink mail, change nothing", async (t) => {
  for (const [colour, from] of [["RED", "PLAIN"], ["GREEN", "PLAIN"], ["PINK", "PLAIN"], ["BLUE", "PINK"]]) {
    const slots = { 2: dye(colour), 5: mail(from) };
    assert.ok(slots[2] > 0 && slots[5] > 0);
    const f = holding(t, slots);
    await use(f, 2, 5);
    const what = `${colour} dye on ${from} mail`;
    assert.deepEqual(held(f), slots, what);
    assert.deepEqual(f.messages.map(({ text }) => text), ["Nothing interesting happens."], what);
    assert.deepEqual(sounds(f), [], what);
  }
});

test("a preset dye or mail makes nothing", async (t) => {
  for (const colour of DYES) for (const slots of [
    { 0: preset(dye(colour)), 1: I.GOBLIN_MAIL }, { 0: dye(colour), 1: preset(I.GOBLIN_MAIL) },
  ]) {
    const f = holding(t, slots);
    await use(f, 0, 1);
    assert.deepEqual(held(f), { 0: dye(colour), 1: I.GOBLIN_MAIL }, `${colour} dye`);
    assert.equal(f.messages.at(-1).text, "Preset items cannot be used for this.");
  }
});

test("one dye colours one mail, even with two uses in a tick", async (t) => {
  const f = holding(t, { 0: I.BLUE_DYE, 1: I.GOBLIN_MAIL, 2: I.GOBLIN_MAIL });
  await f.connection.dispatch([useOn(f, 0, 1), useOn(f, 0, 2)]);
  h.tick(f);
  assert.deepEqual(held(f), { 1: I.BLUE_GOBLIN_MAIL, 2: I.GOBLIN_MAIL });
});
