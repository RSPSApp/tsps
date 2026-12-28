// Run after `yarn build`: node --test tests/blood-moon-supplies.test.cjs
//
// The Blood Moon Rises, where the player restocks before the big fights, clicked as packets with every plugin loaded:
// the shelter in the forest and the palace's supply table open the supply shop (rsprox 4288, ticks 18940, 19561, 19576,
// 21665, 22983), and the hall is defended with a hammer and 40 healing potions (tick 23891).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const SHELTER = [61941, 2961, 7823], TABLE = [62068, 3158, 7832], CHEST = [61764, 2503, 7386];
const SHOP = 819, DEPOSIT_BOX = 192, SHOP_ROW = 16873, LAST_SHOP_VARP = 3874;

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2961, 7823], [3158, 7832], [3168, 7857], [2503, 7386]], { definitions: true });
});
after(() => h.teardown());

const click = async (f, [id, x, y], clickType = 1) => {
  await h.dispatch(f, { type: "object_option", id, x, y, clickType });
  h.ticks(f, 8);
};
const open = (f) => f.player.getInterfaceId();
const close = (f) => { f.player.getPacketSender().sendInterfaceRemoval(); h.ticks(f, 2); };
const shopRow = (f) => f.calls.filter((c) => c.name === "sendConfig" && c.args[0] === LAST_SHOP_VARP).at(-1)?.args[1];

test("the shelter remains hand out supplies: at once, by its question, and take deposits", async (t) => {
  const f = h.actor(t, { at: [2960, 7820, 0], stage: 50, attributes: { [`${Q}blood-hunt`]: { nativeStage: 92 } } });
  h.ticks(f, 2);
  await click(f, SHELTER, 2);
  assert.equal(open(f), SHOP, "Take-supplies");
  assert.equal(shopRow(f), SHOP_ROW, "the same shop as live");
  close(f);

  await click(f, SHELTER, 1);
  assert.equal(h.shown(f)?.title, "A selection of useful supplies have been left here.");
  await h.choose(f, "Take some supplies.");
  h.ticks(f, 2);
  assert.equal(open(f), SHOP, "Search, first answer");
  close(f);

  await click(f, SHELTER, 1);
  await h.choose(f, "Deposit some items.");
  h.ticks(f, 2);
  assert.equal(open(f), DEPOSIT_BOX, "Search, second answer");
  close(f);

  await click(f, SHELTER, 3);
  assert.equal(open(f), DEPOSIT_BOX, "Deposit");
});

test("the final chest's question opens the shop and the deposit box", async (t) => {
  const f = h.actor(t, { at: [2505, 7384, 0], stage: 100, attributes: { [`${Q}final-portal-used`]: true } });
  h.ticks(f, 2);
  for (const [answer, id] of [["Take some supplies.", SHOP], ["Deposit some items.", DEPOSIT_BOX]]) {
    await click(f, CHEST);
    await h.choose(f, answer);
    h.ticks(f, 2);
    assert.equal(open(f), id, answer);
    close(f);
  }
});

test("the palace's supply table is left alone until Sugadinti sends the player to the bridge", async (t) => {
  const early = h.actor(t, { at: [3160, 7834, 1], stage: 60 });
  h.ticks(early, 2);
  await h.dispatch(early, { type: "object_option", id: TABLE[0], x: TABLE[1], y: TABLE[2], clickType: 1 });
  h.ticks(early, 8);
  assert.equal(h.shown(early)?.text, "There are various supplies on the table, but you leave them as you don't need them right now.");
  assert.notEqual(open(early), SHOP);

  for (const [name, state] of [
    ["her last line is said, the siege has not begun", { stage: 60, attributes: { [`${Q}preparations`]: { sugadintiReady: true } } }],
    ["during the siege", { stage: 70 }],
  ]) {
    const f = h.actor(t, { at: [3160, 7834, 1], ...state });
    h.ticks(f, 2);
    await click(f, TABLE);
    assert.equal(open(f), SHOP, name);
    assert.equal(shopRow(f), SHOP_ROW, name);
  }
});

test("the supplies, Spines and castle finds stay out of the bank, and what may be banked goes in", (t) => {
  const { Bank, ItemIdentifiers: I } = h.core;
  const kept = [I.MYSTERIOUS_JERKY, I.PUTRID_STICKY_POTION_4_, I.SPINE, I.MYRMEL_KEY];
  const f = h.actor(t, { at: [2960, 7820, 0], stage: 50, items: [...kept, I.HALLOWED_FLAIL, I.SHARK] });
  const banked = (id) => f.player.getBanks().some((tab) => tab?.contains(id));
  f.messages.length = 0;
  Bank.depositItems(f.player, f.player.getInventory(), true);
  assert.deepEqual(kept.filter((id) => banked(id) || !f.player.getInventory().contains(id)), []);
  assert.ok(banked(I.SHARK) && banked(I.HALLOWED_FLAIL));
  // rsprox 239/4288 tick 17987
  assert.deepEqual(f.messages.map((m) => m.text), ["A magical force prevents you from banking this item!"]);
});

test("the hall's defenders start with a hammer and 40 healing potions, and the rest are taken as it falls", (t) => {
  const { ItemIdentifiers: I } = h.core;
  const DEFENCE = `${Q}siege-defence`;
  const f = h.actor(t, { at: [3168, 7857, 1], stage: 70, attributes: { [DEFENCE]: { phase: "fall-back" } } });
  const count = (id) => f.player.getInventory().getAmount(id);
  h.PM.emitCustomEvent("npc-dialogue:action", { player: f.player, stepId: "vqg4qO", kind: "action" });
  assert.equal(f.player.getAttribute(DEFENCE).phase, "hall", "the defence starts");
  assert.deepEqual([count(I.HAMMER), count(I.HEALING_POTION)], [1, 40]);

  const state = f.player.getAttribute(DEFENCE);
  f.player.getInventory().deleteNumber(I.HEALING_POTION, 30);
  f.player.setAttribute(DEFENCE, { ...state, integrity: 1, damaged: { "3174,7855": true, "3162,7855": true }, timer: 100 });
  h.PM.emitPlayerProcess({ player: f.player });
  h.ticks(f, 3);
  assert.ok(f.messages.some((m) => m.text === "You failed to defend the hideout!"));
  assert.deepEqual([count(I.HAMMER), count(I.HEALING_POTION)], [1, 40], "topped up for another try");

  f.player.setAttribute(DEFENCE, { ...f.player.getAttribute(DEFENCE), integrity: 1, damaged: { "3174,7855": true, "3162,7855": true }, timer: 0 });
  h.PM.emitPlayerProcess({ player: f.player });
  h.ticks(f, 3);
  assert.equal(f.player.getAttribute(DEFENCE).phase, "breach");
  assert.equal(count(I.HEALING_POTION), 0);
});

test("the putrid sticky potion is a stamina potion that only works in Vampyrium", async (t) => {
  const { ItemIdentifiers: I } = h.core;
  const drinkOne = async (at) => {
    const f = h.actor(t, { at, stage: 50, items: [I.PUTRID_STICKY_POTION_4_] });
    h.ticks(f, 2);
    f.player.setRunEnergy(10);
    const items = f.player.getInventory().getItems();
    const slot = items.findIndex((entry) => entry?.getId() === I.PUTRID_STICKY_POTION_4_), item = items[slot];
    h.PM.emitItemAction({ player: f.player, item, itemId: item.getId(), slot, clickType: 1, handled: false });
    return { left: f.player.getInventory().getItems()[slot].getId(), energy: f.player.getRunEnergy(), line: f.messages.at(-1)?.text,
      ends: Number(f.player.getAttribute("potions:stamina:end") ?? 0) - Date.now() };
  };
  const forest = await drinkOne([2960, 7820, 0]);
  assert.equal(forest.left, I.PUTRID_STICKY_POTION_3_);
  assert.equal(forest.energy, 30, "20% run energy");
  assert.ok(forest.ends > 110_000 && forest.ends <= 120_000, `two minutes of slower drain, got ${forest.ends}`);
  assert.equal(forest.line, "You drink the putrid sticky potion. You feel oddly energetic.");

  const town = await drinkOne([3222, 3218, 0]);
  assert.equal(town.left, I.PUTRID_STICKY_POTION_4_, "not a drop of it elsewhere");
  assert.equal(town.energy, 10);
  assert.equal(town.line, "Given you're not in a hostile environment where supplies aren't highly limited, you don't see any need to consume something as disgusting as this.");
});
