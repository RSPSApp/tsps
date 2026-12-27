// Run after `yarn build`: node --test tests/land-of-the-goblins-temple-throw-out.test.cjs
// A goblin caught in the Goblin Temple: putting an amulet on (rsprox 1702 ticks 4552-4558, revision 226) and a
// house-portal teleport (rsprox 1694 ticks 1279-1285). Every plugin is loaded, on the real cache and map, and the
// item is put on or broken by the client's own packet.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const KEYS_STAGE = 34, GOBLIN_FORM_BIT = 1 << 6, GOBLIN_FORM_VARBIT = 13612;
const HALL = [3741, 4320, 0], STAIRS = [2581, 9851];
const TEXT = "You are caught and thrown out of the Goblin Temple.";
let core;

before(async () => {
  h.key = "land_of_the_goblins";
  await h.setup([[3744, 4320], [2581, 9851], [3213, 3424], [3222, 3218]]);
  core = h.core;
});
after(() => h.teardown());

/** A goblin (or with `bits` 0 a human) who has just logged in at `at` carrying `items`. */
function goblin(t, items, at = HALL, bits = GOBLIN_FORM_BIT) {
  const f = h.actor(t, { stage: KEYS_STAGE, at, done: [], attributes: { "land-of-the-goblins:migration": 3, "quest.land_of_the_goblins.bits": bits } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  for (const item of items) f.player.getInventory().adds(core.ItemIdentifiers[item], 1);
  h.ticks(f, 2);
  f.calls.length = 0;
  return f;
}
const where = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const form = (f) => f.player.getPacketSender().getVarbit(GOBLIN_FORM_VARBIT) ?? 0;
const boxes = (f) => f.messages.filter(({ text }) => text === TEXT).length;
const use = (f, name, option) => {
  const itemId = core.ItemIdentifiers[name];
  return f.connection.dispatch([{ type: "inventory_action", widgetId: option === "Wear" ? 3214 : 149 << 16, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option }]);
};
const walk = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);

test("an amulet put on: the form ends at once, the box three ticks later, the foot of the stairs two after", async (t) => {
  const f = goblin(t, ["GHOSTSPEAK_AMULET"]);
  assert.equal(form(f), 1);
  await use(f, "GHOSTSPEAK_AMULET", "Wear");
  h.tick(f); // 4552
  assert.equal(f.player.getEquipment().getItems()[core.Equipment.AMULET_SLOT].getId(), core.ItemIdentifiers.GHOSTSPEAK_AMULET);
  assert.deepEqual([form(f), boxes(f)], [0, 0]);
  h.ticks(f, 2);
  assert.equal(boxes(f), 0);
  h.tick(f); // 4555
  assert.deepEqual([boxes(f), h.shown(f), where(f)], [1, null, HALL.slice(0, 2)], "a box without a continue");
  h.ticks(f, 2); // 4557
  assert.deepEqual(where(f), STAIRS);
  h.tick(f); // 4558
  assert.deepEqual([boxes(f), h.shown(f).text], [2, TEXT]);
  await h.continueLine(f);
  await walk(f, [2581, 9849]);
  h.ticks(f, 5);
  assert.deepEqual(where(f), [2581, 9849], "free to walk again");
});

test("a teleport is called off and the goblin thrown out, the form ending with the box", async (t) => {
  const f = goblin(t, ["VARROCK_TELEPORT"]);
  await use(f, "VARROCK_TELEPORT", "Break");
  h.ticks(f, 3); // the click on the first, then 1279-1281
  assert.deepEqual([form(f), boxes(f), f.player.getInventory().getAmount(core.ItemIdentifiers.VARROCK_TELEPORT)], [1, 0, 1]);
  h.tick(f); // 1282
  assert.deepEqual([form(f), boxes(f)], [0, 1]);
  h.ticks(f, 8);
  assert.deepEqual([where(f), boxes(f)], [STAIRS, 2], "never in Varrock");
});

test("goblin mail put on, and an amulet put on by a human in the temple, are left alone", async (t) => {
  const mail = goblin(t, ["BLACK_GOBLIN_MAIL"]);
  await use(mail, "BLACK_GOBLIN_MAIL", "Wear");
  h.ticks(mail, 8);
  assert.deepEqual([form(mail), where(mail), boxes(mail)], [1, HALL.slice(0, 2), 0]);

  const human = goblin(t, ["GHOSTSPEAK_AMULET"], HALL, 0);
  assert.equal(form(human), 0);
  await use(human, "GHOSTSPEAK_AMULET", "Wear");
  h.ticks(human, 8);
  assert.equal(human.player.getEquipment().getItems()[core.Equipment.AMULET_SLOT].getId(), core.ItemIdentifiers.GHOSTSPEAK_AMULET);
  assert.deepEqual([where(human), boxes(human)], [HALL.slice(0, 2), 0]);
});

test("in the crypt an amulet put on only ends the form: no throw-out (Wiki quest page)", async (t) => {
  const f = goblin(t, ["GHOSTSPEAK_AMULET"], [3742, 4385, 0]);
  assert.equal(form(f), 1);
  await use(f, "GHOSTSPEAK_AMULET", "Wear");
  h.tick(f);
  assert.equal(form(f), 0);
  h.ticks(f, 8);
  assert.equal(f.player.getEquipment().getItems()[core.Equipment.AMULET_SLOT].getId(), core.ItemIdentifiers.GHOSTSPEAK_AMULET);
  assert.deepEqual([where(f), boxes(f)], [[3742, 4385], 0]);
});

test("a death or a logout before the stairs: the dead are left, the logged out saved at the stairs", async (t) => {
  const dead = goblin(t, ["GHOSTSPEAK_AMULET"]);
  await use(dead, "GHOSTSPEAK_AMULET", "Wear");
  h.ticks(dead, 4);
  dead.player.isDying = true;
  h.ticks(dead, 3);
  assert.deepEqual(where(dead), HALL.slice(0, 2));

  for (const wait of [1, 4, 5]) {
    const f = goblin(t, ["GHOSTSPEAK_AMULET"]);
    await use(f, "GHOSTSPEAK_AMULET", "Wear");
    h.ticks(f, wait);
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    assert.deepEqual(where(f), STAIRS, `${wait} ticks in`);
  }
});
