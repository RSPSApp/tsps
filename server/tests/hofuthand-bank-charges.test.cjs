// Run after `yarn build`: node --test tests/hofuthand-bank-charges.test.cjs
//
// Hofuthand sets one amount of charges for every item (docs/bank-configure-charges.md): his talk and the bank's
// withdrawals are real clicks. The words are the Wiki's Transcript:Hofuthand_(weapons_and_armour).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const EXCHANGE = [3157, 3497, 0];
const YES = ["Can you tell me about the bank's auto-charging services?", "Yes."];
let core, I;

before(async () => {
  await h.setup([[3157, 3497]]);
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

/** A player beside Hofuthand, who talks to him and picks `picks`. What he says after the last pick. */
async function talk(t, picks) {
  const f = h.actor(t, { at: EXCHANGE });
  f.prompts = [];
  const sender = f.player.getPacketSender();
  t.mock.method(sender, "sendEnterAmountPrompt", (text) => { f.prompts.push(text); return sender; });
  const hofuthand = h.spawn(f, core.NpcIdentifiers.HOFUTHAND_WEAPONS_AND_ARMOUR_, [EXCHANGE[0] + 1, EXCHANGE[1], 0]);
  f.lines = await h.converse(f, () => h.talk(f, hofuthand), picks);
  return f;
}

/** Withdraws one of the item, banked with `meta`, by a click. The withdrawn item. */
async function withdraw(f, itemId, meta) {
  const { player } = f;
  const item = new core.Item(itemId, 1);
  for (const [key, value] of Object.entries(meta)) item.setMetaValue(key, value);
  player.getBank(0).add(item, false);
  player.getBank(0).open();
  h.tick(f);
  const slot = core.Bank.layout(player).findIndex((entry) => entry?.item?.getId() === itemId);
  const groupId = core.Bank.MAIN_INTERFACE_ID, childId = core.Bank.ITEMS_CHILD;
  await h.dispatch(f, { type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, slot, buttonNum: 1, itemId });
  return player.getInventory().getItems().find((held) => held?.getId() === itemId);
}

test("the amount he is given is what every item is charged with on withdrawal", async (t) => {
  const f = await talk(t, [...YES, "Yes, I'm ok with this."]);
  assert.deepEqual(f.prompts, ["What would you like the withdrawal threshold to be?"]);
  assert.ok(!f.lines.some((line) => line.includes("threshold to be?") || line.includes("[value]")), "the number is asked for, not said");
  f.player.getEnteredAmountAction().execute(500);
  assert.equal(h.shown(f).text, "Your chargeable items will be charged with up to 500 charges on withdrawal. You can edit this value for "
    + "individual items by toggling 'Bank item options' on in the bank settings menu, and right clicking the item.");
  await h.continueLine(f);
  assert.equal(h.shown(f), null);

  for (const [name, amount] of Object.entries({ ZULRAHS_SCALES: 1000, REVENANT_ETHER: 1000, LIZARDMAN_FANG: 2000, NATURE_RUNE: 1000,
    BLOOD_RUNE: 1000, SOUL_RUNE: 1000, SOAKED_PAGE: 100, BURNT_PAGE: 100, SEARING_PAGE: 100 })) {
    f.player.getBank(1).add(new core.Item(I[name], amount), false);
  }
  const charges = async (itemId, key, value) => (await withdraw(f, itemId, { [key]: value })).getMetaValue(key);
  assert.equal(await charges(I.SERPENTINE_HELM, "serpentine-helm", 10), 500);
  assert.equal(await charges(I.CRAWS_BOW, "revenant-weapon:charges", 10), 500);
  assert.equal(await charges(I.TOXIC_STAFF_OF_THE_DEAD, "toxic-staff-charges", 700), 700, "an item with more keeps it");
  assert.equal(await charges(I.BRYOPHYTAS_STAFF, require("../plugins/items/BryophytasStaff.plugin")._test.CHARGE_META_KEY, 10), 500);
  assert.equal(await charges(I.SOUL_BEARER, require("../plugins/items/SoulBearer.plugin")._test.CHARGE_META_KEY, 10), 500);
  assert.equal((await charges(I.TOME_OF_WATER, "elemental-tomes", { charges: 100, pageId: I.SOAKED_PAGE })).charges, 500);
  assert.equal((await charges(I.TOME_OF_FIRE, "elemental-tomes", { charges: 100, pageId: I.SEARING_PAGE })).charges, 500);
  assert.equal(f.player.getBank(1).getAmount(I.BURNT_PAGE), 100, "a tome is filled with the pages it holds");
});

test("an empty tome of fire is filled with searing pages when the bank has no burnt ones", async (t) => {
  for (const [pages, used] of [[["SEARING_PAGE"], "SEARING_PAGE"], [["SEARING_PAGE", "BURNT_PAGE"], "BURNT_PAGE"]]) {
    const f = await talk(t, YES);
    for (const page of pages) f.player.getBank(1).add(new core.Item(I[page], 50), false);
    await h.choose(f, "Yes, I'm ok with this.");
    f.player.getEnteredAmountAction().execute(100);
    f.player.getPacketSender().sendInterfaceRemoval();
    await withdraw(f, I.TOME_OF_FIRE_EMPTY_, {});
    const tome = f.player.getInventory().getItems().find((held) => held?.getId() === I.TOME_OF_FIRE);
    assert.deepEqual(tome?.getMetaValue("elemental-tomes"), { charges: 100, pageId: I[used] });
  }
});

test("an amount above what an item holds is its maximum, and 0 turns it off again", async (t) => {
  const f = await talk(t, [...YES, "Yes, I'm ok with this."]);
  f.player.getEnteredAmountAction().execute(2_000_000);
  assert.match(h.shown(f).text, /up to 2,000,000 charges/);
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.getBank(1).add(new core.Item(I.LIZARDMAN_FANG, 5000), false);
  const charges = async () => (await withdraw(f, I.XERICS_TALISMAN, { "xerics-talisman:charges": 10 })).getMetaValue("xerics-talisman:charges");
  assert.equal(await charges(), 1000);

  f.player.getInventory().resetItems();
  const again = h.spawn(f, core.NpcIdentifiers.HOFUTHAND_WEAPONS_AND_ARMOUR_, [EXCHANGE[0], EXCHANGE[1] + 1, 0]);
  f.player.getPacketSender().sendInterfaceRemoval();
  await h.converse(f, () => h.talk(f, again), [...YES, "Yes, I'm ok with this."]);
  f.player.getEnteredAmountAction().execute(0);
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.equal(await charges(), 10);
});

test("a no to either question changes nothing", async (t) => {
  for (const picks of [[YES[0], "No."], [...YES, "No"]]) {
    const f = await talk(t, picks);
    assert.deepEqual(f.prompts, []);
    f.player.getBank(1).add(new core.Item(I.ZULRAHS_SCALES, 1000), false);
    assert.equal((await withdraw(f, I.SERPENTINE_HELM, { "serpentine-helm": 10 })).getMetaValue("serpentine-helm"), 10);
  }
});
