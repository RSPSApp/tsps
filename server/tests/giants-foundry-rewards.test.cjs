// Run after `yarn build`: node --test tests/giants-foundry-rewards.test.cjs
// Giants' Foundry, "Objectives and rewards": Kovac pays for a finished sword once, however often
// Hand-in is clicked or the chat continued, and pays nothing for an unfinished one; the reward shop
// debits Foundry Reputation once per purchase and never for a refused one. Real Players and dialogue
// chains, Kovac's own Hand-in handler, and the shop's stock as the cache lists it.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const Shared = require("../plugins/minigames/giantsfoundry/Shared.GiantsFoundry");
const Kovac = require("../plugins/minigames/giantsfoundry/Kovac.GiantsFoundry");
const RewardShop = require("../plugins/minigames/giantsfoundry/RewardShop.GiantsFoundry");
const Rewards = require("../plugins/minigames/giantsfoundry/Rewards.GiantsFoundry");

const core = PluginManager.getCoreApi();
const COINS = 995;
const LOGS = 1511;
const GROG = 27014;
const BEER_GLASS = 1919;
const DOUBLE_AMMO_MOULD = 27012; // a shop item that also needs Dwarf Cannon
const QUALITY = 120;
/** Kovac's NPC options, as the plugin registers them. */
const kovac = {};

before(async () => {
  await CachePipeline.initialize(process.cwd());
  Shared.bind(PluginManager.createApi("GiantsFoundryRewardsTest"));
  Kovac({ onNpcInteraction: (_name, options) => Object.assign(kovac, options), onCustomEvent() {}, onNpcDialogueCondition() {}, onPlayerLogout() {}, onServerShutdown() {} });
});

/** A registered player with a fake session and a message log. */
function player(t, name) {
  const p = new Player(null);
  p.setUsername(name);
  p.setLocation(new core.Location(3368, 11486, 0));
  t.mock.method(p, "getSession", () => ({ sendClientPacket: () => true, write() {} }));
  t.mock.method(p, "isRegistered", () => true);
  p.messages = [];
  t.mock.method(p, "sendMessage", (text) => p.messages.push(text));
  return p;
}

/** Every coin the player has, carried or banked: Kovac pays into the bank when it has room. */
function coins(p) {
  const banked = p.getBanks().reduce((sum, tab) => sum + (tab?.getAmount(COINS) ?? 0), 0);
  return banked + p.getInventory().getAmount(COINS);
}

function smithingXp(p) {
  return p.getSkillManager().getExperience(core.Skill.SMITHING);
}

/** A commission whose sword is held at the given completion, as Kovac's Hand-in expects it. */
function swordInHand(p, completion) {
  Kovac.giveCommission(p, Kovac.PAIRS[0]);
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(Shared.ITEM.PREFORM, 1));
  Shared.set(p, Shared.VARBIT.PREFORM_QUALITY, QUALITY);
  Shared.set(p, Shared.VARBIT.COMPLETION, completion);
}

/** Continues the chat until nothing is left to continue. */
function continueAll(p) {
  for (let i = 0; i < 20 && p.getDialogueManager().isActive(); i++) p.getDialogueManager().advance();
  assert.equal(p.getDialogueManager().isActive(), false, "the chat ends");
}

test("Kovac pays for a finished sword once, however often Hand-in is clicked or the chat continued", (t) => {
  const p = player(t, "foundry-hand-in");
  swordInHand(p, 1000);
  const startXp = smithingXp(p);
  // Two clicks before the chat is continued: the second "Hand over." replaces the first.
  kovac["Hand-in"]({ player: p });
  kovac["Hand-in"]({ player: p });
  continueAll(p);
  assert.equal(coins(p), Kovac.swordXp(QUALITY) * 2, "paid once: twice the sword's XP in coins (Wiki)");
  assert.equal(Shared.reputation(p), QUALITY, "the quality once, in Foundry Reputation");
  const gainedXp = smithingXp(p) - startXp;
  assert.ok(gainedXp > 0, "Smithing XP awarded");
  assert.equal(Kovac.hasCommission(p), false, "the commission is done");
  assert.equal(Shared.wornPreform(p), false, "the sword is handed over");

  // Hand-in again: nothing is left to pay for.
  kovac["Hand-in"]({ player: p });
  continueAll(p);
  assert.equal(coins(p), Kovac.swordXp(QUALITY) * 2, "no second payment");
  assert.equal(Shared.reputation(p), QUALITY, "no second reputation");
  assert.equal(smithingXp(p) - startXp, gainedXp, "no second XP");
});

test("an unfinished sword is refused, pays nothing and stays in hand", (t) => {
  const p = player(t, "foundry-unfinished");
  swordInHand(p, 999);
  const startXp = smithingXp(p);
  kovac["Hand-in"]({ player: p });
  continueAll(p);
  assert.equal(coins(p), 0);
  assert.equal(Shared.reputation(p), 0);
  assert.equal(smithingXp(p), startXp);
  assert.equal(Kovac.hasCommission(p), true, "the commission stays");
  assert.equal(Shared.wornPreform(p), true, "and so does the sword");
});

test("Kovac's grog: two spam lines and the drinking sound, as recorded (rsprox.net 1659, tick 139)", (t) => {
  const p = player(t, "foundry-grog");
  const sent = [], drink = {};
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendTypedMessage", (type, text) => { sent.push([type, text]); return sender; });
  t.mock.method(sender, "sendSound", (id) => { sent.push(id); return sender; });
  Rewards({ onItemOnItem() {}, onItemOnNpc() {}, onItemAction: (_name, options) => Object.assign(drink, options) });
  p.getInventory().adds(GROG, 1);
  drink.Drink({ player: p, itemId: GROG });
  const { SPAM } = core.ChatType;
  assert.deepEqual(sent, [[SPAM, "You drink Kovac's grog."], [SPAM, "It tastes like giants' feet."], 2401]);
  assert.deepEqual(p.messages, []);
  assert.deepEqual([p.getInventory().getAmount(GROG), p.getInventory().getAmount(BEER_GLASS)], [0, 1]);
});

test("a reward-shop purchase debits Foundry Reputation once, and a refused one debits nothing", (t) => {
  const p = player(t, "foundry-shop");
  const stock = [...RewardShop.entries().values()];
  const item = stock.find((entry) => !entry.mould && entry.itemId > 0 && entry.itemId !== DOUBLE_AMMO_MOULD && entry.cost > 0
    && core.ItemDefinition.forId(entry.itemId)?.isStackable?.() !== true);
  assert.ok(item, "the cache stock has an unstackable item");
  const carried = () => p.getInventory().getAmount(item.itemId);

  // Buy 5: one debit of five times the cost, five items.
  Shared.setReputation(p, item.cost * 5 + 7);
  RewardShop.buy(p, item.index, 5);
  assert.equal(Shared.reputation(p), 7);
  assert.equal(carried(), 5);
  assert.ok(p.messages.includes(RewardShop.MESSAGE.ITEM));

  // Buy 5 again with 7 left: refused, nothing debited or given.
  RewardShop.buy(p, item.index, 5);
  assert.equal(Shared.reputation(p), 7);
  assert.equal(carried(), 5);
  assert.ok(p.messages.includes(RewardShop.MESSAGE.TOO_POOR));

  // Enough reputation but four free slots for five items: refused before the debit.
  Shared.setReputation(p, item.cost * 10);
  while (p.getInventory().getFreeSlots() > 4) p.getInventory().adds(LOGS, 1);
  RewardShop.buy(p, item.index, 5);
  assert.equal(Shared.reputation(p), item.cost * 10);
  assert.equal(carried(), 5);
  assert.ok(p.messages.includes(RewardShop.MESSAGE.NO_SPACE));

  // A mould is bought once: buying one already owned debits nothing.
  const mould = stock.find((entry) => entry.mould && entry.cost > 0);
  assert.ok(mould, "the cache stock has a mould");
  Shared.setReputation(p, mould.cost * 2);
  RewardShop.buy(p, mould.index, 1);
  assert.equal(Shared.get(p, mould.mould.varbit), 1, "the mould is unlocked");
  assert.equal(Shared.reputation(p), mould.cost);
  RewardShop.buy(p, mould.index, 1);
  assert.equal(Shared.reputation(p), mould.cost, "owned already: no second debit");
});
