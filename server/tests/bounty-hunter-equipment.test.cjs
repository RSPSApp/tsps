// Run after `yarn build`: node --test tests/bounty-hunter-equipment.test.cjs
// Bounty Hunter's equipment by real clicks: Activate and Uncharge on Ancient Warriors' equipment (bh), and the imbue
// scrolls with Dismantle (Wiki: Vesta's longsword (bh), Dark bow (bh), Abyssal dagger (bh) and the rest).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const { activated, imbued } = require("../plugins/items/data/bounty-hunter-death.json");

const TILE = [3222, 3230];
const MAX_STACK = 2147483647;
let core, I;
before(async () => { ({ core } = await World.start([TILE])); I = core.ItemIdentifiers; });
after(() => World.stop());

function holding(t, ...items) {
  const it = World.player(t, TILE);
  for (const [id, amount = 1] of items) it.getInventory().adds(id, amount);
  return it;
}
const held = (it) => it.getInventory().getValidItems().map((item) => [item.getId(), item.getAmount()]).sort(([a], [b]) => a - b);
const sorted = (...items) => items.map(([id, amount = 1]) => [id, amount]).sort(([a], [b]) => a - b);
const answer = (it, option) => assert.equal(it.getDialogueManager().handleResume(core.OptionDialogue.OPTIONS_WIDGET_ID, option), true, "the question is open");

async function click(it, id, option) {
  await World.clickItem(it, id, option);
  World.tick(2);
}

test("every piece is activated for its coins and uncharged for all of them", async (t) => {
  for (const { coins, items } of activated) {
    for (const name of items) {
      const [active, inactive] = [I[name], I[`${name}INACTIVE_`]];
      const it = holding(t, [inactive], [I.COINS, coins + 1]);
      await click(it, inactive, "Activate");
      assert.deepEqual(held(it), sorted([inactive], [I.COINS, coins + 1]), `${name}: nothing is paid before the answer`);
      answer(it, 1);
      assert.deepEqual(held(it), sorted([active], [I.COINS, 1]), name);
      await click(it, active, "Uncharge");
      assert.deepEqual(held(it), sorted([inactive], [I.COINS, coins + 1]), name);
    }
  }
});

test("No, one coin short, and coins gone while the question is open all leave it inactive", async (t) => {
  const id = I.VESTAS_LONGSWORD_BH_INACTIVE_;
  const no = holding(t, [id], [I.COINS, 50_000_000]);
  await click(no, id, "Activate");
  answer(no, 2);
  assert.deepEqual(held(no), sorted([id], [I.COINS, 50_000_000]));

  const short = holding(t, [id], [I.COINS, 49_999_999]);
  await click(short, id, "Activate");
  assert.ok(!(short.getDialogueManager().getCurrent() instanceof core.OptionDialogue), "nothing is asked");
  assert.deepEqual(held(short), sorted([id], [I.COINS, 49_999_999]));

  const spent = holding(t, [id], [I.COINS, 50_000_000]);
  await click(spent, id, "Activate");
  spent.getInventory().deleteNumber(I.COINS, 1);
  answer(spent, 1);
  assert.deepEqual(held(spent), sorted([id], [I.COINS, 49_999_999]));
});

test("Uncharge is refused when the coins don't fit", async (t) => {
  const it = holding(t, [I.VESTAS_LONGSWORD_BH_], [I.COINS, MAX_STACK - 1]);
  await click(it, I.VESTAS_LONGSWORD_BH_, "Uncharge");
  assert.deepEqual(held(it), sorted([I.VESTAS_LONGSWORD_BH_], [I.COINS, MAX_STACK - 1]));
  const full = holding(t, [I.VESTAS_LONGSWORD_BH_], ...Array(27).fill([I.BUCKET]));
  await click(full, I.VESTAS_LONGSWORD_BH_, "Uncharge");
  assert.equal(full.getInventory().getAmount(I.VESTAS_LONGSWORD_BH_), 1);
  assert.equal(full.getInventory().getAmount(I.COINS), 0);
});

test("a preset copy gives no coins and no scroll", async (t) => {
  for (const [id, option] of [[I.VESTAS_LONGSWORD_BH_, "Uncharge"], [I.DARK_BOW_BH_, "Dismantle"]]) {
    const it = holding(t, [id]);
    it.getInventory().getItems()[0].setMetaValue(core.Item.PRESET_META, true);
    await click(it, id, option);
    assert.deepEqual(held(it), sorted([id]));
  }
});

test("a scroll imbues its weapon, used either way round, and Dismantle gives both back", async (t) => {
  for (const { item, weapon, scroll } of imbued) {
    const [made, plain, paper] = [I[item], I[weapon], I[scroll]];
    const poisoned = made > I.ABYSSAL_DAGGER_BH_;
    for (const [first, second] of [[paper, plain], [plain, paper]]) {
      const it = holding(t, [first], [second]);
      await World.send(it, { type: "inventory_use_on", slot: 0, itemId: first, target: { kind: "inventory", slot: 1, itemId: second } });
      World.tick(2);
      assert.deepEqual(held(it), poisoned ? sorted([paper], [plain]) : sorted([made]), item);
    }
    const other = holding(t, [made]);
    await click(other, made, "Dismantle");
    assert.deepEqual(held(other), sorted([plain], [paper]), item);
  }
});

test("a full inventory leaves an imbued weapon whole", async (t) => {
  const it = holding(t, [I.DARK_BOW_BH_], ...Array(27).fill([I.BUCKET]));
  await click(it, I.DARK_BOW_BH_, "Dismantle");
  assert.equal(it.getInventory().getAmount(I.DARK_BOW_BH_), 1);
});

test("a preset weapon takes no scroll", async (t) => {
  const it = holding(t, [I.DARK_BOW_IMBUE_SCROLL], [I.DARK_BOW]);
  it.getInventory().getItems()[1].setMetaValue(core.Item.PRESET_META, true);
  await World.send(it, { type: "inventory_use_on", slot: 0, itemId: I.DARK_BOW_IMBUE_SCROLL, target: { kind: "inventory", slot: 1, itemId: I.DARK_BOW } });
  World.tick(2);
  assert.deepEqual(held(it), sorted([I.DARK_BOW_IMBUE_SCROLL], [I.DARK_BOW]));
});

test("the Corrupted Warrior converts inactive armour only, so Uncharge gives back what was paid", async (t) => {
  const [corrupted, regular] = [I.CORRUPTED_VESTAS_CHAINBODY_BH_INACTIVE_, I.VESTAS_CHAINBODY_BH_INACTIVE_];
  const npc = core.NPC.create(core.NpcIdentifiers.CORRUPTED_WARRIOR_3, new core.Location(TILE[0] + 1, TILE[1], 0));
  core.World.npcs.add(npc);
  t.after(() => core.World.npcs.remove(npc));
  const it = holding(t, [corrupted], [I.COINS, 1_500_000]);
  const convert = async (id) => {
    await World.send(it, { type: "inventory_use_on", slot: it.getInventory().getSlotForItemId(id), itemId: id, target: { kind: "npc", id: npc.getIndex() } });
    World.tick(2);
  };
  await click(it, corrupted, "Activate");
  answer(it, 1);
  await convert(I.CORRUPTED_VESTAS_CHAINBODY_BH_);
  assert.deepEqual(held(it), sorted([I.CORRUPTED_VESTAS_CHAINBODY_BH_]), "an activated piece stays as it is");
  await click(it, I.CORRUPTED_VESTAS_CHAINBODY_BH_, "Uncharge");
  assert.deepEqual(held(it), sorted([corrupted], [I.COINS, 1_500_000]));
  it.getInventory().getItems()[0].setMetaValue(core.Item.PRESET_META, true);
  await convert(corrupted);
  assert.deepEqual(held(it), sorted([regular], [I.COINS, 1_500_000]), "an inactive one is converted");
  assert.equal(it.getInventory().getItems()[0].isPresetItem(), true, "and is still the preset's");
});
