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
  h.ticks(f, 2); // the basement's scene puts the player there two ticks into its fade
  assert.ok(y(f) > 10000);
  assert.equal(h.stage(f), 82);
  assert.deepEqual(descentMessages(f), []);
});

async function inspectReturn(f) {
  await h.dispatch(f, { type: "object_option", id: CRATES[0], x: 1281, y: 3763, clickType: 1 });
  for (let i = 0; i < 8 && !descentMessages(f).length; i++) h.tick(f);
  assert.ok(f.player.getMovementQueue().isMovementBlocked());
  assert.equal(busy(f), 1);
}

const varbit = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).at(-1)?.args[1];
const busy = (f) => varbit(f, 12393);
const tile = (at) => [at.getX(), at.getY()];

test("after the research notes the crates lead straight to Fullore", async (t) => {
  const f = actor(t, 106);
  await inspectReturn(f);
  h.ticks(f, 2);
  assert.deepEqual(tile(f.player.getLocation()), [1185, 10265]);
  h.ticks(f, 2);
  for (const x of [1186, 1187, 1188]) {
    await f.connection.dispatch([{ type: "move", worldX: 1184, worldY: 10265, modifierFlags: 0, run: true }]);
    h.tick(f);
    assert.deepEqual(tile(f.player.getLocation()), [x, 10265]);
  }
  h.tick(f);
  assert.deepEqual(tile(f.player.getPositionToFace()), [1188, 10263]);
  h.tick(f);
  assert.equal(h.shown(f)?.text ?? "", "");
  h.tick(f);
  assert.equal(h.stage(f), 106);
  assert.deepEqual(descentMessages(f), [[h.core.ChatType.SPAM, "You climb through the hidden trapdoor."]]);
  assert.deepEqual(h.shown(f), { who: "Commander Fullore", text: "You're back.", npcId: 10923 });
  await reachFuneral(f);
  for (let i = 0; i < 40 && h.shown(f)?.text !== "You too."; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "You too.");
  assert.equal(varbit(f, 542), 1);
  assert.equal(busy(f), 1);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  await h.continueLine(f);
  if (h.stage(f) === 108) h.tick(f);
  assert.equal(h.stage(f), 110);
  h.ticks(f, 2);
  assert.deepEqual(tile(f.player.getLocation()), [1273, 3760]);
  assert.equal(varbit(f, 542), 0);
  assert.equal(busy(f), 1);
  h.ticks(f, 3);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(busy(f), 0);
});

async function reachFuneral(f) {
  for (let i = 0; i < 50 && h.stage(f) === 106; i++) await h.continueLine(f);
  assert.equal(h.stage(f), 108);
  h.ticks(f, 2);
  assert.deepEqual(tile(f.player.getLocation()), [1274, 3760]);
  h.ticks(f, 34);
  assert.match(h.shown(f)?.text, /^Back when I was a girl/);
}

test("interrupting the funeral leaves the return available", async (t) => {
  const f = actor(t, 106);
  await inspectReturn(f);
  h.ticks(f, 10);
  await reachFuneral(f);
  f.player.getDialogueManager().reset();
  h.ticks(f, 6);
  assert.equal(h.stage(f), 108);
  assert.equal(busy(f), 0);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual(tile(f.player.getLocation()), [1274, 3760]);
});

test("leaving the return scene cancels the walk and restores controls", async (t) => {
  const f = actor(t, 106);
  await inspectReturn(f);
  h.ticks(f, 3);
  f.player.moveTo(new h.core.Location(1300, 3762, 0));
  h.ticks(f, 10);
  assert.deepEqual(tile(f.player.getLocation()), [1300, 3762]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(busy(f), 0);
  assert.equal(h.shown(f), null);
  assert.equal(h.stage(f), 106);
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