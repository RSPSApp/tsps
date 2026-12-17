/**
 * The nice nest on top of the Aldarin windmill (#7791): one item can be left in it, and ten items
 * are swapped for another if the player logs out (or hops) while it is there.
 * Behaviour and lines: OSRS Wiki "Nest (nice)" and "Transcript:Nest (nice)".
 */
const NEST_LOC = 55400; // multiloc: varbit 11348 0 = empty (55064), 1 = holding an item (55063)
const NEST_VARBIT = 11348;
const ITEM_ATTRIBUTE = "aldarin-nest:item";
const SWAPPED_ATTRIBUTE = "aldarin-nest:swapped";
const MAX_VALUE = 99999;
const CLAWS = 13652;
const TOKEN = 30113;

/** What the nest turns an item into while the player is away. */
const SWAPS = {
  27216: TOKEN, // Fossilised dung
  2138: 2140, // Raw chicken -> Cooked chicken
  2169: 1267, // Gnome spice -> Iron pickaxe
  954: 1059, // Rope -> Leather gloves
  [CLAWS]: 1944, // Dragon claws -> Egg
  1079: 2363, // Rune platelegs -> Runite bar
  1331: 1891, // Adamant scimitar -> Cake
  9427: 9181, // Mithril limbs -> Mithril crossbow
  1207: 3331, // Steel dagger -> Ochre snelm
  105: 187, // Kwuarm potion (unf) -> Weapon poison
};

const OCCUPIED = "There's already something in the nest.";
const REFUSED = "You can't put that in there.";
const VALUABLE = "That item is quite valuable. It's probably not a good idea to put it in a random nest.";
const CONFIRM = "That item is quite valuable. Do you really want to put it in a random nest? You may not get it back!";
const PLACED = "You place your item in the nest.";
const RETRIEVED = "You retrieve your item from the nest.";
const REPLACED = "You go to retrieve your item from the nest, but find that it has been replaced with something else.";
const REPLACED_TOKEN = "You go to retrieve your item from the nest, but find that it has been replaced with a token!";
/** Ours: the Wiki has no full-pack line. */
const NO_SPACE = "You don't have enough inventory space.";

let core = null;
let api = null;

const storedItem = (player) => Number(player.getAttribute(ITEM_ATTRIBUTE)) || 0;
const definition = (itemId) => core.ItemDefinition.forId(itemId);

function sync(player) {
  player.getPacketSender().sendVarbit(NEST_VARBIT, storedItem(player) ? 1 : 0);
}

function show(player, itemId, text) {
  const { DialogueChainBuilder, ItemStatementDialogue, EndDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new ItemStatementDialogue(0, itemId, text))
    .add(new EndDialogue(1)));
}

function place(player, itemId, slot) {
  if (storedItem(player) || player.getInventory().getItems()[slot]?.getId() !== itemId) return;
  player.getInventory().deleteAtSlot(slot, 1);
  player.setAttribute(ITEM_ATTRIBUTE, itemId);
  player.setAttribute(SWAPPED_ATTRIBUTE, false);
  sync(player);
  show(player, itemId, PLACED);
}

function useOnNest(event) {
  const { player, objectId, itemId, itemSlot } = event;
  if (objectId !== NEST_LOC) return;
  event.handled = true;
  if (storedItem(player)) {
    const { DialogueChainBuilder, StatementDialogue, EndDialogue } = core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new StatementDialogue(0, OCCUPIED))
      .add(new EndDialogue(1)));
    return;
  }
  const item = definition(itemId);
  const claws = itemId === CLAWS;
  if (item.isNoted() || !item.isPlayerTradeable()) show(player, itemId, REFUSED);
  else if (!claws && Math.max(item.getValue(), item.getGuidePrice()) > MAX_VALUE) show(player, itemId, VALUABLE);
  else if (claws) confirm(player, itemId, itemSlot);
  else place(player, itemId, itemSlot);
}

function confirm(player, itemId, slot) {
  const { DialogueChainBuilder, ItemStatementDialogue, OptionDialogue } = core;
  const answer = (option) => {
    player.getPacketSender().sendInterfaceRemoval();
    // The claws may have moved while the question was open.
    const now = player.getInventory().getItems()[slot]?.getId() === itemId ? slot : player.getInventory().getSlotForItemId(itemId);
    if (option === 1 && now >= 0) place(player, itemId, now);
  };
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new ItemStatementDialogue(0, itemId, CONFIRM))
    .add(new OptionDialogue(1, { executeOption: answer }, "Yes, put it in the nest.", "No, keep it.")
      .setTitle("Dragon claws")));
}

function search({ player, objectId }) {
  if (objectId !== NEST_LOC) return false;
  const itemId = storedItem(player);
  if (!itemId) return true;
  if (player.getInventory().getFreeSlots() < 1) {
    player.sendMessage(NO_SPACE);
    return true;
  }
  const swapped = player.getAttribute(SWAPPED_ATTRIBUTE) === true;
  player.setAttribute(ITEM_ATTRIBUTE, 0);
  player.setAttribute(SWAPPED_ATTRIBUTE, false);
  player.getInventory().adds(itemId, 1);
  sync(player);
  // `aldarin-nest:retrieved` { player, itemId, swapped }: what a Search gave back (a league's "Obtain a Cake from a Nest").
  api?.emitCustomEvent?.("aldarin-nest:retrieved", { player, itemId, swapped });
  const replaced = itemId === TOKEN ? REPLACED_TOKEN : REPLACED;
  show(player, itemId, swapped ? replaced : RETRIEVED);
  return true;
}

/** The swap happens while the player is away: applied when they come back. */
function login({ player }) {
  const itemId = storedItem(player);
  if (itemId && player.getAttribute(SWAPPED_ATTRIBUTE) !== true) {
    const result = SWAPS[itemId];
    if (result) {
      player.setAttribute(ITEM_ATTRIBUTE, result);
      player.setAttribute(SWAPPED_ATTRIBUTE, true);
    }
  }
  sync(player);
}

module.exports = {
  name: "AldarinNest",
  description: "The nice nest on top of the Aldarin windmill: leave one item in it, and some are swapped on logout.",
  members: true,
  register(pluginApi) {
    core = pluginApi.core;
    api = pluginApi;
    pluginApi.persistAttribute(ITEM_ATTRIBUTE, 0);
    pluginApi.persistAttribute(SWAPPED_ATTRIBUTE, false);
    pluginApi.onItemOnObject(useOnNest);
    pluginApi.onObjectInteraction("Nest", { Search: search });
    pluginApi.onPlayerLogin(login);
  },
};
