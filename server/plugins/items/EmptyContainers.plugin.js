// "Empty" on a filled bucket, pot, jug, bowl or plant cure vial: the container comes back empty in its slot, as
// rsprox captures show (op6 on inventory:items, spam line, tick 0):
// - "You empty the contents of the bucket on the floor.": bucket_water (recordings 268, 2765) and bucket_sand (268,
//   375, 1693, 3196) with their own sounds; bucket_milk (3179, 1098) and bucket_ectoplasm, the Bucket of slime (377),
//   with sound 2401.
// - "You empty the contents of the pot/jug/bowl/vial on the floor.": pot_flour (3181) with sound 2584; jug_water,
//   bowl_water and plant_cure (20261111T230428, ticks 12, 168, 17) with sound 2401.
// - "You empty the bucket of compost/supercompost/ultracompost.", no sound: bucket_compost (3030), bucket_supercompost
//   and bucket_ultracompost (20261111T230428, ticks 172, 175).
// - "You remove the burnt pie from the pie dish.", no sound, on "Empty Dish" (op2): burnt_pie
//   (rsprox.com 59b9a591b952437e98783e98c154aecb, tick 432).
// - Burnt stew, curry, egg, onion, mushroom and gnomebowl: the Wiki's page of each says it is emptied to get the bowl or
//   the mould back. No recording found shows one, so the line and the silence are ours, as the burnt pie's.
// - Pot of cornflour (chickenquest_pot_cornflour) asks first: chatmenu "Are you sure you want to empty that pot?"
//   Yes|No. No closes it; Yes closes it, sends "You empty the contents of the pot on the floor." as a game message
//   with no sound, and the empty pot goes to the first free slot (20261111T230428, ticks 156-164).
// - Dynamite pot, dynamite and dynamite(p): ours, as a pot of flour. The cache and the Wiki give each an Empty and no
//   recording found shows it.
// - Cup of water: "You empty the contents of the cup on the floor." with sound 2401 (rsprox 241/911483, tick 558).
// - Jug of vinegar and pot of vinegar: ours, as a jug of water with the pot's line. No recording found shows them.
// - Bucket of bloodwood sap: ours, as a bucket of milk. I found no recording of it on rsprox.net or rsprox.com.
// - Apple mush, ugthanki dung, goat dung, sandworms, magic glue, weird gloop and milky mixture (buckets), hot water and herb
//   teas (cups) and a spadeful of coke: ours, as the bucket's and cup's other lines, and our own for the spade. The Wiki gives
//   each an Empty and no recording found shows it.
// Pots of tea empty in construction/Tea.Construction.js. Potions and other vials empty in Potions.plugin.js; sacks and baskets in farming/Services.Farming.js.

const BUCKET_FLOOR_MESSAGE = "You empty the contents of the bucket on the floor.";
const POT_FLOOR_MESSAGE = "You empty the contents of the pot on the floor.";
const BUCKET_WATER_EMPTY_SOUND = 4951;
const BUCKET_SAND_EMPTY_SOUND = 2584;
const LIQUID_EMPTY_SOUND = 2401; // synth "liquid": milk, slime, jug, bowl and vial
const POT_FLOUR_EMPTY_SOUND = 2584;
const CORNFLOUR_CONFIRM_TITLE = "Are you sure you want to empty that pot?";

/** Item name -> what Empty (or the item's own `option`) leaves and says. */
const EMPTYABLE_CONTAINERS = [
  { name: "Bucket of water", empty: "bucket_empty", message: BUCKET_FLOOR_MESSAGE, sound: BUCKET_WATER_EMPTY_SOUND },
  { name: "Bucket of sand", empty: "bucket_empty", message: BUCKET_FLOOR_MESSAGE, sound: BUCKET_SAND_EMPTY_SOUND },
  { name: "Bucket of milk", empty: "bucket_empty", message: BUCKET_FLOOR_MESSAGE, sound: LIQUID_EMPTY_SOUND },
  { name: "Bucket of slime", empty: "bucket_empty", message: BUCKET_FLOOR_MESSAGE, sound: LIQUID_EMPTY_SOUND },
  { name: "Bucket of bloodwood sap", empty: "bucket_empty", message: BUCKET_FLOOR_MESSAGE, sound: LIQUID_EMPTY_SOUND },
  { name: "Apple mush", empty: "bucket_empty", message: BUCKET_FLOOR_MESSAGE, sound: LIQUID_EMPTY_SOUND },
  { name: "Ugthanki dung", empty: "bucket_empty", message: BUCKET_FLOOR_MESSAGE, sound: LIQUID_EMPTY_SOUND },
  { name: "Goat dung", empty: "bucket_empty", message: BUCKET_FLOOR_MESSAGE, sound: LIQUID_EMPTY_SOUND },
  { name: "Bucket of sandworms", empty: "bucket_empty", message: BUCKET_FLOOR_MESSAGE, sound: LIQUID_EMPTY_SOUND },
  { name: "Magic glue", empty: "bucket_empty", message: BUCKET_FLOOR_MESSAGE, sound: LIQUID_EMPTY_SOUND },
  { name: "Weird gloop", empty: "bucket_empty", message: BUCKET_FLOOR_MESSAGE, sound: LIQUID_EMPTY_SOUND },
  { name: "Milky mixture", empty: "bucket_empty", message: BUCKET_FLOOR_MESSAGE, sound: LIQUID_EMPTY_SOUND },
  { name: "Compost", empty: "bucket_empty", message: "You empty the bucket of compost." },
  { name: "Supercompost", empty: "bucket_empty", message: "You empty the bucket of supercompost." },
  { name: "Ultracompost", empty: "bucket_empty", message: "You empty the bucket of ultracompost." },
  { name: "Pot of flour", empty: "pot_empty", message: POT_FLOOR_MESSAGE, sound: POT_FLOUR_EMPTY_SOUND },
  { name: "Dynamite pot", empty: "pot_empty", message: POT_FLOOR_MESSAGE, sound: POT_FLOUR_EMPTY_SOUND },
  { name: "Dynamite", empty: "pot_empty", message: POT_FLOOR_MESSAGE, sound: POT_FLOUR_EMPTY_SOUND },
  { name: "Dynamite(p)", empty: "pot_empty", message: POT_FLOOR_MESSAGE, sound: POT_FLOUR_EMPTY_SOUND },
  { name: "Jug of water", empty: "jug_empty", message: "You empty the contents of the jug on the floor.", sound: LIQUID_EMPTY_SOUND },
  { name: "Jug of vinegar", empty: "jug_empty", message: "You empty the contents of the jug on the floor.", sound: LIQUID_EMPTY_SOUND },
  { name: "Pot of vinegar", empty: "pot_empty", message: POT_FLOOR_MESSAGE, sound: LIQUID_EMPTY_SOUND },
  { name: "Cup of water", empty: "cup_empty", message: "You empty the contents of the cup on the floor.", sound: LIQUID_EMPTY_SOUND },
  { name: "Cup of hot water", empty: "cup_empty", message: "You empty the contents of the cup on the floor.", sound: LIQUID_EMPTY_SOUND },
  { name: "Herb tea mix", empty: "cup_empty", message: "You empty the contents of the cup on the floor.", sound: LIQUID_EMPTY_SOUND },
  { name: "Ruined herb tea", empty: "cup_empty", message: "You empty the contents of the cup on the floor.", sound: LIQUID_EMPTY_SOUND },
  { name: "Bowl of water", empty: "bowl_empty", message: "You empty the contents of the bowl on the floor.", sound: LIQUID_EMPTY_SOUND },
  { name: "Bowl of hot water", empty: "bowl_empty", message: "You empty the contents of the bowl on the floor.", sound: LIQUID_EMPTY_SOUND },
  { name: "Nettle-water", empty: "bowl_empty", message: "You empty the contents of the bowl on the floor.", sound: LIQUID_EMPTY_SOUND },
  { name: "Nettle tea", empty: "bowl_empty", message: "You empty the contents of the bowl on the floor.", sound: LIQUID_EMPTY_SOUND },
  { name: "Cup of tea", emptyByItem: {
    cup_of_nettletea: "cup_empty",
    cup_of_nettletea_milky: "cup_empty",
    cup_damiana_tea: "cup_empty",
    cup_damiana_tea_milky: "cup_empty",
    chinacup_of_nettletea: "chinacup_empty",
    chinacup_of_nettletea_milky: "chinacup_empty",
  }, message: "You empty the contents of the cup on the floor.", sound: LIQUID_EMPTY_SOUND },
  { name: "Damiana water", empty: "bowl_empty", message: "You empty the contents of the bowl on the floor.", sound: LIQUID_EMPTY_SOUND },
  { name: "Damiana tea", empty: "bowl_empty", message: "You empty the contents of the bowl on the floor.", sound: LIQUID_EMPTY_SOUND },
  { name: "Plant cure", empty: "vial_empty", message: "You empty the contents of the vial on the floor.", sound: LIQUID_EMPTY_SOUND },
  { name: "Spadeful of coke", empty: "spade", message: "You empty the coke on the floor." },
  { name: "Burnt pie", option: "Empty Dish", empty: "piedish", message: "You remove the burnt pie from the pie dish." },
  { name: "Burnt stew", option: "Empty Bowl", empty: "bowl_empty", message: "You remove the burnt stew from the bowl." },
  { name: "Burnt curry", option: "Empty Bowl", empty: "bowl_empty", message: "You remove the burnt curry from the bowl." },
  { name: "Burnt gnomebowl", option: "Empty Bowl", empty: "gnomebowl_mould", message: "You remove the burnt gnomebowl from the mould." },
  { name: "Burnt egg", empty: "bowl_empty", message: "You remove the burnt egg from the bowl." },
  { name: "Burnt onion", empty: "bowl_empty", message: "You remove the burnt onion from the bowl." },
  { name: "Burnt mushroom", empty: "bowl_empty", message: "You remove the burnt mushroom from the bowl." },
];
const CONTAINERS_BY_NAME = new Map(EMPTYABLE_CONTAINERS.map((container) => [container.name, container]));

let api;
let core;

function emptyContainer(event) {
  const { player, itemId, slot } = event;
  const name = core.CacheDefinitions.getItem(itemId)?.name;
  const container = CONTAINERS_BY_NAME.get(name);
  const empty = container?.emptyByItem ? container.emptyByItem[core.CacheDefinitions.getObjNames().get(itemId)] : container?.empty;
  const emptyId = empty ? core.CacheDefinitions.getObjId(empty) : -1;
  const inventory = player.getInventory();
  if (emptyId == null || emptyId < 0 || inventory.getItems()[slot]?.getId() !== itemId) return false;
  // The empty container keeps the full one's meta: a preset bucket (PvP presets) stays a preset copy.
  const meta = inventory.getItems()[slot].getMeta?.();
  inventory.setItem(slot, new core.Item(emptyId, 1, meta ? JSON.parse(JSON.stringify(meta)) : undefined)).refreshItems();
  if (container.sound) core.Sounds.sendSound(player, new core.Sound(container.sound, 1, 0, 0));
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, container.message);
  return true;
}

/** Pot of cornflour: Yes|No first; Yes takes the pot and puts an empty one in the first free slot. */
function emptyCornflour(event) {
  const { player, itemId } = event;
  api.sendMultiChatboxPrompt(player, CORNFLOUR_CONFIRM_TITLE, "Yes", () => confirmEmptyCornflour(player, itemId), "No", () => {});
  return true;
}

function confirmEmptyCornflour(player, itemId) {
  const inventory = player.getInventory();
  const potId = core.CacheDefinitions.getObjId("pot_empty");
  if (potId == null || potId < 0 || inventory.getAmount(itemId) <= 0) return;
  inventory.deleteNumber(itemId, 1);
  inventory.addItem(new core.Item(potId, 1));
  player.sendMessage(POT_FLOOR_MESSAGE);
}

module.exports = {
  name: "EmptyContainers",
  description: "Empty option on filled buckets, pots, jugs, bowls and plant cure, and on burnt food in a dish, bowl or mould: leaves the empty container and sends the captured message and sound.",
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    for (const { name, option = "Empty" } of EMPTYABLE_CONTAINERS) pluginApi.onItemAction(name, { [option]: emptyContainer });
    pluginApi.onItemAction("Pot of cornflour", { Empty: emptyCornflour });
  },
};
