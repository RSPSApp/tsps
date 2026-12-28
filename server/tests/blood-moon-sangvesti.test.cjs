// Run after `yarn build`: node --test tests/blood-moon-sangvesti.test.cjs
//
// The Blood Moon Rises in Sangvesti, clicked as packets with every plugin loaded, against rsprox 4288: the bank's
// trapdoor is unlocked by the first click and climbed through by the second (ticks 15611-15618).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const TRAPDOOR = 61848, CHEST = 61807;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2579, 7830], [2581, 7844], [2588, 7855]], { definitions: true });
});
after(() => h.teardown());

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const hunt = (f) => f.player.getAttribute(`${Q}blood-hunt`) ?? {};
const texts = (f) => f.messages.map((m) => m.text);

test("the bank trapdoor is unlocked by one click and climbed by the next, and the chest below opens", async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const f = h.actor(t, { at: [2580, 7831, 0], stage: 50, items: [I.TRAPDOOR_KEY],
    attributes: { [`${Q}blood-hunt`]: { nativeStage: 84, bankDoorUnlocked: true, innerBankDoorUnlocked: true, bankCrank: true, bankCrankStarted: true, bankCrankTurns: 10 } } });
  h.ticks(f, 2);
  await h.dispatch(f, { type: "object_option", id: TRAPDOOR, x: 2579, y: 7830, clickType: 1 });
  h.ticks(f, 6);
  assert.ok(at(f)[1] < 7835, "still in the bank");
  assert.equal(hunt(f).trapdoorUnlocked, true);
  assert.equal(f.player.getInventory().contains(I.TRAPDOOR_KEY), false, "the key is used up");
  assert.deepEqual(texts(f).filter((text) => /trapdoor/.test(text)),
    ["You unlock the trapdoor using the trapdoor key.", "Seeing no further use for the trapdoor key, you discard it."]);

  await h.dispatch(f, { type: "object_option", id: TRAPDOOR, x: 2579, y: 7830, clickType: 1 });
  h.ticks(f, 6);
  assert.deepEqual(at(f), [2581, 7844, 0], "in the chapel behind the bank");
  assert.deepEqual(texts(f).filter((text) => /tunnel/.test(text)), ["You climb through the long, dark tunnel."]);

  await h.dispatch(f, { type: "object_option", id: CHEST, x: 2576, y: 7846, clickType: 1 });
  h.ticks(f, 12);
  // The chest's lock is the 809 combination lock (Blood_moon_rises_p1.txt line 99297), opened with 351,580 (line 99442).
  assert.equal(f.player.getInterfaceId(), 809, "the chest asks for its code");
  f.player.getEnteredAmountAction().execute(351580);
  h.ticks(f, 2);
  assert.equal(hunt(f).chestOpen, true);
  assert.equal(f.player.getInventory().contains(h.core.ItemIdentifiers.JOVKAI_KEY), true, "the chest gives its key");
  assert.equal(h.shown(f)?.text, "You unlock the chest and find a key. You take it.", "with the recorded box (p1 line 99449)");
});

test("a player the old trapdoor had already carried through can open the chest", async (t) => {
  const f = h.actor(t, { at: [2581, 7844, 0], stage: 50,
    attributes: { [`${Q}blood-hunt`]: { nativeStage: 84, bankCrank: true, bankCrankStarted: true, bankCrankTurns: 10, trapdoorUnlocked: true } } });
  h.ticks(f, 1);
  await h.dispatch(f, { type: "object_option", id: CHEST, x: 2576, y: 7846, clickType: 1 });
  h.ticks(f, 12);
  assert.equal(f.player.getInterfaceId(), 809, "the chest asks for its code");
});

test("without the key the trapdoor stays shut", async (t) => {
  const f = h.actor(t, { at: [2580, 7831, 0], stage: 50, attributes: { [`${Q}blood-hunt`]: { nativeStage: 84, bankCrank: true, bankCrankStarted: true, bankCrankTurns: 10 } } });
  h.ticks(f, 1);
  await h.dispatch(f, { type: "object_option", id: TRAPDOOR, x: 2579, y: 7830, clickType: 1 });
  h.ticks(f, 6);
  assert.ok(at(f)[1] < 7835, "still in the bank");
  assert.match(texts(f).join("|"), /The trapdoor is locked\./);
});
