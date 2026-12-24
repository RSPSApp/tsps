// Run after `yarn build`: node --test tests/deposit-box-containers.test.cjs
//
// "All items which have right-click uses within the bank, such as "Empty" for various bags, now also have these uses within
// deposit boxes" (OSRS Wiki, changes of 27 September 2018). Real clicks on the deposit box's item option, op 9, with every
// plugin loaded. The coal bag has its own file (coal-bag-bank.test.cjs).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const World = require("./helpers/boss-world.cjs");
const Storage = require("../plugins/items/storage/Common.StorageItems");

const FILL_LABELS = 264; // if4: one bit per slot whose op reads Fill
const SLOT = 3;
let core, api, Bank, I;
before(async () => {
  ({ core, api } = await World.start([[3222, 3218]]));
  ({ Bank, ItemIdentifiers: I } = core);
});
after(() => World.stop());

const banked = (it, id) => it.getBank(Bank.getTabForItem(it, id)).getAmount(id);
const carried = (it, id) => it.getInventory().getAmount(id);
const labels = (it) => it.getPacketSender().getVarp(FILL_LABELS);
const open = (it) => core.PluginManager.emitCustomEvent("bank:open-deposit-box", { player: it });

/** A player at an open deposit box with `item` in slot 3, and what else they carry. */
function atBox(t, item, ...rest) {
  const it = World.player(t, [3222, 3218, 0]);
  it.getInventory().setItem(SLOT, item);
  for (const [id, amount] of rest) it.getInventory().adds(id, amount);
  open(it);
  assert.equal(it.getInterfaceId(), Bank.DEPOSIT_BOX_INTERFACE_ID);
  it.messages.length = 0;
  return it;
}

/** The item's own option at the box. */
async function use(it) {
  await World.click(it, Bank.DEPOSIT_BOX_INTERFACE_ID, 24, SLOT, { op: 9, itemId: it.getInventory().forSlot(SLOT).getId() });
  World.tick(1);
}

// The container, its family and what it holds here.
const CONTAINERS = [
  ["LOG_BASKET", "log-basket", "YEW_LOGS", 9],
  ["FISH_BARREL", "fish-barrel", "RAW_SHARK", 11],
  ["GEM_BAG_2", "gem-bag", "UNCUT_RUBY", 12],
  ["PLANK_SACK", "plank-sack", "OAK_PLANK", 13],
  ["FLAMTAER_BAG", "flamtaer-bag", "LIMESTONE_BRICK", 8],
  ["REAGENT_POUCH", "reagent-pouch", "LIMPWURT_ROOT", 7],
  ["GEM_POUCH", "gem-pouch", "UNCUT_OPAL", 5],
  ["GEM_SACK", "gem-sack", "UNCUT_EMERALD", 6],
  ["LARGE_MEAT_POUCH", "meat-pouch", "RAW_WILD_KEBBIT", 5],
  ["LARGE_FUR_POUCH", "fur-pouch", "FOX_FUR", 5],
  ["BRONZE_COFFIN", "coffin", "LOAR_REMAINS", 3],
];
for (const [container, key, content, amount] of CONTAINERS) {
  test(`${container.toLowerCase()}: empties into the bank`, async (t) => {
    const family = Storage.FAMILIES.get(key), id = I[content];
    assert.ok(I[container] && id && family.accepts(id), "the test's items");
    const it = atBox(t, new core.Item(I[container], 1));
    Storage.store(it, family, id, amount);
    assert.equal(Storage.total(it, family), amount);
    assert.equal(labels(it), 0);
    await use(it);
    assert.deepEqual([Storage.total(it, family), banked(it, id), carried(it, id)], [0, amount, 0]);
    assert.equal(carried(it, I[container]), 1, "the container stays");
    assert.equal(it.getInterfaceId(), Bank.DEPOSIT_BOX_INTERFACE_ID, "the box stays open");
    await use(it);
    assert.equal(banked(it, id), amount, "nothing twice");
  });
}

for (const [container, key, content] of [["PLANK_SACK", "plank-sack", "OAK_PLANK"], ["REAGENT_POUCH", "reagent-pouch", "LIMPWURT_ROOT"]]) {
  test(`${container.toLowerCase()}: reads Fill and fills while the inventory has something for it`, async (t) => {
    const family = Storage.FAMILIES.get(key);
    const it = atBox(t, new core.Item(I[container], 1), [I[content], 4]);
    assert.equal(labels(it), 1 << SLOT);
    await use(it);
    assert.deepEqual([Storage.total(it, family), carried(it, I[content]), banked(it, I[content])], [4, 0, 0]);
    assert.equal(labels(it), 0);
    await use(it);
    assert.deepEqual([Storage.total(it, family), banked(it, I[content])], [0, 4]);
  });
}

for (const [container, content] of [["HERB_SACK", "GRIMY_RANARR_WEED"], ["OPEN_HERB_SACK", "GRIMY_RANARR_WEED"], ["SEED_BOX", "RANARR_SEED"], ["OPEN_SEED_BOX", "RANARR_SEED"]]) {
  test(`${container.toLowerCase()}: empties into the bank`, async (t) => {
    const it = atBox(t, new core.Item(I[container], 1, { "farming:stored": { [I[content]]: 21 } }));
    await use(it);
    assert.deepEqual([it.getInventory().forSlot(SLOT).getMetaValue("farming:stored"), banked(it, I[content])], [{}, 21]);
    await use(it);
    assert.equal(banked(it, I[content]), 21);
  });
}

test("rune pouch: every rune goes into the bank", async (t) => {
  const Pouch = require("../plugins/items/runepouch/Common.RunePouch");
  const it = atBox(t, new core.Item(I.RUNE_POUCH, 1));
  Pouch.store(it, I.LAW_RUNE, 300);
  Pouch.store(it, I.DUST_RUNE, 200);
  await use(it);
  assert.deepEqual([Pouch.isEmpty(it), banked(it, I.LAW_RUNE), banked(it, I.DUST_RUNE)], [true, 300, 200]);
});

test("essence pouch: fills from the inventory", async (t) => {
  const it = atBox(t, new core.Item(I.SMALL_POUCH, 1), [I.PURE_ESSENCE, 5]);
  await use(it);
  assert.equal(carried(it, I.PURE_ESSENCE), 2, "a small pouch takes three");
  assert.equal(banked(it, I.PURE_ESSENCE), 0);
});

test("giant egg sac, fish crate and nest box", async (t) => {
  const sac = atBox(t, new core.Item(I.GIANT_EGG_SAC, 1, { "giant-egg-sac:eggs": 40 }));
  await use(sac);
  assert.deepEqual([carried(sac, I.GIANT_EGG_SAC), banked(sac, I.RED_SPIDERS_EGGS)], [0, 40]);

  const { COUNT_META } = require("../plugins/skills/sailing/trawling/Crates.Trawling");
  const crate = atBox(t, new core.Item(32373, 1, { [COUNT_META]: 6 })); // Fish crate (haddock), part full
  await use(crate);
  assert.equal(carried(crate, 32373), 0);
  assert.equal(crate.messages.filter((line) => /^You empty 6 .* into the bank\.$/.test(line)).length, 1);

  const box = atBox(t, new core.Item(I.NEST_BOX_SEEDS__4, 1, { "nest-box-count": 4 }));
  await use(box);
  assert.equal(box.getInventory().getValidItems().filter((item) => /^Bird nest/i.test(item.getDefinition().getName())).length, 4);
});

test("a player who may not bank keeps it, and food is still eaten", async (t) => {
  const family = Storage.FAMILIES.get("log-basket");
  const it = atBox(t, new core.Item(I.LOG_BASKET, 1));
  Storage.store(it, family, I.YEW_LOGS, 9);
  t.mock.method(core.PluginManager, "emitCanBank", () => false);
  await use(it);
  assert.deepEqual([Storage.total(it, family), banked(it, I.YEW_LOGS)], [9, 0]);
  it.getInventory().setItem(SLOT, new core.Item(I.SHARK, 1));
  it.setHitpoints(10);
  await use(it);
  assert.equal(carried(it, I.SHARK), 0);
  assert.ok(it.getHitpoints() > 10);
});

/** Each container with something in it: [its name, a player at the box with it, what it holds, the bank's side of that]. */
function filled(t) {
  const families = [...CONTAINERS, ["COAL_BAG", "coal-bag", "COAL", 20]].map(([container, key, content, amount]) => {
    const it = atBox(t, new core.Item(I[container], 1)), family = Storage.FAMILIES.get(key);
    Storage.store(it, family, I[content], amount);
    return [container, it, () => Storage.total(it, family), I[content]];
  });
  const farming = [["HERB_SACK", "GRIMY_RANARR_WEED"], ["SEED_BOX", "RANARR_SEED"]].map(([container, content]) => {
    const it = atBox(t, new core.Item(I[container], 1, { "farming:stored": { [I[content]]: 21 } }));
    return [container, it, () => it.getInventory().forSlot(SLOT).getMetaValue("farming:stored")[I[content]] ?? 0, I[content]];
  });
  const Pouch = require("../plugins/items/runepouch/Common.RunePouch");
  const runes = atBox(t, new core.Item(I.RUNE_POUCH, 1));
  Pouch.store(runes, I.LAW_RUNE, 300);
  const sac = atBox(t, new core.Item(I.GIANT_EGG_SAC, 1, { "giant-egg-sac:eggs": 40 }));
  const { COUNT_META } = require("../plugins/skills/sailing/trawling/Crates.Trawling");
  const HADDOCK_CRATE = 32373; // part full
  const crate = atBox(t, new core.Item(HADDOCK_CRATE, 1, { [COUNT_META]: 6 }));
  const herbs = atBox(t, new core.Item(I.FORAGERS_POUCH, 1));
  herbs.setAttribute("league:forager-pouch", { [I.GRIMY_RANARR_WEED]: 4 });
  return [...families, ...farming,
    ["RUNE_POUCH", runes, () => (Pouch.isEmpty(runes) ? 0 : 300), I.LAW_RUNE],
    ["GIANT_EGG_SAC", sac, () => sac.getInventory().forSlot(SLOT)?.getMetaValue("giant-egg-sac:eggs") ?? 0, I.RED_SPIDERS_EGGS],
    ["Fish crate", crate, () => crate.getInventory().forSlot(SLOT)?.getMetaValue(COUNT_META) ?? 0, I.RAW_HADDOCK],
    ["FORAGERS_POUCH", herbs, () => herbs.getAttribute("league:forager-pouch")[I.GRIMY_RANARR_WEED] ?? 0, I.GRIMY_RANARR_WEED],
  ];
}

test("what the bank refuses stays in the container, and is no deposit", async (t) => {
  const deposits = [];
  api.onCustomEvent("bank:deposit-box-deposited", ({ player }) => deposits.push(player));
  const all = filled(t);
  const before = all.map(([, , held]) => held());
  assert.ok(before.every((amount) => amount > 0), String(before));
  const refusal = t.mock.method(core.PluginManager, "emitCanBankItem", () => false);
  for (const [, it] of all) await use(it);
  assert.deepEqual(all.map(([name, , held]) => [name, held()]), all.map(([name], i) => [name, before[i]]));
  assert.deepEqual(all.filter(([, it, , id]) => banked(it, id) > 0).map(([name]) => name), []);
  assert.deepEqual(all.filter(([, it]) => deposits.includes(it)).map(([name]) => name), []);
  refusal.mock.restore();
  for (const [, it] of all) await use(it);
  assert.deepEqual(all.map(([name, , held]) => [name, held()]), all.map(([name]) => [name, 0]), "they all empty otherwise");
  assert.deepEqual(all.filter(([, it]) => !deposits.includes(it)).map(([name]) => name), []);
});

test("a bank without room for all of it leaves the rest in the container", async (t) => {
  const family = Storage.FAMILIES.get("fish-barrel");
  const it = atBox(t, new core.Item(I.FISH_BARREL, 1));
  it.getBank(0).add(new core.Item(I.RAW_SHARK, 0x7fffffff - 5), false);
  Storage.store(it, family, I.RAW_SHARK, 12);
  await use(it);
  assert.deepEqual([Storage.total(it, family), banked(it, I.RAW_SHARK)], [7, 0x7fffffff]);
});

test("a Forestry kit empties into the inventory, which is no deposit", async (t) => {
  const family = Storage.FAMILIES.get("forestry-kit");
  const it = atBox(t, new core.Item(I.FORESTRY_KIT, 1));
  Storage.store(it, family, I.ANIMA_INFUSED_BARK, 12);
  let deposits = 0;
  api.onCustomEvent("bank:deposit-box-deposited", ({ player }) => { if (player === it) deposits++; });
  await use(it);
  assert.deepEqual([carried(it, I.ANIMA_INFUSED_BARK), banked(it, I.ANIMA_INFUSED_BARK), deposits], [12, 0, 0]);
});

test("the Forager's pouch of the leagues: its herbs go into the bank", async (t) => {
  const pouch = I.FORAGERS_POUCH;
  const it = atBox(t, new core.Item(pouch, 1));
  it.setAttribute("league:forager-pouch", { [I.GRIMY_RANARR_WEED]: 4 });
  await use(it);
  assert.deepEqual([banked(it, I.GRIMY_RANARR_WEED), it.getAttribute("league:forager-pouch")], [4, {}]);
  await use(it);
  assert.equal(banked(it, I.GRIMY_RANARR_WEED), 4);
});

test("a free world's box empties what its bank empties", async (t) => {
  t.mock.method(core.WorldDefinition, "isMembersWorld", () => false);
  const family = Storage.FAMILIES.get("log-basket");
  const it = atBox(t, new core.Item(I.LOG_BASKET, 1));
  Storage.store(it, family, I.YEW_LOGS, 9);
  await use(it);
  assert.deepEqual([Storage.total(it, family), banked(it, I.YEW_LOGS)], [0, 9]);
});
