// Run after `yarn build`: node --test tests/sins-darkmeyer-access.test.cjs
// Sins of the Father: Darkmeyer's newcomer rules (transcript "Darkmeyer interactions"; Wiki
// "Darkmeyer bank"): while infiltrating the bankers refuse the bank, the shops refuse trade,
// attacking the city's vampyres would blow the cover, and a corpse cart refuses a severed leg.
// Once the quest is done the outfit still gates the bank until The Blood Moon Rises is done. The
// bank booths refuse as the bankers do; the cover rules hold only inside the city walls.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "sins_of_the_father";
const STAGE_DARKMEYER = 90;
const STAGE_COMPLETE = 138;
const BANKER = 9718; // darkm_banker_female
const DRASDAN = 9721; // Darkmeyer General Store
const CORPSE_CART = 39161; // darkm_corpse_cart_diagonal
const VYREWATCH = 8256;
const BANK_BOOTH = 39238; // darkm_bankbooth
const OUTFIT = [
  ["BODY_SLOT", 24676], // vyre noble top
  ["LEG_SLOT", 24678], // vyre noble legs
  ["FEET_SLOT", 24680], // vyre noble shoes
];

before(() => h.setup([[3606, 3314], [3605, 3368], [3644, 3207]], { definitions: true }));
after(() => h.teardown());

function wearOutfit(f) {
  const { Equipment, Item } = h.core;
  for (const [slot, id] of OUTFIT) {
    f.player.getEquipment().setItem(Equipment[slot], new Item(id, 1));
  }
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

test("after the quest, the bank still needs the outfit worn (until The Blood Moon Rises)", async (t) => {
  const undressed = h.actor(t, { stage: STAGE_COMPLETE, at: [3605, 3366, 0] });
  const banker = h.spawn(undressed, BANKER, [3605, 3365, 0]);
  const refused = await bank(undressed, banker);
  assert.ok(refused.some((line) => line.includes("Newcomers aren't allowed")), "refused without the outfit");

  const dressed = h.actor(t, { stage: STAGE_COMPLETE, at: [3605, 3366, 0] });
  wearOutfit(dressed);
  const dressedBanker = h.spawn(dressed, BANKER, [3605, 3365, 0]);
  const allowed = await bank(dressed, dressedBanker);
  assert.ok(!allowed.some((line) => line.includes("Newcomers aren't allowed")), "with the outfit worn nothing refuses");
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

test("a Darkmeyer bank booth refuses a newcomer as the bankers do", async (t) => {
  const f = h.actor(t, { stage: STAGE_DARKMEYER, at: [3605, 3366, 0] });
  const lines = await h.converse(f, () => h.clickObject(f, BANK_BOOTH, [3605, 3368], 2)); // Bank
  assert.ok(lines.some((line) => line.includes("Newcomers aren't allowed to use the bank")), "the booth's Bank is refused");
  assert.notEqual(f.player.getInterfaceId(), 12, "the bank does not open");

  const done = h.actor(t, { stage: STAGE_COMPLETE, at: [3605, 3366, 0] });
  wearOutfit(done);
  await h.clickObject(done, BANK_BOOTH, [3605, 3368], 2);
  assert.equal(done.player.getInterfaceId(), 12, "once trusted the booth opens the bank");
});

test("while infiltrating, the shops refuse a newcomer", async (t) => {
  const f = h.actor(t, { stage: STAGE_DARKMEYER, at: [3605, 3366, 0] });
  const drasdan = h.spawn(f, DRASDAN, [3605, 3365, 0]);
  const lines = await h.converse(f, () => h.talk(f, drasdan, 3)); // Trade
  assert.ok(lines.some((line) => line.includes("To you? Nothing.")), "the shopkeeper refuses");
  assert.ok(lines.some((line) => line.includes("I don't sell to new blood")), "because the player is new");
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
