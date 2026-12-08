/**
 * Wyson the gardener's woad leaf sale (Wiki transcript "Wyson the gardener"): 15 coins buys
 * one leaf, 20 coins buys two. The transcript's coin conditions decide which branch plays;
 * its "receive" actions take the coins and hand over the leaves.
 *
 * His mole-part trade (Wiki "Wyson the gardener", Mole parts): with a mole claw or skin in the
 * inventory he opens with the trade, and with an immaculate mole skin he adds the extra-nests
 * line. Each claw or skin becomes one nest, each immaculate skin five; every nest is a Wyson seed
 * nest (72%), a ring nest (20%) or an empty nest (8%). Noted parts count. Nests that fit are
 * placed in the first free slots; each leftover type becomes its own nest box, and a trade that
 * cannot hold one box per leftover type is refused (Wiki: Wyson the gardener, Nest box).
 * As live, the trade happens when the player's "Okay, I will trade the mole parts." is continued,
 * the parts come out and the chat closes (rsprox capture local 1000323, tick 13641).
 *
 * Nest boxes store their count on the item. Check reports it. Extract works in the bank or the
 * Grand Exchange and gives as many nests as the inventory can hold.
 */
const PAGE = "Wyson the gardener";
const MOLE_PARTS_VARIANT = "standard-dialogue-talking-to-wyson-with-mole-parts-in-inventory";
const IMMACULATE_VARIANT = "standard-dialogue-talking-to-wyson-with-immaculate-mole-skin-in-inventory";
/** The two variants' "Wyson exchanges mole parts for nests/nest boxes." action ids. */
const TRADE_STEPS = new Set(["T0rsOq", "XwNH58"]);
const IMMACULATE_NESTS = 5;
/** Receive action id -> { price, leaves }. */
const SALES = new Map([
  ["bywQsQ", { price: 15, leaves: 1 }],
  ["F6m-S9", { price: 20, leaves: 2 }],
]);
/** Condition text -> coins needed (negative: the player has fewer than that). */
const COIN_CONDITIONS = new Map([
  ["If the player has at least 15 coins:", 15],
  ["If the player doesn't have 15 coins:", -15],
  ["If the player has at least 20 coins:", 20],
  ["If the player doesn't have 20 coins:", -20],
]);
const NOT_ENOUGH_COINS_LINE = "I don't have enough coins to buy the leaves. I'll come back later.";
const NO_ROOM_MESSAGE = "You don't have enough inventory space.";
const MEMBERS_WORLD_MESSAGE = "To use this item please login to a members' world.";
const NEST_BOX_COUNT = "nest-box-count";
const BANK_INTERFACE = 12;
const GRAND_EXCHANGE_INTERFACE = 465;
const EXTRACT_REFUSAL = "You can only empty this in a bank or the Grand Exchange.";

function plainId(core, id) {
  const definition = core.ItemDefinition?.forId?.(id);
  if (definition?.isNoted?.()) {
    const unnoted = definition.unNote?.();
    return Number.isInteger(unnoted) && unnoted >= 0 ? unnoted : id;
  }
  return id;
}

function partKind(core, id) {
  const plain = plainId(core, id);
  const ids = core.ItemIdentifiers;
  if (plain === ids.MOLE_CLAW || plain === ids.MOLE_SKIN) return "part";
  if (plain === ids.IMMACULATE_MOLE_SKIN) return "immaculate";
  return null;
}

function nestKind(core, nestId) {
  const ids = core.ItemIdentifiers;
  if (nestId === ids.BIRD_NEST_12) return "seed";
  if (nestId === ids.BIRD_NEST_5) return "ring";
  return "empty";
}

function nestId(core, kind) {
  const ids = core.ItemIdentifiers;
  if (kind === "seed") return ids.BIRD_NEST_12;
  if (kind === "ring") return ids.BIRD_NEST_5;
  return ids.BIRD_NEST_6;
}

function boxId(core, kind) {
  const ids = core.ItemIdentifiers;
  if (kind === "seed") return ids.NEST_BOX_SEEDS__4;
  if (kind === "ring") return ids.NEST_BOX_RING_;
  return ids.NEST_BOX_EMPTY_;
}

function nestIdForBox(core, itemId) {
  const ids = core.ItemIdentifiers;
  if (itemId === ids.NEST_BOX_SEEDS__4) return ids.BIRD_NEST_12;
  if (itemId === ids.NEST_BOX_RING_) return ids.BIRD_NEST_5;
  if (itemId === ids.NEST_BOX_EMPTY_) return ids.BIRD_NEST_6;
  return null;
}

function isWyson(core, event) {
  return event.npcId === core.NpcIdentifiers.WYSON_THE_GARDENER
    && event.pages?.some(({ page }) => page === PAGE);
}

function selectVariant(core, event) {
  if (event.npcId !== core.NpcIdentifiers.WYSON_THE_GARDENER || !core.WorldDefinition.isMembersWorld()) return null;
  let immaculate = 0;
  let parts = 0;
  for (const item of event.player.getInventory().getItems()) {
    const kind = partKind(core, item?.getId?.() ?? -1);
    if (kind === "immaculate") immaculate += item.getAmount?.() ?? 1;
    else if (kind === "part") parts += item.getAmount?.() ?? 1;
  }
  if (immaculate > 0) return { page: PAGE, variant: IMMACULATE_VARIANT };
  if (parts > 0) return { page: PAGE, variant: MOLE_PARTS_VARIANT };
  return null;
}

/** Wiki: 8% empty, 72% seeds, 20% ring, per nest. */
function rollNest(core) {
  const ids = core.ItemIdentifiers;
  const roll = Math.random() * 100;
  if (roll < 72) return ids.BIRD_NEST_12;
  return roll < 92 ? ids.BIRD_NEST_5 : ids.BIRD_NEST_6;
}

function tradeMoleParts(api, event) {
  const { core } = api;
  if (!TRADE_STEPS.has(event.stepId) || !isWyson(core, event)) return;
  event.handled = true;
  // Membership may change while the dialogue is open.
  if (!core.WorldDefinition.isMembersWorld()) {
    event.player.sendMessage(MEMBERS_WORLD_MESSAGE);
    event.end = true;
    return;
  }
  const inventory = event.player.getInventory();
  const items = inventory.getItems();
  const stacks = [];
  items.forEach((item, slot) => {
    const id = item?.getId?.() ?? -1;
    const kind = partKind(core, id);
    if (!kind) return;
    stacks.push({ slot, kind, id, amount: item.getAmount?.() ?? 1 });
  });
  const buckets = { seed: 0, ring: 0, empty: 0 };
  let claws = 0;
  for (const stack of stacks) {
    const nests = stack.kind === "immaculate" ? stack.amount * IMMACULATE_NESTS : stack.amount;
    if (stack.kind === "part" && plainId(core, stack.id) === core.ItemIdentifiers.MOLE_CLAW) claws += stack.amount;
    for (let n = 0; n < nests; n++) buckets[nestKind(core, rollNest(core))] += 1;
  }
  const types = Object.entries(buckets).filter(([, count]) => count > 0);
  const total = types.reduce((sum, [, count]) => sum + count, 0);
  const freeAfter = inventory.getFreeSlots() + stacks.length;
  if (total > freeAfter && types.length > freeAfter) {
    event.player.sendMessage(NO_ROOM_MESSAGE);
    return;
  }
  const looseRoom = total <= freeAfter ? total : freeAfter - types.length;
  for (const stack of [...stacks].sort((a, b) => b.slot - a.slot)) inventory.deleteAtSlot(stack.slot, stack.amount, false);
  let looseLeft = looseRoom;
  for (const [kind, count] of types) {
    const loose = Math.min(count, looseLeft);
    looseLeft -= loose;
    for (let n = 0; n < loose; n++) inventory.add(new core.Item(nestId(core, kind), 1), false);
    const boxed = count - loose;
    if (boxed > 0) {
      const box = new core.Item(boxId(core, kind), 1);
      box.setMetaValue?.(NEST_BOX_COUNT, boxed);
      inventory.add(box, false);
    }
  }
  inventory.refreshItems();
  // `wyson:mole-claws-traded` { player, amount }: mole claws handed to Wyson (skins not counted).
  if (claws > 0) api.emitCustomEvent("wyson:mole-claws-traded", { player: event.player, amount: claws });
}

function dialogueCondition(core, event) {
  const threshold = COIN_CONDITIONS.get(event.text);
  if (threshold === undefined || !isWyson(core, event)) return null;
  const amount = event.player.getInventory().getAmount(core.ItemIdentifiers.COINS);
  return threshold > 0 ? amount >= threshold : amount < -threshold;
}

function sellWoad(core, event) {
  const sale = SALES.get(event.stepId);
  if (event.action !== "receive" || sale === undefined || !isWyson(core, event)) return;

  const inventory = event.player.getInventory();
  const coins = core.ItemIdentifiers.COINS;
  const leaf = core.ItemIdentifiers.WOAD_LEAF;
  event.handled = true;
  // The coins could have gone between the condition and this step.
  if (inventory.getAmount(coins) < sale.price) {
    event.steps = [{ player: NOT_ENOUGH_COINS_LINE }, { type: "end" }];
    return;
  }

  const leavesBefore = inventory.getAmount(leaf);
  inventory.deleteNumber(coins, sale.price);
  inventory.adds(leaf, sale.leaves);
  const given = inventory.getAmount(leaf) - leavesBefore;
  if (given !== sale.leaves) {
    if (given > 0) inventory.deleteNumber(leaf, given);
    inventory.adds(coins, sale.price);
    event.player.sendMessage(NO_ROOM_MESSAGE);
    event.end = true;
  }
}

function boxCount(item) {
  const count = Math.floor(Number(item?.getMetaValue?.(NEST_BOX_COUNT)) || 0);
  return count > 0 ? count : 0;
}

function canEmptyBoxes(player) {
  const open = player.getInterfaceId?.();
  return open === BANK_INTERFACE || open === GRAND_EXCHANGE_INTERFACE;
}

function checkBox({ player, item }) {
  const count = boxCount(item);
  player.sendMessage(count > 0 ? `The nest box contains ${count} nests.` : "The nest box is empty.");
}

function extractBox(api, event) {
  const { player, item, itemId, slot } = event;
  const nest = nestIdForBox(api.core, itemId);
  if (nest == null) return;
  event.handled = true;
  if (!canEmptyBoxes(player)) {
    player.sendMessage(EXTRACT_REFUSAL);
    return;
  }
  const inventory = player.getInventory();
  const left = boxCount(item);
  const capacity = inventory.getFreeSlots() + 1;
  const give = left <= capacity ? left : capacity - 1;
  if (give <= 0) {
    player.sendMessage(NO_ROOM_MESSAGE);
    return;
  }
  inventory.deleteAtSlot(slot, 1, false);
  for (let n = 0; n < give; n++) inventory.add(new api.core.Item(nest, 1), false);
  const remain = left - give;
  if (remain > 0) {
    const box = new api.core.Item(itemId, 1);
    box.setMetaValue?.(NEST_BOX_COUNT, remain);
    inventory.add(box, false);
  }
  inventory.refreshItems();
}

module.exports = {
  name: "Wyson",
  description: "Wyson the gardener sells woad leaves through his dialogue (15 coins for one leaf, 20 coins for two) and trades mole claws and skins for bird nests, with nest boxes when they do not fit.",
  register(api) {
    api.onNpcDialogueVariant(selectVariant.bind(null, api.core));
    api.onNpcDialogueCondition(dialogueCondition.bind(null, api.core));
    api.onCustomEvent("npc-dialogue:action", sellWoad.bind(null, api.core));
    api.onCustomEvent("npc-dialogue:action", tradeMoleParts.bind(null, api));
    for (const name of ["Nest box (seeds)", "Nest box (ring)", "Nest box (empty)"]) {
      api.onItemAction(name, { Check: checkBox, Extract: (event) => extractBox(api, event) });
    }
    // The bank side panel's Extract is op 9 (param 595). Those clicks are not item actions.
    api.onCustomEvent(api.core.Bank.INVENTORY_OP_EVENT, (event) => {
      if (event.op !== 9 || event.handled) return;
      const itemId = event.item?.getId?.();
      if (nestIdForBox(api.core, itemId) == null) return;
      extractBox(api, { player: event.player, item: event.item, itemId, slot: event.slot });
      event.handled = true;
    });
    // The Grand Exchange side panel uses the same op on interface 467.
    api.onInterfaceActionButton(467 << 16, (event) => {
      if (event.action !== 9) return false;
      const item = event.player.getInventory().getItems()[event.slot];
      const itemId = item?.getId?.();
      if (nestIdForBox(api.core, itemId) == null) return false;
      extractBox(api, { player: event.player, item, itemId, slot: event.slot });
      return true;
    });
  },
};
