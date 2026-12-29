// Dream Mentor: a Potion of Shared Dreaming lost before the first dream is replaced. Cyrisus by the brazier sends the
// player to the Oneiromancer for another vial (transcript "Talking to Cyrisus next to the brazier"), and her talk for
// that is "Getting a new dream vial if lost".
const assert = require("node:assert/strict");
const test = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "dream_mentor";

const VIAL = 22;
const POTION = 24;
const EMPTY = 11151;
const HERB = 11153;
const DREAM_POTION = 11154;
const GROUND_ASTRAL = 11155;
const SEAL_OF_PASSAGE = 9083;
const AT = [2151, 3867, 0];
const ONEIROMANCER = [2151, 3868, 0];

test.before(() => h.setup([[2151, 3868]]));
test.after(() => h.teardown());

const amount = (f, id) => f.player.getInventory().getAmount(id);
async function askAboutCyrisus(t, options) {
  const f = h.actor(t, { at: AT, done: [], ...options, items: [SEAL_OF_PASSAGE, ...(options.items ?? [])] });
  const npc = h.spawn(f, h.core.NpcIdentifiers.ONEIROMANCER, ONEIROMANCER);
  const said = await h.converse(f, () => h.talk(f, npc), ["Cyrisus."]);
  return { f, said: said.join("\n") };
}

test("with the potion lost she gives another vial, and it brews into a potion again", async (t) => {
  const { f, said } = await askAboutCyrisus(t, { stage: POTION });
  assert.match(said, /Any chance you have a vial you can give me\?/);
  assert.equal(amount(f, EMPTY), 1);
  assert.equal(h.stage(f), POTION);

  f.player.getInventory().deleteNumber(EMPTY, 1);
  f.player.getInventory().adds(HERB, 1);
  f.player.getInventory().adds(GROUND_ASTRAL, 1);
  const items = f.player.getInventory().getItems();
  const [dust, vial] = [GROUND_ASTRAL, HERB].map((id) => items.findIndex((item) => item?.getId() === id));
  h.PM.emitItemOnItem({ player: f.player, usedItem: items[dust], usedItemId: GROUND_ASTRAL, usedItemSlot: dust,
    usedWithItem: items[vial], usedWithItemId: HERB, usedWithItemSlot: vial, handled: false });
  assert.equal(amount(f, DREAM_POTION), 1);
  assert.equal(h.stage(f), POTION);
});

test("with the new vial not yet brewed she repeats the ingredients and gives no second one", async (t) => {
  const { f, said } = await askAboutCyrisus(t, { stage: POTION, items: [EMPTY] });
  assert.match(said, /Water, an astral rune and goutweed\./);
  assert.equal(amount(f, EMPTY), 1);
});

test("with the potion held she answers as before and gives nothing", async (t) => {
  const { f, said } = await askAboutCyrisus(t, { stage: POTION, items: [DREAM_POTION] });
  assert.match(said, /we have the Potion of Shared Dreaming/);
  assert.equal(amount(f, EMPTY), 0);
});

test("a vial lost before the potion is made is still replaced", async (t) => {
  const { f } = await askAboutCyrisus(t, { stage: VIAL });
  assert.equal(amount(f, EMPTY), 1);
});
