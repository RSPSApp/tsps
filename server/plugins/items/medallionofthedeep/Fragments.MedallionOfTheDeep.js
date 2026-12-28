/**
 * Where fragments 2 to 7 come from. The first is in Dognose Island's rusty chest (PicklockChests.Thieving) and the eighth
 * at Wintumber Island's crab monument (Generic.Charting).
 *
 * Wiki: Medallion fragment (oldid=15385634) and each place's page and transcript, named at each. I found no recording of
 * one of these six being found.
 *
 * Ours:
 * - the teak's box, whose words are the start the reef's, the stall's and the cauldron's lines share;
 * - with a full pack the reef and the cauldron answer "You don't have enough inventory space", and the stall and the
 *   teaks give the fragment on a later go;
 * - a fragment left on the ground or in a grave counts as had (the Wiki names the pack and the bank);
 * - the raccoon refuses a preset copy (PvP presets) of a fruit.
 */
const { restricted, PRESET_TEXT } = require("../PoweredStaff");
const State = require("./State.MedallionOfTheDeep");

/** Investigate on two objects (Transcript:Coral Reef, oldid=15071668; Transcript:Cauldron (Isle of Bones), oldid=15071486). */
const PLACES = [
  {
    loc: "motd_coral", name: "Coral Reef", number: 2,
    found: "You find a mysterious piece of a medallion nestled within the coral.",
    nothing: "You inspect the coral, but nothing seems to be out of the ordinary.",
  },
  {
    loc: "motd_cauldron", name: "Cauldron", number: 7,
    found: "You find a mysterious piece of a medallion floating within the cauldron.",
    nothing: "You inspect the cauldron. The mixture within smells horrible, but you can't work out what it is.",
  },
];

/**
 * The pirates of The Onyx Crest alone, out of all with this drop: about 1/6 from a kill, 1/10 before the pickpocket
 * table is rolled (Pirate (Thieving), oldid=15267426).
 */
const PIRATES = [1, 2, 3, 4, 5].map((number) => `pirate_pickpocketable_${number}`);
const PIRATE_FRAGMENT = 3;
const PICKPOCKET_CHANCE = 1 / 10;
/** The map squares the two islands lie in: south-west corner, 64 tiles a side. */
const ONYX_CREST = [2944, 2240];
const SHIMMERING_ATOLL = [1536, 2752];

/** Transcript:Raccoon (Vatrachos Island) (oldid=15071730); the fruit are its page's (oldid=15291756). */
const RACCOON = {
  npc: "vatrachos_raccoon", number: 4,
  fruit: ["BANANA", "CALQUAT_FRUIT", "CHOPPED_TOMATO", "COCONUT", "DRAGONFRUIT", "HALF_COCONUT", "JANGERBERRIES", "PAPAYA_FRUIT",
    "PEACH", "ROTTEN_APPLE", "SLICED_BANANA", "SPICY_TOMATO", "STRAWBERRY", "WATERMELON", "WATERMELON_SLICE", "WHITE_TREE_FRUIT"],
  fed: "The raccoon takes your fruit and drops a mysterious piece of a medallion it was holding. You take it.",
  full: "The raccoon doesn't seem hungry right now.",
};

/** Port Roberts' silver stall: with any theft, besides its loot (oldid=15319516). */
const STALL = { loc: "port_roberts_market_stall_silver", number: 5, found: "You find a mysterious piece of a medallion tucked away between all the silver!" };
/** Shimmering Atoll's teak trees: with any successful chop (Teak tree, oldid=15427971). */
const TEAK = { number: 6, found: "You find a mysterious piece of a medallion." };

function fragment(number) {
  return State.fragments()[number - 1];
}

function inSquare(location, [x, y]) {
  return location.getX() >> 6 === x >> 6 && location.getY() >> 6 === y >> 6;
}

function investigate({ player, objectId }) {
  const place = PLACES.find(({ loc }) => State.core().CacheDefinitions.getLocId(loc) === objectId);
  if (!place) return false;
  const itemId = fragment(place.number);
  if (!State.isDue(player, itemId)) State.box(player, place.nothing);
  else if (State.give(player, itemId)) State.box(player, place.found, itemId);
  else State.noRoom(player);
  return true;
}

function isPirate(npcId) {
  return PIRATES.some((name) => State.core().CacheDefinitions.getNpcId(name) === npcId);
}

/** Whether this pirate has a fragment for this player. */
function pirateHasOne(player, npc) {
  return !!player && !!npc && inSquare(npc.getLocation(), ONYX_CREST) && State.isDue(player, fragment(PIRATE_FRAGMENT));
}

/** "npc-drops:context": the drop row stands in every pirate's table, so it is taken out for the others. */
function killDrops({ player, npc, npcId, context }) {
  if (isPirate(npcId) && !pirateHasOne(player, npc)) context.handledItemIds.add(fragment(PIRATE_FRAGMENT));
}

/** "thieving:loot": the fragment in place of what the table gave. */
function pickpocket(event) {
  if (!isPirate(event.npc?.getId()) || !pirateHasOne(event.player, event.npc) || Math.random() >= PICKPOCKET_CHANCE) return;
  event.loot = [{ id: fragment(PIRATE_FRAGMENT), amount: 1, single: true }];
}

function feedRaccoon(event) {
  const { player, npcId, itemId, slot } = event;
  const { CacheDefinitions, ItemIdentifiers } = State.core();
  if (npcId !== CacheDefinitions.getNpcId(RACCOON.npc) || !RACCOON.fruit.some((name) => ItemIdentifiers[name] === itemId)) return;
  event.handled = true;
  const given = fragment(RACCOON.number);
  if (!State.isDue(player, given)) {
    player.sendMessage(RACCOON.full);
    return;
  }
  const inventory = player.getInventory();
  const fruit = inventory.getItems()[slot];
  if (fruit?.getId() !== itemId) return;
  if (restricted(fruit)) {
    player.sendMessage(PRESET_TEXT);
    return;
  }
  inventory.deleteAtSlot(slot, 1);
  State.give(player, given);
  State.box(player, RACCOON.fed, given);
}

function stealSilver({ player, method, objectId }) {
  if (method !== "stall" || objectId !== State.core().CacheDefinitions.getLocId(STALL.loc)) return;
  const itemId = fragment(STALL.number);
  if (State.isDue(player, itemId) && State.give(player, itemId)) player.sendMessage(STALL.found);
}

function chopTeak({ player, logId, location }) {
  if (logId !== State.core().ItemIdentifiers.TEAK_LOGS || !location || !inSquare(location, SHIMMERING_ATOLL)) return;
  const itemId = fragment(TEAK.number);
  if (State.isDue(player, itemId) && State.give(player, itemId)) State.box(player, TEAK.found, itemId);
}

function attach(api) {
  for (const { name } of PLACES) api.onObjectInteraction(name, { Investigate: investigate });
  api.onItemOnNpc(feedRaccoon);
  api.onCustomEvent("npc-drops:context", killDrops);
  api.onCustomEvent("thieving:loot", pickpocket);
  api.onCustomEvent("thieving:success", stealSilver);
  api.onCustomEvent("woodcutting:success", chopTeak);
}

module.exports = { attach, RACCOON };
