/**
 * Experience lamps, books and the like that the bank refuses: each one's own Wiki page says "Bankable: No" (or, for the King's
 * Ransom, Path of Glouphrie and champion's lamps and A Taste of Hope's tome, "cannot be banked"). Lamps the Wiki says can be banked (A Tail of Two
 * Cats, Recipe for Disaster, blessed, combat, dreamy) are left out, as are the ones their own quest already refuses
 * (QuestRewardLamps, Desert Treasure II, His Faithful Servants, Darkness of Hallowvale, The Blood Moon Rises).
 *
 * Every bank and deposit box path asks onCanBankItem; one banked before can still be taken out. The looting bag and
 * group storage take tradeable items only, so they refuse these already.
 */
const UNBANKABLE = Object.freeze({
  2528: "Lamp (random events)",
  4447: "One Small Favour",
  11137: "Karamja Diary", 11139: "Karamja Diary", 11141: "Karamja Diary",
  11185: "Varrock Museum", 11186: "Varrock Museum", 11187: "Varrock Museum", 11188: "Varrock Museum",
  11189: "Varrock Museum", 28820: "Varrock Museum",
  11640: "Book of Knowledge",
  11679: "King's Ransom",
  13145: "Achievement Diary (easy)", 13146: "Achievement Diary (medium)", 13147: "Achievement Diary (hard)",
  13148: "Achievement Diary (elite)",
  13396: "Training manual",
  13513: "Book of Arcane Knowledge",
  21262: "Client of Kourend",
  21640: "Fossil display", 21641: "Fossil display", 21642: "Fossil display",
  21027: "Dark relic (Chambers of Xeric)",
  22320: "Champion's lamp",
  22415: "Tome of Experience (A Taste of Hope)",
  23072: "X Marks the Spot",
  23082: "A Kingdom Divided", 25820: "A Kingdom Divided",
  23516: "Lamp of knowledge",
  24528: "Lamp of the Gatherer",
  24690: "Tome of Experience (Sins of the Father)",
  25753: "A Night at the Theatre",
  25920: "Combat Achievements (easy)", 25921: "Combat Achievements (medium)", 25922: "Combat Achievements (hard)",
  25923: "Combat Achievements (elite)", 25924: "Combat Achievements (master)", 25925: "Combat Achievements (grandmaster)",
  27299: "Into the Tombs",
  27543: "Legends' Quest",
  28551: "Fremennik quest lamp", 28552: "Elf quest lamp", 28553: "Gnome quest lamp", 28554: "Mahjarrat 1 quest lamp",
  28587: "The Path of Glouphrie", 28588: "The Path of Glouphrie", 28589: "The Path of Glouphrie", 28590: "The Path of Glouphrie",
  28800: "Historian Aldo",
  30960: "The Final Dawn",
  31211: "Event lamp",
  32871: "Salvaging", 32872: "Salvaging", 32873: "Salvaging",
  33004: "Kharidian quest lamp", 33005: "Myreque quest lamp", 33006: "Dragonkin quest lamp",
  33007: "Mahjarrat 2 quest lamp", 33008: "Camelot quest lamp", 33009: "Recipe for disaster quest lamp",
  34059: "Fairy tale quest lamp",
  34751: "Mudfoot's Big Adventure",
  34812: "A New Leaf",
  34837: "Rag and Bone Man III", 34838: "Rag and Bone Man III",
  35071: "Salt-crusted lamp",
});
/** One item: rsprox 227/910249 ticks 5155-5156 (Varrock Museum lamps), 234/03275 tick 22383 (event lamp); Wiki, Lamp. */
const REFUSED = "A magical force prevents you from banking this item!";
/**
 * Deposit inventory, said once: rsprox 242/900174 tick 5653 (the random events' lamp, behind 22 slots that are banked) and
 * 243/976507 tick 139, and with nothing it can take, 243/920585 tick 12172.
 */
const SOME_REFUSED = "Some of your items cannot be stored in the bank.";
const ALL_REFUSED = "Your items cannot be stored in the bank.";

/** The Deposit inventories that have had their line. */
const told = new WeakSet();

const refused = (item) => Object.hasOwn(UNBANKABLE, item?.getId?.());

function refuseBanking(event) {
  if (!refused(event.item)) return;
  event.allow = false;
  if (event.quiet) return;
  if (!event.deposit) {
    event.player.sendMessage(REFUSED);
    return;
  }
  // Said for the first one asked about: an item in a locked slot isn't, the lock keeps it.
  if (told.has(event.deposit)) return;
  told.add(event.deposit);
  // What is banked already counts too.
  event.player.sendMessage(event.deposit.items.every(refused) ? ALL_REFUSED : SOME_REFUSED);
}

module.exports = {
  name: "UnbankableRewards",
  description: "Experience lamps and books that can't be banked, the random events' lamp and Book of Knowledge among them.",
  UNBANKABLE,
  register(api) {
    api.onCanBankItem(refuseBanking);
  },
};
