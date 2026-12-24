// node --test tests/akd-shack-crates.test.cjs   (after yarn build)
// A Kingdom Divided, the shack by the Farming Guild, against rsprox 243/970867 (ticks 6822-6845 and 8382-8396). The tatty note under the
// bed is a clue the quest never asks for: Quest Helper goes straight to the crates.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "a_kingdom_divided";
const SHACK = [1285, 3762, 0], CRATES = [42456, [1281, 3763]], BED = [34501, [1287, 3762]], TATTY_NOTE = 23007;

before(() => h.setup([[1281, 3763], [1186, 10264]], { definitions: true }));
after(h.teardown);

const actor = (t, stage = 78) => h.actor(t, { stage, at: SHACK });
const y = (f) => f.player.getLocation().getY();

const descentMessages = (f) => f.messages.filter((m) => m.text.startsWith("You climb")).map(({ type, text }) => [type, text]);

test("the crates lead to the basement without a look under the bed", async (t) => {
  const f = actor(t);
  await h.clickObject(f, ...CRATES);
  assert.deepEqual(h.shown(f), { who: "menu", text: "Climb through it.|Leave it alone.", title: "There's a trapdoor hidden under the crates." });
  await h.choose(f, "Climb through it.");
  assert.ok(y(f) > 10000);
  assert.equal(h.stage(f), 82);
  assert.deepEqual(descentMessages(f), []);
});

test("after the research notes the crates lead straight to Fullore", async (t) => {
  const f = actor(t, 106);
  await h.clickObject(f, ...CRATES);
  assert.ok(y(f) > 10000);
  assert.equal(h.stage(f), 106);
  assert.deepEqual(descentMessages(f), [[h.core.ChatType.SPAM, "You climb through the hidden trapdoor."]]);
  assert.deepEqual(h.shown(f), { who: "Commander Fullore", text: "You're back.", npcId: 10923 });
});

test("Leave it alone keeps the player in the shack", async (t) => {
  const f = actor(t);
  await h.converse(f, () => h.clickObject(f, ...CRATES), ["Leave it alone."]);
  assert.ok(y(f) < 4000);
  assert.equal(h.stage(f), 78);
});

test("before the last note is read the trapdoor stays shut", async (t) => {
  const f = actor(t, 76);
  await h.clickObject(f, ...CRATES);
  assert.equal(h.shown(f), null);
  assert.ok(y(f) < 4000);
});

test("the bed gives the note, which opens as live's", async (t) => {
  const f = actor(t);
  await h.clickObject(f, ...BED);
  assert.equal(h.shown(f)?.text, "You find a tatty note under the bed.");
  assert.equal(f.player.getInventory().getAmount(TATTY_NOTE), 1);
  await h.continueLine(f);
  const slot = f.player.getInventory().getSlotForItemId(TATTY_NOTE);
  await h.dispatch(f, { type: "inventory_action", itemId: TATTY_NOTE, slot, widgetId: 3214, option: "Read" });
  const lines = f.calls.filter((c) => c.name === "sendString" && c.args[1] >> 16 === 291).map((c) => c.args[0]);
  assert.equal(lines.length, 12);
  assert.equal(lines[2], "I don't know if you'll ever be in a position where you");
  assert.equal(lines.at(-1), "L.O.");
});