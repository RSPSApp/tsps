/**
 * Dairy churns: Churn (or milk, cream or butter used on a churn) opens "What would you like to
 * make?" with Cream, Butter and Cheese, and churns one item per cycle. Levels, XP, inputs and
 * cycle lengths are the Wiki's (Dairy churn, Pot of cream, Pat of butter, Cheese) in
 * plugins/skills/data/cooking.json; the menu, animation, butter line, slots and timing are from
 * rsprox captures (recordings 90 and 1105). See docs/cooking.md.
 */
const { scheduledTicks } = require("../SkillActions");
const Common = require("./Common.Cooking");
const DATA = require("../data/cooking.json").churn;
const FreeToPlay = require("../../modes/FreeToPlay.plugin");
const HomeTeleport = require("../../combat/HomeTeleportSequence");

/** The menu title and clientscript skillmulti_setup's first argument (rsprox captures 90, 1105). */
const MENU_TITLE = "What would you like to make?";
const MENU_MODE = 0;
/** Recording local 1003265, t323. */
const NOTHING_TO_CHURN_MESSAGE = "You need some milk, cream or butter to use in the churn.";

/**
 * The most one choice makes: the interface's own limit, which only a bottomless milk bucket gets past. Wiki: its cheese
 * has "an AFK timer of 7 minutes", and 28 at 26 ticks each are 7 minutes 17 seconds.
 */
const MOST_AT_ONCE = 28;

let tables = null;

/**
 * The churn data by cache id: inputs in the order a product prefers them, and each input's products. An input with
 * `usesOf` (the bottomless milk bucket) stands for that other input and makes what it makes.
 */
function churnData() {
  if (tables) return tables;
  const obj = (name) => Common.gameval("obj", name);
  const inputs = DATA.inputs.map((row) => ({
    ...row, id: obj(row.input), returnId: row.returns ? obj(row.returns) : null, usesOfId: row.usesOf ? obj(row.usesOf) : null,
  }));
  const inputById = new Map(inputs.map((input) => [input.id, input]));
  const products = DATA.products.map((row) => ({
    ...row, input: inputById.get(obj(row.input)), productId: obj(row.product), seqId: Common.gameval("seq", row.seq),
  }));
  for (const input of inputs.filter((row) => row.usesOfId !== null)) {
    products.push(...products.filter((row) => row.input.id === input.usesOfId).map((row) => ({ ...row, input })));
  }
  const productOrder = Object.keys(DATA.labels).map(obj);
  const labels = new Map(Object.entries(DATA.labels).map(([name, label]) => [obj(name), label]));
  tables = { inputs, products, productOrder, labels };
  return tables;
}

/** How many of an input the player carries; for a bottomless milk bucket (`input.item`, or any), the uses of regular milk in it. */
function amountOf(player, input) {
  if (input.usesOfId === null) return player.getInventory().getAmount(input.id);
  const request = { player, type: input.usesOfId, item: input.item, holds: false, uses: 0 };
  Common.api.emitCustomEvent("bottomless-milk:holds", request);
  return request.uses;
}

/**
 * Ours: each product is churned from the inputs carried, the most processed first (butter before
 * cream before milk, and buckets of milk before a bottomless one), moving to the next when one runs
 * out; `used` limits it to the item used on the churn. Product to its rows, in that order.
 */
function choices(player, used = null) {
  const { inputs, products, productOrder } = churnData();
  const wanted = used === null ? inputs : inputs.filter((input) => input.id === used.itemId).map((input) => ({ ...input, item: used.item }));
  const carried = wanted.filter((input) => amountOf(player, input) > 0);
  const chosen = new Map();
  for (const productId of productOrder) {
    const rows = carried.flatMap((input) => products.filter((product) => product.productId === productId && product.input.id === input.id)
      .map((product) => ({ ...product, input })));
    if (rows.length > 0) chosen.set(productId, rows);
  }
  return chosen;
}

/** The first of these rows whose input the player still carries, or null. */
function nextRow(player, rows) {
  return rows.find((row) => amountOf(player, row.input) > 0) ?? null;
}

function carriedFor(player, rows) {
  return Math.min(MOST_AT_ONCE, rows.reduce((total, row) => total + amountOf(player, row.input), 0));
}

/** "You churn your milk to make butter." (rsprox captures 90, 1105); the other pairs follow it (Ours). */
function churnMessage(row) {
  return `You churn your ${row.input.name} to make ${row.name}.`;
}

/**
 * One item: the product takes the input's slot and the milk's bucket a free one (rsprox capture
 * 90). Wiki: with no room, the product drops to the ground instead, and the bucket stays. A bottomless
 * milk bucket gives up one use and keeps its slot.
 */
function churnOne(player, row) {
  const { Item, ItemOnGroundManager, Skill } = Common.core;
  const inventory = player.getInventory();
  const slot = inventory.getSlotForItemId(row.input.id);
  if (slot < 0) return false;
  const product = new Item(row.productId, 1);
  if (row.input.usesOfId !== null) {
    const use = { player, type: row.input.usesOfId, item: row.input.item, spent: false };
    Common.api.emitCustomEvent("bottomless-milk:spend", use);
    if (!use.spent) return false;
    if (inventory.getFreeSlots() > 0) inventory.addItem(product);
    else ItemOnGroundManager.registers(player, product);
  } else if (row.input.returnId === null) {
    inventory.setItem(slot, product);
  } else if (inventory.getFreeSlots() > 0) {
    inventory.setItem(slot, product);
    inventory.addItem(new Item(row.input.returnId, 1));
  } else {
    inventory.setItem(slot, new Item(row.input.returnId, 1));
    ItemOnGroundManager.registers(player, product);
  }
  inventory.refreshItems();
  Common.spam(player, churnMessage(row));
  Common.addXp(player, row.xp);
  Common.api.emitCustomEvent("skills:produced", { player, skill: Skill.COOKING, itemId: row.productId, amount: 1, xp: row.xp, kind: "churn" });
  return true;
}

function playChurn(player, row) {
  player.performAnimation(new Common.core.Animation(row.seqId));
}

/** Changes with every teleport the player starts or lands from. */
const teleports = (player) => `${player.getTeleportSerial()} ${player.getTeleportStarts()}`;

/**
 * Churns `amount`: the animation plays on the choice, the first item comes a cycle less a tick
 * later and each next one a full cycle after that, the animation starting again with each item
 * that has another after it (rsprox capture 90: butter 18 ticks after the choice, then 19). A teleport ends it,
 * a home teleport from its cast on.
 */
function start(player, rows, amount) {
  Common.core.TaskManager.cancelTasks(player.getIndex());
  let row = nextRow(player, rows);
  if (!row) return;
  let remaining = amount;
  let wait = scheduledTicks(Common.api, player, Common.core.Skill.COOKING, row.ticks - 1);
  playChurn(player, row);
  const before = teleports(player);
  Common.run(player, () => {
    if (teleports(player) !== before || HomeTeleport.isCasting(player) || player.getMovementQueue().isMovementBlocked()) return false;
    if (--wait > 0) return true;
    const actions = Common.actionsPerCycle(player, "make");
    for (let made = 0; made < actions && remaining > 0; made++) {
      row = nextRow(player, rows);
      if (!row || !churnOne(player, row)) return false;
      remaining--;
    }
    row = nextRow(player, rows);
    if (remaining <= 0 || !row) return false;
    playChurn(player, row);
    wait = scheduledTicks(Common.api, player, Common.core.Skill.COOKING, row.ticks);
    return true;
  });
}

/** Ours: no capture refuses a churn for level; the line is the one the item-on-item recipes use. */
function hasLevel(player, row) {
  if (Common.level(player) >= row.level) return true;
  const name = Common.core.ItemDefinition.forId(row.productId).getName().toLowerCase();
  Common.mesbox(player, `You need a Cooking level of ${row.level} to make ${Common.withArticle(name)}.`);
  return false;
}

/** Captured with one and two buckets of milk: the menu opens either way, on the most it can make. */
function offer(player, used = null) {
  const chosen = choices(player, used);
  if (chosen.size === 0) {
    player.sendMessage(NOTHING_TO_CHURN_MESSAGE);
    return;
  }
  const items = [...chosen.keys()];
  const most = Math.max(...[...chosen.values()].map((rows) => carriedFor(player, rows)));
  const { CreationMenu } = Common.core;
  const before = teleports(player);
  player.getPacketSender().sendCreationMenu(new CreationMenu(MENU_TITLE, items, {
    execute: (itemId, amount) => {
      // Neither a teleport nor a death closes the menu.
      if (teleports(player) !== before || !player.isRegistered() || player.getHitpoints() <= 0) return;
      const rows = chosen.get(itemId);
      const row = rows && nextRow(player, rows);
      if (!row || !hasLevel(player, row)) return;
      const count = Math.min(amount, carriedFor(player, rows));
      if (count > 0) start(player, rows, count);
    },
  }, { mode: MENU_MODE, labels: items.map((id) => churnData().labels.get(id)), maxAmount: most, lastAmount: most }));
}

function isChurn(object) {
  return object?.getDefinition?.()?.getName?.() === "Dairy churn";
}

/** Wiki (Dairy churn, Cheese): churning is members-only. */
function membersWorld() {
  return Common.core.WorldDefinition.isMembersWorld();
}

/** Ours: on a free world Churn gets the members' item line (no capture), as the members-only recipes do. */
function churnClick(event) {
  if (!membersWorld()) {
    FreeToPlay.refuseItem(event.player);
    return;
  }
  offer(event.player);
}

function useOnChurn(event) {
  if (!isChurn(event.object) || !membersWorld()) return;
  if (choices(event.player, event).size === 0) return;
  event.handled = true;
  offer(event.player, event);
}

module.exports = Object.assign(function attachChurn(api) {
  api.onObjectInteraction("Dairy churn", { Churn: churnClick });
  api.onItemOnObject(useOnChurn, { noted: false });
}, { _test: { churnData, choices, churnMessage, MENU_TITLE } });
