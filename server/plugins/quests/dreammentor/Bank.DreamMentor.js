/**
 * Cyrisus's bank and the chest that takes his armour to him (Dream Mentor).
 *
 * Interface 260 "dream_armour" (cache 243): on each send of its inventory, client script 60 draws the bank's 36 slots
 * (6 a row, op1 "Withdraw") and script 61 the chest's five (op1 "Deposit"), so the server only sends the two.
 *
 * The bank is the OSRS Wiki's: the priced list on Dream Mentor's page gives the order and amounts, and its screenshot
 * (File:Dream mentor bank.png) the places. Varbits 3627-3631 hold the bank slot of each piece in the chest: Quest
 * Helper compares them with its CyrisusBankItem numbers, which are those same slots, and recordings of accounts past
 * the quest still carry 15, 2, 27, 30 and 19, the melee set (rsprox 235/00997).
 *
 * Ours: slot 11 is empty (the screenshot shows a brown book that no source names); a piece in the chest leaves its
 * bank slot empty, and a second one for the same place sends the first back.
 */
const INTERFACE = 260; // dream_armour
const uid = (child) => (INTERFACE << 16) | child;
const BANK_LAYER = uid(42);
const CHEST_LAYER = uid(45);
const CLOSE_BUTTON = uid(46);
const BANK_INVENTORY = 514; // dream_bank_inventory
const CHEST_INVENTORY = 515; // dream_crate_inventory
const OP1 = 1 << 1;
const UNWEARABLE = "Cyrisus isn't going to want to wear that!";

/** The chest's places as client script 61 lays them out. */
const CHEST_SLOTS = ["weapon", "head", "body", "legs", "feet"];
const SLOT_VARBITS = {
  head: 3627, // dream_arma_item1
  body: 3628,
  legs: 3629,
  feet: 3630,
  weapon: 3631, // dream_arma_item5
};

/** `slotByItem`: the place of each piece he might wear. `mayOpen`, `picks` and `setPicks` are the quest's. */
module.exports = function createCyrisusBank(api, { slotByItem, mayOpen, picks, setPicks }) {
  const { ItemIdentifiers: Id } = api.core;
  const BANK = [
    [Id.LOGS, 1], [Id.DRAGON_CHAINBODY_2, 1], [Id.AHRIMS_ROBETOP, 1], [Id.KARILS_LEATHERTOP, 1], [Id.VIAL_OF_WATER, 1], [Id.CHISEL, 1],
    [Id.ANTIPOISON_1_, 1], [Id.LOBSTER, 1], [Id.HAMMER, 1], [Id.KNIFE, 1], [Id.MAGIC_LOGS, 1464], null,
    [Id.A_SMALL_KEY, 1], [Id.EMPTY_PLANT_POT, 1], [Id.STRENGTH_POTION_2_, 1], [Id.DRAGON_MED_HELM, 1], [Id.SPLITBARK_HELM, 1], [Id.ROBIN_HOOD_HAT, 1],
    [Id.COINS, 230000], [Id.ABYSSAL_WHIP, 1], [Id.ANCIENT_STAFF, 1], [Id.MAGIC_SHORTBOW, 1], [Id.RANARR_WEED, 594], [Id.SHARK, 1],
    [Id.BUCKET, 1], [Id.ROPE, 1], [Id.TORAGS_PLATELEGS_100, 1], [Id.AHRIMS_ROBESKIRT, 1], [Id.BLACK_DHIDE_CHAPS, 1], [Id.INFINITY_BOOTS, 1],
    [Id.RANGER_BOOTS, 1], [Id.ADAMANT_BOOTS, 1], [Id.BIRD_NEST_4, 1], [Id.AIR_RUNE, 52584], [Id.BLOOD_RUNE, 3524], [Id.COSMIC_RUNE, 9864],
  ].map((entry) => entry && { id: entry[0], amount: entry[1] });

  /** The varbits of the pieces in `items` ({ slot: itemId }), 0 for a place without one. */
  function sendVarbits(player, items) {
    for (const [slot, varbit] of Object.entries(SLOT_VARBITS)) {
      const bankSlot = BANK.findIndex((entry) => entry && entry.id === items[slot]);
      player.getPacketSender().sendVarbit(varbit, Math.max(0, bankSlot));
    }
  }

  function render(player) {
    const chosen = picks(player);
    const taken = new Set(Object.values(chosen));
    player.getPacketSender()
      .sendInventory(BANK_INVENTORY, BANK.length, BANK.map((entry) => (entry && !taken.has(entry.id) ? entry : null)), INTERFACE)
      .sendInventory(CHEST_INVENTORY, CHEST_SLOTS.length, CHEST_SLOTS.map((slot) => (chosen[slot] ? { id: chosen[slot], amount: 1 } : null)), INTERFACE);
  }

  function open(player) {
    if (!mayOpen(player)) return;
    // The talk it opens from ends here: its own ending would close the bank again.
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval().sendInterface(INTERFACE);
    render(player);
    player.getPacketSender()
      .sendInterfaceFlagsRange(BANK_LAYER, 0, BANK.length - 1, OP1)
      .sendInterfaceFlagsRange(CHEST_LAYER, 0, CHEST_SLOTS.length - 1, OP1);
  }

  function withdraw(player, bankSlot) {
    const item = BANK[bankSlot];
    const chosen = picks(player);
    if (!item || Object.values(chosen).includes(item.id)) return;
    const slot = slotByItem.get(item.id);
    if (!slot) {
      player.sendMessage(UNWEARABLE);
      return;
    }
    setPicks(player, { ...chosen, [slot]: item.id });
    render(player);
  }

  function deposit(player, chestSlot) {
    const { [CHEST_SLOTS[chestSlot]]: returned, ...kept } = picks(player);
    if (!returned) return;
    setPicks(player, kept);
    render(player);
  }

  function handleButton(event) {
    const { player, buttonId, slot } = event;
    if (player.getInterfaceId() !== INTERFACE || event.action !== 1) return;
    event.handled = true;
    if (buttonId === CLOSE_BUTTON || !mayOpen(player)) {
      player.getPacketSender().sendInterfaceRemoval();
      return;
    }
    if (buttonId === BANK_LAYER) withdraw(player, slot);
    else deposit(player, slot);
  }

  function register() {
    api.onInterfaceActionButton([BANK_LAYER, CHEST_LAYER, CLOSE_BUTTON], handleButton);
  }

  return { register, open, sendVarbits };
};
