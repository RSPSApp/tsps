/**
 * Mistag buys iron and silver ore (Wiki: Mistag, "He buys iron ore for 13.6 coins and silver ore for 60 coins, which
 * are equivalent to 80% of their value. He does not buy noted ore. The coins will drop the ground if you do not have
 * room in your inventory to hold them.").
 *
 * His "Can I sell you some ore?" (Transcript:Mistag, and the same option on Death to the Dorgeshuun's tour) has two
 * conditions: no unnoted iron or silver ore carried (recorded: rsprox_transcripts/232/03182.txt and
 * 243/930057.txt, "Certainly. I will buy any iron or silver ore you mine. Speak to me again when you have some.") or
 * some, where he offers "[X] gold pieces for the ore you are carrying." with Okay / No. Okay sells every unnoted iron
 * and silver ore carried.
 *
 * Recorded (rsprox_transcripts/232/03182.txt t5937-5941): one iron ore gets "I will give you 13 gold pieces for the
 * ore you are carrying.", and Okay takes the ore and adds 13 coins, so the Wiki's 13.6 is cut down. No recording
 * offers more than one ore, so a mixed or larger load keeps the shops' rule for a share of an item's value, each
 * item's price rounded down (ShopManager's sell prices, Math.floor(value * rate / 1000)): iron ore (value 17) 13
 * coins each, silver ore (value 75) 60. Ore is taken and paid for when Okay is picked, counted again then, so ore
 * dropped meanwhile is not paid for.
 */
const MISTAG_IDS = new Set([5324, 5328, 7297, 7298, 7299]);
const NO_ORE = "qr1vGu";
const HAS_ORE = "0kMp3y";
const OFFER = "I will give you [X] gold pieces for the ore you are carrying.";
const SHARE = 0.8;

let core;
/** Players who have just heard the offer: their next Okay / No answers it. */
const offered = new WeakSet();

const isMistag = (event) => MISTAG_IDS.has(event?.npcId) || event?.definition?.getName?.() === "Mistag";

/** Unnoted iron and silver ore in the inventory (a noted id is another item), with each one's price. */
function ores(player) {
  const inventory = player.getInventory();
  return [core.ItemIdentifiers.IRON_ORE, core.ItemIdentifiers.SILVER_ORE].map((id) => ({
    id,
    count: inventory.getAmount(id),
    price: Math.floor((core.ItemDefinition.forId(id)?.getValue?.() ?? 0) * SHARE),
  }));
}

const total = (player) => ores(player).reduce((sum, ore) => sum + ore.count * ore.price, 0);
const carries = (player) => ores(player).some((ore) => ore.count > 0);

function answerCondition(event) {
  if (!isMistag(event)) return null;
  if (event.stepId === NO_ORE) return !carries(event.player);
  if (event.stepId === HAS_ORE) return carries(event.player);
  return null;
}

function fillOffer(event) {
  if (!isMistag(event) || event.text !== OFFER) return;
  event.text = OFFER.replace("[X]", String(total(event.player)));
  offered.add(event.player);
}

function sell(event) {
  if (!isMistag(event) || !offered.has(event.player)) return;
  const { player } = event;
  offered.delete(player);
  if (event.option !== "Okay") return;
  const held = ores(player).filter((ore) => ore.count > 0);
  const coins = held.reduce((sum, ore) => sum + ore.count * ore.price, 0);
  if (!coins) return;
  const inventory = player.getInventory();
  for (const ore of held) inventory.delete(ore.id, ore.count);
  // Wiki: without room the coins go to the ground.
  inventory.forceAdd(player, new core.Item(core.ItemIdentifiers.COINS, coins));
}

module.exports = {
  name: "MistagOre",
  description: "Mistag buys unnoted iron and silver ore at 80% of their value.",
  members: true,
  register(api) {
    core = api.core;
    api.onNpcDialogueCondition(answerCondition);
    api.onCustomEvent("npc-dialogue:line", fillOffer);
    api.onCustomEvent("npc-dialogue:choice", sell);
  },
  _test: { ores, total, answerCondition },
};
