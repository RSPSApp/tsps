// Run after `yarn build`: node --test tests/sins-darkmeyer-access.test.cjs
// Sins of the Father: Darkmeyer's rules for a human (transcript "Darkmeyer interactions"; Wiki
// "Darkmeyer bank", "Vyre noble clothing", "Darkmeyer Seamstress"): while infiltrating the bankers and
// booths refuse the bank and the shops refuse trade with the newcomer talks, attacking the city's
// vampyres would blow the cover, and a corpse cart refuses a severed leg. Undisguised before The Blood
// Moon Rises is done, they send the player back to the slave pens in one line (rsprox-1141-rev237 ticks
// 474-476, rsprox-3052-rev231 tick 2028). Any scented vyre noble outfit is a disguise.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "sins_of_the_father";
const STAGE_DARKMEYER = 90;
const STAGE_COMPLETE = 138;
const BANKER = 9718; // darkm_banker_female
const DRASDAN = 9721; // darkm_trader_general, Darkmeyer General Store
const GRINKA = 9720; // darkm_trader_candles, Darkmeyer Lantern Shop
const VARRIAN = 9724; // darkm_trader_clothes, Darkmeyer Seamstress
const SLAVE_PENS = "Human! Get back to the slave pens before I call the guards!";
const CORPSE_CART = 39161; // darkm_corpse_cart_diagonal
const VYREWATCH = 8256;
const BANK_BOOTH = 39238; // darkm_bankbooth
const OUTFIT = [
  ["BODY_SLOT", 24676], // vyre noble top
  ["LEG_SLOT", 24678], // vyre noble legs
  ["FEET_SLOT", 24680], // vyre noble shoes
];
/** The seamstress's other outfit (Wiki: Vyre noble clothing, "will also work as a disguise"). */
const SEAMSTRESS_OUTFIT = [
  ["BODY_SLOT", 24794], // vyre noble blazer
  ["LEG_SLOT", 24796], // vyre noble coat tails
  ["FEET_SLOT", 24680], // vyre noble shoes
];

before(() => h.setup([[3606, 3314], [3605, 3368], [3644, 3207]], { definitions: true }));
after(() => h.teardown());

function wearOutfit(f, outfit = OUTFIT) {
  const { Equipment, Item } = h.core;
  for (const [slot, id] of outfit) {
    f.player.getEquipment().setItem(Equipment[slot], new Item(id, 1));
  }
}

/**
 * How often a talk reached a shop's open step: the shop lookup (ShopDefinition.all) only the dialogue's
 * open_shop action makes. The harness has no shop window, so the lookup is what can be seen.
 */
function shopLookups(t) {
  const { ShopDefinition } = require("../dist/game/definition/ShopDefinition");
  const all = ShopDefinition.all;
  const seen = { count: 0 };
  ShopDefinition.all = function (...args) { seen.count++; return all.apply(this, args); };
  t.after(() => { ShopDefinition.all = all; });
  return seen;
}

/** Bank on the banker (cache op 3: Talk-to, -, Bank, Collect); the lines it played. */
function bank(f, banker) {
  return h.converse(f, () => h.talk(f, banker, 3));
}

/** Whole world ticks, so the attack is tried as World.process runs it. */
function run(f, count) {
  for (let i = 0; i < count; i++) {
    f.tick++;
    h.core.World.process();
  }
}

test("while infiltrating, the bank refuses a newcomer", async (t) => {
  const f = h.actor(t, { stage: STAGE_DARKMEYER, at: [3605, 3366, 0] });
  const banker = h.spawn(f, BANKER, [3605, 3365, 0]);
  const lines = await bank(f, banker);
  assert.ok(lines.some((line) => line.includes("What do you want?")), "the banker answers first");
  assert.ok(lines.some((line) => line.includes("Newcomers aren't allowed to use the bank")), "and refuses the bank");
});

test("after the quest, undisguised, the bankers send the player back to the slave pens (until The Blood Moon Rises)", async (t) => {
  // rsprox-1141-rev237 (Leagues VI) ticks 474-476: Bank at myq5 138 without the outfit, one line from the banker.
  const undressed = h.actor(t, { stage: STAGE_COMPLETE, at: [3605, 3366, 0] });
  const banker = h.spawn(undressed, BANKER, [3605, 3365, 0]);
  const refused = await bank(undressed, banker);
  assert.deepEqual(refused, [`Banker: ${SLAVE_PENS}`], "one line, not the newcomer talk");
  assert.notEqual(undressed.player.getInterfaceId(), 12, "the bank stays shut");

  const dressed = h.actor(t, { stage: STAGE_COMPLETE, at: [3605, 3366, 0] });
  wearOutfit(dressed);
  const dressedBanker = h.spawn(dressed, BANKER, [3605, 3365, 0]);
  const allowed = await bank(dressed, dressedBanker);
  assert.ok(!allowed.some((line) => line.includes("slave pens") || line.includes("Newcomers")), "with the outfit worn nothing refuses");
  assert.equal(dressed.player.getInterfaceId(), 12, "and the bank opens");
});

test("asking a Darkmeyer banker for the bank through Talk-to gets the same refusal", async (t) => {
  // Disguised, so the banker's menu is offered (undisguised he only orders the player back to the pens).
  const f = h.actor(t, { stage: STAGE_DARKMEYER, at: [3605, 3366, 0] });
  wearOutfit(f);
  const banker = h.spawn(f, BANKER, [3605, 3365, 0]);
  const lines = await h.converse(f, () => h.talk(f, banker, 1), ["I want to access my bank account"]);
  assert.ok(lines.some((line) => line.includes("What do you want?")), "the banker asks first");
  assert.ok(lines.some((line) => line.includes("Newcomers aren't allowed to use the bank")), "and refuses the request");
  assert.notEqual(f.player.getInterfaceId(), 12, "the bank does not open");

  const done = h.actor(t, { stage: STAGE_COMPLETE, at: [3605, 3366, 0] });
  wearOutfit(done);
  const doneBanker = h.spawn(done, BANKER, [3605, 3365, 0]);
  const allowed = await h.converse(done, () => h.talk(done, doneBanker, 1), ["I want to access my bank account"]);
  assert.ok(!allowed.some((line) => line.includes("Newcomers aren't allowed")), "once trusted nothing refuses");
  assert.equal(done.player.getInterfaceId(), 12, "and the bank opens");
});

test("a Darkmeyer bank booth refuses as the bankers do", async (t) => {
  const f = h.actor(t, { stage: STAGE_DARKMEYER, at: [3605, 3366, 0] });
  const lines = await h.converse(f, () => h.clickObject(f, BANK_BOOTH, [3605, 3368], 2)); // Bank
  assert.ok(lines.some((line) => line.includes("Newcomers aren't allowed to use the bank")), "infiltrating: the newcomer talk");
  assert.notEqual(f.player.getInterfaceId(), 12, "the bank does not open");

  // rsprox-1141-rev237 tick 474 Bank on booth 39238, tick 476 banker 9719's one line.
  const undressed = h.actor(t, { stage: STAGE_COMPLETE, at: [3605, 3366, 0] });
  const sent = await h.converse(undressed, () => h.clickObject(undressed, BANK_BOOTH, [3605, 3368], 2));
  assert.deepEqual(sent, [`Banker: ${SLAVE_PENS}`], "after the quest, undisguised: the slave pens");
  assert.ok(undressed.said.some((line) => line.npcId === 9719), "from the male banker, as recorded");
  assert.notEqual(undressed.player.getInterfaceId(), 12, "the bank does not open");

  const done = h.actor(t, { stage: STAGE_COMPLETE, at: [3605, 3366, 0] });
  wearOutfit(done);
  await h.clickObject(done, BANK_BOOTH, [3605, 3368], 2);
  assert.equal(done.player.getInterfaceId(), 12, "once disguised the booth opens the bank");
});

test("an item used on a Darkmeyer banker or booth gets the same refusal as their Bank option", async (t) => {
  const { core } = h;
  const noted = (id) => core.ItemDefinition.forId(id).getNoteId();
  const items = [[noted(core.ItemIdentifiers.WOOL), 3], [core.ItemIdentifiers.COINS, 3000], [core.ItemIdentifiers.LOOTING_BAG_NOTE, 1], [core.ItemIdentifiers.RAKE, 1]];
  for (const [stage, refusal] of [[STAGE_DARKMEYER, "Newcomers aren't allowed to use the bank"], [STAGE_COMPLETE, SLAVE_PENS]]) {
    for (const [itemId, amount] of items) {
      for (const on of ["banker", "booth"]) {
        const f = h.actor(t, { stage, at: [3605, 3366, 0] });
        f.player.getInventory().setItem(0, new core.Item(itemId, amount));
        const target = on === "banker"
          ? { type: "item_on_npc", targetIndex: h.spawn(f, BANKER, [3605, 3365, 0]).getIndex() }
          : { type: "item_on_object", objectId: BANK_BOOTH, x: 3605, y: 3368 };
        const lines = await h.converse(f, async () => {
          await h.dispatch(f, { ...target, itemId, slot: 0, widgetId: core.Inventory.INTERFACE_ID });
          for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
        });
        const what = `${itemId} on the ${on} at ${stage}: ${JSON.stringify(lines)}`;
        assert.ok(lines.some((line) => line.includes(refusal)), what);
        assert.ok(!lines.some((line) => line.startsWith("MENU")), what);
        assert.deepEqual([f.player.getInventory().getItems()[0].getId(), f.player.getInventory().getAmount(itemId)], [itemId, amount], what);
      }
    }
  }

  const welcome = h.actor(t, { stage: STAGE_COMPLETE, at: [3605, 3366, 0] });
  wearOutfit(welcome);
  welcome.player.getInventory().setItem(0, new core.Item(noted(core.ItemIdentifiers.WOOL), 3));
  const banker = h.spawn(welcome, BANKER, [3605, 3365, 0]);
  await h.dispatch(welcome, { type: "item_on_npc", targetIndex: banker.getIndex(), itemId: noted(core.ItemIdentifiers.WOOL), slot: 0, widgetId: core.Inventory.INTERFACE_ID });
  for (let i = 0; i < 10 && !h.shown(welcome); i++) h.tick(welcome);
  assert.equal(core.MultiChatboxPrompt.getPending(welcome.player)?.title, "Un-note the banknotes?", "disguised, nothing refuses");
});

test("any of the seamstress's scented outfits is a disguise at the bank", async (t) => {
  const f = h.actor(t, { stage: STAGE_COMPLETE, at: [3605, 3366, 0] });
  wearOutfit(f, SEAMSTRESS_OUTFIT);
  const lines = await h.converse(f, () => h.clickObject(f, BANK_BOOTH, [3605, 3368], 2));
  assert.deepEqual(lines, [], "nothing refuses the blazer, coat tails and shoes");
  assert.equal(f.player.getInterfaceId(), 12, "the booth opens the bank");
});

test("while infiltrating, the shops refuse a newcomer, in the shopkeeper's own name", async (t) => {
  const f = h.actor(t, { stage: STAGE_DARKMEYER, at: [3605, 3366, 0] });
  const drasdan = h.spawn(f, DRASDAN, [3605, 3365, 0]);
  const lines = await h.converse(f, () => h.talk(f, drasdan, 3)); // Trade
  assert.ok(lines.includes("Drasdan Ranor: To you? Nothing."), `the shopkeeper refuses under his name: ${JSON.stringify(lines)}`);
  assert.ok(lines.includes("Drasdan Ranor: You're new here. I don't sell to new blood. Make a name for yourself and maybe I'll reconsider."));
  assert.ok(!lines.some((line) => line.startsWith("Vendor")), "no \"Vendor\"");

  // The seamstress refuses too (Wiki: Darkmeyer Seamstress needs the quest and the outfit).
  const varrian = h.spawn(f, VARRIAN, [3606, 3365, 0]);
  const hers = await h.converse(f, () => h.talk(f, varrian, 3));
  assert.ok(hers.includes("Varrian Sobak: To you? Nothing."), `the seamstress refuses: ${JSON.stringify(hers)}`);
});

test("while infiltrating, Grinka's Talk-to purchase is refused as her Trade is", async (t) => {
  // Disguised, so her menu is offered (undisguised she only sends the player to the pens).
  const f = h.actor(t, { stage: STAGE_DARKMEYER, at: [3605, 3366, 0] });
  wearOutfit(f);
  const grinka = h.spawn(f, GRINKA, [3605, 3365, 0]);
  const lookups = shopLookups(t);
  const lines = await h.converse(f, () => h.talk(f, grinka, 1), ["Yes please."]);
  assert.ok(lines.includes("Grinka Krast: To you? Nothing."), `refused: ${JSON.stringify(lines)}`);
  assert.equal(lookups.count, 0, "the lantern shop's open step is not reached");

  // Once trusted the same answer reaches it (so the check above can see it).
  const done = h.actor(t, { stage: STAGE_COMPLETE, at: [3605, 3366, 0] });
  wearOutfit(done);
  const doneGrinka = h.spawn(done, GRINKA, [3606, 3365, 0]);
  await h.converse(done, () => h.talk(done, doneGrinka, 1), ["Yes please."]);
  assert.ok(lookups.count > 0, "after the quest, disguised, the lantern shop's open step is reached");
});

test("after the quest, undisguised, the shopkeepers send the player back to the slave pens", async (t) => {
  // rsprox-3052-rev231 tick 2028 (normal world): Talk-to Drasdan Ranor at myq5 138 without the outfit.
  for (const [npcId, op, name] of [[DRASDAN, 1, "Drasdan Ranor"], [DRASDAN, 3, "Drasdan Ranor"], [VARRIAN, 3, "Varrian Sobak"]]) {
    const f = h.actor(t, { stage: STAGE_COMPLETE, at: [3605, 3366, 0] });
    const npc = h.spawn(f, npcId, [3605, 3365, 0]);
    assert.deepEqual(await h.converse(f, () => h.talk(f, npc, op)), [`${name}: ${SLAVE_PENS}`], `${name}, op ${op}`);
  }
  // Every click gets it, not only the first (the harness records a repeated identical line once, so the box is read).
  const f = h.actor(t, { stage: STAGE_COMPLETE, at: [3605, 3366, 0] });
  const drasdan = h.spawn(f, DRASDAN, [3605, 3365, 0]);
  await h.converse(f, () => h.talk(f, drasdan, 3));
  assert.equal(h.shown(f), null, "the first line is closed");
  await h.talk(f, drasdan, 3);
  assert.equal(h.shown(f)?.text, SLAVE_PENS, "the second Trade says it again");
});

test("while infiltrating, attacking the city's vampyres would blow the cover", async (t) => {
  const f = h.actor(t, { stage: STAGE_DARKMEYER, at: [3605, 3366, 0] });
  const vyrewatch = h.spawn(f, VYREWATCH, [3605, 3365, 0]);
  const attackOp = h.core.NpcDefinition.forId(VYREWATCH).getActions().indexOf("Attack") + 1;
  await h.talk(f, vyrewatch, attackOp);
  run(f, 3);
  assert.ok(
    f.messages.some((message) => String(message.text).includes("Attacking the vampyres will blow your cover.")),
    "the attack is refused with the cover message"
  );

  const done = h.actor(t, { stage: STAGE_COMPLETE, at: [3605, 3366, 0] });
  const doneVyrewatch = h.spawn(done, VYREWATCH, [3605, 3365, 0]);
  await h.talk(done, doneVyrewatch, attackOp);
  run(done, 3);
  assert.ok(
    !done.messages.some((message) => String(message.text).includes("blow your cover")),
    "once the quest is done the cover rule no longer applies"
  );

  // Outside the walls (Meiyerditch, by the rubble) the city's cover does not reach.
  const outside = h.actor(t, { stage: STAGE_DARKMEYER, at: [3643, 3207, 0] });
  const outsideVyrewatch = h.spawn(outside, VYREWATCH, [3644, 3207, 0]);
  await h.talk(outside, outsideVyrewatch, attackOp);
  run(outside, 3);
  assert.ok(
    !outside.messages.some((message) => String(message.text).includes("blow your cover")),
    "outside Darkmeyer the cover rule does not apply"
  );
  assert.equal(outside.player.getCombat().getTarget(), outsideVyrewatch, "and the attack goes ahead");
});

test("while infiltrating, a corpse cart refuses a severed leg", async (t) => {
  const f = h.actor(t, { stage: STAGE_DARKMEYER, at: [3606, 3315, 0] });
  const lines = await h.converse(f, () => h.clickObject(f, CORPSE_CART, [3606, 3314]));
  assert.ok(
    lines.some((line) => line.includes("Now's not the time for searching through corpses")),
    "the player refuses himself (transcript)"
  );
});
