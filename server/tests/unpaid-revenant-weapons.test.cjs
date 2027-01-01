// Run after `yarn build`: node --test tests/unpaid-revenant-weapons.test.cjs
//
// A revenant weapon emptied without its activation ether paid through it is worth no ether to Dismantle, and it stays so:
// combined by hand, through banknotes, and with ether put into it. Shops and the Grand Exchange don't take one.
require("./helpers/isolated-plugin-runtime.cjs")("unpaid-revenant-weapons");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { dispatchClientMessages } = require("../dist/net/NetworkBuilder");
const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");

const REVENANT = "revenant-weapon:unpaid";
const SCEPTRE = "accursed-sceptre-unpaid";
const GENERAL_STORE = 0;
const PROMPT = 584; // the destroy interface, which asks for Uncharge and Dismantle
const NOT_SOLD = "Your weapon was never activated with ether, so it cannot be sold.";
const WEAPONS = [
  { name: "Craw's bow", base: "CRAWS_BOW_U_", part: "FANGS_OF_VENENATIS", made: "WEBWEAVER_BOW_U_", mark: REVENANT },
  { name: "Viggora's chainmace", base: "VIGGORAS_CHAINMACE_U_", part: "CLAWS_OF_CALLISTO", made: "URSINE_CHAINMACE_U_", mark: REVENANT },
  { name: "Thammaron's sceptre", base: "THAMMARONS_SCEPTRE_U_", part: "SKULL_OF_VETION", made: "ACCURSED_SCEPTRE_U_", mark: SCEPTRE },
  { name: "Thammaron's sceptre (a)", base: "THAMMARONS_SCEPTRE_AU_", part: "SKULL_OF_VETION", made: "ACCURSED_SCEPTRE_AU_", mark: SCEPTRE },
];

async function world(t, at = [3212, 3246], spawns = false) {
  const s = await scenario(t, { at, spawns, skills: { fletching: 99, crafting: 99, smithing: 99 } });
  const { core, player } = s;
  const inv = player.getInventory();
  const said = [];
  const sender = player.getPacketSender(), tell = sender.sendMessage.bind(sender);
  t.mock.method(sender, "sendMessage", (text, ...rest) => { said.push(text); return tell(text, ...rest); });
  const send = async (...packets) => { dispatchClientMessages(player, packets); await s.ticks(2); };
  const slotOf = (id) => inv.getItems().findIndex((item) => item.getId() === id);
  return {
    s, core, player, inv, said, send, I: core.ItemIdentifiers, slotOf,
    give(id, mark = null) {
      const item = new core.Item(id, 1);
      if (mark) item.setMetaValue(mark, true);
      inv.addItem(item);
    },
    use: (id, on) => send({ type: "inventory_use_on", slot: slotOf(id), itemId: id, target: { kind: "inventory", slot: slotOf(on), itemId: on } }),
    /** An option of the weapon, on past the box that names it, and Yes where it asks first. */
    async option(id, option) {
      await send({ type: "inventory_action", slot: slotOf(id), itemId: id, widgetId: core.Inventory.INTERFACE_ID, option });
      for (let i = 0; i < 4; i++) {
        if (player.getPacketSender().isChatboxInterface(PROMPT)) {
          await send({ type: "dialogue_continue", widgetId: PROMPT << 16, childIndex: 1 });
        } else if (s.sdk.client.read.getDialog()?.open !== false) {
          s.sdk.client.write.continueDialog();
          await s.ticks(2);
        }
      }
    },
    held: () => inv.getValidItems().map((item) => item.getId()).sort((a, b) => a - b),
    marks: (id, mark) => inv.getValidItems().filter((item) => item.getId() === id).map((item) => item.getMetaValue(mark) === true),
  };
}

for (const { name, base, part, made, mark } of WEAPONS) {
  test(`${name}: an unpaid one combined by hand and dismantled is still unpaid, and gives no ether`, async (t) => {
    const w = await world(t);
    w.give(w.I[base], mark);
    w.give(w.I[part]);
    await w.use(w.I[part], w.I[base]);
    assert.deepEqual(w.marks(w.I[made], mark), [true], "combined");
    await w.option(w.I[made], "Dismantle");
    assert.deepEqual(w.marks(w.I[base], mark), [true], "taken apart again");
    await w.option(w.I[base], "Dismantle");
    assert.equal(w.inv.getAmount(w.I.REVENANT_ETHER), 0);
    assert.deepEqual(w.held(), [w.I[base], w.I[part]].sort((a, b) => a - b));
    assert.ok(w.said.some((text) => /was never activated with ether, so it cannot be dismantled\.$/.test(text)));
  });

  test(`${name}: one from a revenant stays worth 7,500 ether through combining and dismantling`, async (t) => {
    const w = await world(t);
    w.give(w.I[base]);
    w.give(w.I[part]);
    await w.use(w.I[part], w.I[base]);
    assert.deepEqual(w.marks(w.I[made], mark), [false]);
    await w.option(w.I[made], "Dismantle");
    await w.option(w.I[base], "Dismantle");
    assert.equal(w.inv.getAmount(w.I.REVENANT_ETHER), 7_500);
    assert.equal(w.slotOf(w.I[base]), -1);
  });
}

test("of two bows, the one combined decides whether the new one is unpaid", async (t) => {
  const w = await world(t);
  w.give(w.I.CRAWS_BOW_U_);
  w.give(w.I.CRAWS_BOW_U_, REVENANT);
  w.give(w.I.FANGS_OF_VENENATIS);
  await w.use(w.I.FANGS_OF_VENENATIS, w.I.CRAWS_BOW_U_);
  assert.deepEqual([...w.marks(w.I.WEBWEAVER_BOW_U_, REVENANT), ...w.marks(w.I.CRAWS_BOW_U_, REVENANT)].sort(), [false, true]);
});

test("a charged bow without its activation ether: Uncharge, Dismantle and combining give no ether", async (t) => {
  const w = await world(t);
  w.give(w.I.WEBWEAVER_BOW);
  await w.option(w.I.WEBWEAVER_BOW, "Uncharge");
  assert.deepEqual(w.marks(w.I.WEBWEAVER_BOW_U_, REVENANT), [true]);
  await w.option(w.I.WEBWEAVER_BOW_U_, "Dismantle");
  await w.use(w.I.FANGS_OF_VENENATIS, w.I.CRAWS_BOW_U_);
  await w.option(w.I.WEBWEAVER_BOW_U_, "Dismantle");
  await w.option(w.I.CRAWS_BOW_U_, "Dismantle");
  assert.equal(w.inv.getAmount(w.I.REVENANT_ETHER), 0);
  assert.deepEqual(w.marks(w.I.CRAWS_BOW_U_, REVENANT), [true]);
});

const FORMS = WEAPONS.flatMap(({ base, made, mark }) => [[base, mark], [made, mark]]);
const noted = (core, id) => core.ItemDefinition.forId(id).getNoteId();
/** An NPC beside the player, and the weapon's note used on it. */
async function useNoteOn(w, npcId, id, slot) {
  const npc = w.core.NPC.create(npcId, w.player.getLocation().clone().add(1, 0));
  w.core.World.getNpcs().add(npc);
  await w.send({ type: "item_on_npc", targetIndex: npc.getIndex(), itemId: noted(w.core, w.I[id]), slot, widgetId: w.core.Inventory.INTERFACE_ID });
  return npc;
}

test("a banker's un-noting keeps a weapon unpaid, and takes the note it was asked about", async (t) => {
  for (const [id, mark] of FORMS) {
    const w = await world(t);
    w.give(noted(w.core, w.I[id]));
    w.give(noted(w.core, w.I[id]), mark);
    const npc = await useNoteOn(w, w.core.CacheDefinitions.getNpcId("banker1_new"), id, 1);
    await w.send({ type: "dialogue_continue", widgetId: w.core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 1 });
    assert.deepEqual([w.marks(w.I[id], mark), w.marks(noted(w.core, w.I[id]), mark)], [[true], [false]], id);
    w.core.World.getNpcs().remove(npc);
    w.s.leaveWorld();
  }
});

test("a banknote merchant gives an unpaid weapon back for an unpaid note, and a paid one for a paid note", async (t) => {
  for (const [id, mark] of FORMS) {
    const w = await world(t);
    w.give(noted(w.core, w.I[id]), mark);
    w.give(noted(w.core, w.I[id]));
    w.inv.adds(w.I.COINS, 100);
    const npc = await useNoteOn(w, w.core.NpcIdentifiers.PHIALS, id, 0);
    await w.send({ type: "dialogue_continue", widgetId: w.core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: 3 });
    assert.deepEqual(w.marks(w.I[id], mark), [true, false], id);
    assert.equal(w.inv.getAmount(w.I.COINS), 90);
    assert.equal(w.inv.getAmount(noted(w.core, w.I[id])), 0);
    w.core.World.getNpcs().remove(npc);
    w.s.leaveWorld();
  }
});

test("the Banker's Note relic keeps a weapon unpaid, noted and unnoted", async (t) => {
  for (const [id, mark] of FORMS) {
    const w = await world(t);
    w.player.setProfile("league");
    w.player.setAttribute("league:type", 4);
    w.player.setAttribute("league:relics", { 2: 1 });
    w.give(w.I.BANKERS_NOTE);
    w.give(w.I[id]);
    w.give(w.I[id], mark);
    await w.use(w.I.BANKERS_NOTE, w.I[id]);
    assert.deepEqual([w.marks(w.I[id], mark), w.marks(noted(w.core, w.I[id]), mark)], [[], [false, true]], id);
    await w.use(w.I.BANKERS_NOTE, noted(w.core, w.I[id]));
    assert.deepEqual([w.marks(w.I[id], mark), w.marks(noted(w.core, w.I[id]), mark)], [[false, true], []], id);
    w.s.leaveWorld();
  }
});

test("the Banker's Note relic notes a weapon in a full inventory, beside a stack of notes with the other mark", async (t) => {
  for (const [id, mark] of FORMS) {
    const w = await world(t);
    w.player.setProfile("league");
    w.player.setAttribute("league:type", 4);
    w.player.setAttribute("league:relics", { 2: 1 });
    w.give(w.I.BANKERS_NOTE);
    w.give(w.I[id]);
    w.give(noted(w.core, w.I[id]), mark);
    while (w.inv.getFreeSlots() > 0) w.give(w.I.BUCKET);
    await w.use(w.I.BANKERS_NOTE, w.I[id]);
    assert.deepEqual([w.marks(w.I[id], mark), w.marks(noted(w.core, w.I[id]), mark).sort()], [[], [false, true]], id);
    await w.use(w.I.BANKERS_NOTE, noted(w.core, w.I[id]));
    assert.deepEqual([w.marks(w.I[id], mark).sort(), w.marks(noted(w.core, w.I[id]), mark)], [[false, true], []], id);
    w.s.leaveWorld();
  }
});

test("ether put into a charged weapon that was never paid for comes back at Uncharge, and no more", async (t) => {
  for (const [charged, id, mark] of [
    ["CRAWS_BOW", "CRAWS_BOW_U_", REVENANT], ["WEBWEAVER_BOW", "WEBWEAVER_BOW_U_", REVENANT],
    ["VIGGORAS_CHAINMACE", "VIGGORAS_CHAINMACE_U_", REVENANT], ["URSINE_CHAINMACE", "URSINE_CHAINMACE_U_", REVENANT],
    ["THAMMARONS_SCEPTRE", "THAMMARONS_SCEPTRE_U_", SCEPTRE], ["ACCURSED_SCEPTRE", "ACCURSED_SCEPTRE_U_", SCEPTRE],
  ]) {
    const w = await world(t);
    w.give(w.I[charged]);
    w.inv.adds(w.I.REVENANT_ETHER, 1_001);
    await w.use(w.I.REVENANT_ETHER, w.I[charged]);
    await w.send({ type: "dialogue_amount", amount: 1 });
    assert.ok(w.inv.getAmount(w.I.REVENANT_ETHER) < 1_001, `${charged} takes some`);
    await w.option(w.I[charged], "Uncharge");
    assert.deepEqual([w.marks(w.I[id], mark), w.inv.getAmount(w.I.REVENANT_ETHER)], [[true], 1_001], id);
    await w.option(w.I[id], "Dismantle");
    const base = WEAPONS.find(({ made }) => made === id)?.base ?? id;
    await w.option(w.I[base], "Dismantle");
    assert.deepEqual([w.marks(w.I[base], mark), w.inv.getAmount(w.I.REVENANT_ETHER)], [[true], 1_001], id);
    w.s.leaveWorld();
  }
});

test("a weapon whose activation ether was paid through it is still worth 7,500 after Uncharge", async (t) => {
  for (const [id, charged] of [["CRAWS_BOW_U_", "CRAWS_BOW"], ["VIGGORAS_CHAINMACE_U_", "VIGGORAS_CHAINMACE"], ["THAMMARONS_SCEPTRE_U_", "THAMMARONS_SCEPTRE"]]) {
    const w = await world(t);
    w.give(w.I[id]);
    w.inv.adds(w.I.REVENANT_ETHER, 1_001);
    await w.use(w.I.REVENANT_ETHER, w.I[id]);
    await w.send({ type: "dialogue_amount", amount: 1 });
    assert.equal(w.inv.getAmount(w.I.REVENANT_ETHER), 0, id);
    await w.option(w.I[charged], "Uncharge");
    await w.option(w.I[id], "Dismantle");
    assert.equal(w.inv.getAmount(w.I.REVENANT_ETHER), 8_501, id);
    w.s.leaveWorld();
  }
});

test("a shop buys no unpaid weapon, and buys any other", async (t) => {
  for (const [id, mark] of [["CRAWS_BOW_U_", REVENANT], ["THAMMARONS_SCEPTRE_U_", SCEPTRE]]) {
    const w = await world(t, undefined, true); // the shops load with the spawns
    ShopManager.initialize();
    w.give(w.I[id], mark);
    assert.equal(ShopManager.open(w.player, GENERAL_STORE), true);
    await w.s.ticks(1);
    w.s.sdk.client.write.shopSell(w.slotOf(w.I[id]), 1);
    await w.s.ticks(2);
    assert.deepEqual(w.held(), [w.I[id]]);
    assert.deepEqual(w.marks(w.I[id], mark), [true]);
    w.give(w.I[id]);
    w.s.sdk.client.write.shopSell(w.inv.getItems().findLastIndex((item) => item.getId() === w.I[id]), 5);
    await w.s.ticks(2);
    assert.deepEqual(w.marks(w.I[id], mark), [true], "only the other one is sold");
    assert.ok(w.inv.getAmount(w.I.COINS) > 0);
    w.s.leaveWorld();
  }
});

test("the Grand Exchange takes no unpaid weapon, and takes any other", async (t) => {
  const { OFFERS_ATTRIBUTE } = require("../plugins/interface/GrandExchange.plugin")._test;
  for (const [id, mark] of [["CRAWS_BOW_U_", REVENANT], ["WEBWEAVER_BOW_U_", REVENANT], ["THAMMARONS_SCEPTRE_U_", SCEPTRE]]) {
    for (const [marks, quantity, offered, left] of [[[true], 1, 0, [true]], [[false, true], 1, 1, [true]], [[false, true], 2, 0, [false, true]]]) {
      const w = await world(t, [3164, 3487], true);
      for (const unpaid of marks) w.give(w.I[id], unpaid ? mark : null);
      await w.s.run(`const a = sdk.client.actions; await a.openGE();
        await a.placeGEOffer({ type: "sell", item: ${w.I[id]}, quantity: ${quantity}, price: 900000000 });`, { maxTicks: 40 });
      assert.deepEqual(w.marks(w.I[id], mark), left, `${quantity} of ${id} ${marks}`);
      assert.equal(Object.keys(w.player.getAttribute(OFFERS_ATTRIBUTE) ?? {}).length, offered);
      assert.equal(w.said.includes(NOT_SOLD), offered === 0, w.said.join(" | "));
      w.s.leaveWorld();
    }
  }
});

test("no shop sells a revenant weapon", () => {
  const core = require("../dist/plugins/PluginManager").PluginManager.getCoreApi();
  const weapons = new Set(["VIGGORAS_CHAINMACE", "URSINE_CHAINMACE", "CRAWS_BOW", "WEBWEAVER_BOW", "THAMMARONS_SCEPTRE", "THAMMARONS_SCEPTRE_A_", "ACCURSED_SCEPTRE", "ACCURSED_SCEPTRE_A_"]
    .flatMap((key) => [core.ItemIdentifiers[key], core.ItemIdentifiers[key.endsWith("_A_") ? key.replace(/A_$/, "AU_") : `${key}_U_`]]));
  assert.ok([...weapons].every((id) => id > 0));
  for (const file of ["shops.json", "custom-shops.json"]) {
    for (const shop of JSON.parse(fs.readFileSync(path.join(__dirname, "../data/definitions", file), "utf8"))) {
      const sold = [...(shop.originalStock ?? []).map(({ id }) => id), ...Object.keys(shop.prices ?? {}).map(Number)].filter((id) => weapons.has(id));
      assert.deepEqual(sold, [], `${file}: ${shop.name}`);
    }
  }
});
