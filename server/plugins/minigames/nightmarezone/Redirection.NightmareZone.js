/**
 * Scroll of redirection (https://oldschool.runescape.wiki/w/Scroll_of_redirection): used on a Teleport to house
 * tablet it turns one into a tablet for a house portal's town, or Trollheim; Refund gives an unused scroll's points
 * back in full. Each town needs the Construction level of its house portal (house-locations.json), and some a quest.
 * The tablets themselves (Break, Revert) are combat/SpellTeleports.plugin.js.
 *
 * Recorded (rsprox.net 2919, revision 230): Refund at tick 3626 asks for the whole stack, and the scroll used on a
 * tablet at tick 3647 opens the "House Tablets" menu, with these rows in this order. Neither was answered, so these are
 * ours: every line after a pick, a single scroll's question, a full points balance, and that a boost does not count (as
 * at the estate agent, for the same levels). Children of the Sun for Aldarin is the Wiki's; the row does not name it.
 */
const Common = require("./Common.NightmareZone");
const Rewards = require("./Rewards.NightmareZone");
const HOUSES = require("../../skills/construction/data/house-locations.json");

const QUESTS = {
  Aldarin: ["children_of_the_sun", "Children of the Sun"],
  Trollheim: ["eadgars_ruse", "Eadgar's Ruse"],
  Prifddinas: ["song_of_the_elves", "Song of the Elves"],
};
// The one tablet whose cache name is not its town's.
const TABLETS = { Hosidius: "kourend" };
const TOWNS = [...HOUSES.map(({ name, level }) => ({ name, level })), { name: "Trollheim", level: 1 }];

function row({ name, level }) {
  if (name === "Trollheim") return "Trollheim - Eadgar's Ruse";
  if (name === "Prifddinas") return `Prifddinas - level ${level} and Song of the Elves`;
  return `${name} - ${level > 1 ? `level ${level} Construction` : "no requirement"}`;
}

const tabletId = (town) => Common.core.CacheDefinitions.getObjId(`nzone_teletab_${TABLETS[town] ?? town.toLowerCase()}`);

function refusal(player, { name, level }) {
  const { Skill } = Common.core;
  if (player.getSkillManager().getMaxLevel(Skill.CONSTRUCTION) < level) {
    return `You need a Construction level of ${level} to redirect a tablet to ${name}.`;
  }
  const quest = QUESTS[name];
  if (quest && !Common.questComplete(player, quest[0])) {
    return `You need to have completed ${quest[1]} to redirect a tablet to ${name}.`;
  }
  return null;
}

function redirect(player, town) {
  const { Item, ItemIdentifiers: I } = Common.core;
  const inventory = player.getInventory();
  const used = [I.SCROLL_OF_REDIRECTION, I.TELEPORT_TO_HOUSE];
  if (player.isLeavingWorld?.() || !used.every((id) => inventory.contains(id))) return;
  const refused = refusal(player, town);
  if (refused) return player.sendMessage(refused);
  const made = tabletId(town.name);
  // All three stack: the new tablet needs a slot unless it has one or a used-up stack leaves its own.
  const frees = used.some((id) => inventory.getAmount(id) === 1);
  if (!frees && inventory.getAddableAmount(new Item(made, 1)) < 1) {
    return player.sendMessage("You don't have enough inventory space.");
  }
  for (const id of used) inventory.deleteNumber(id, 1);
  inventory.adds(made, 1);
}

function choose(event) {
  event.handled = true;
  const { player } = event;
  Common.listMenu(player, "House Tablets", TOWNS.map(row), (index) => redirect(player, TOWNS[index]), { numbered: true });
}

const refundOf = (player, itemId) => player.getInventory().getAmount(itemId) * Rewards.resourcePrice(itemId);

function refund(event) {
  event.handled = true;
  const { player, itemId } = event;
  const count = player.getInventory().getAmount(itemId);
  if (!count) return;
  const question = `Exchange ${count} ${count === 1 ? "scroll" : "scrolls"} for ${Common.commas(refundOf(player, itemId))} points?`;
  Common.choose(player, question, [["Yes", () => exchange(player, itemId)], ["No", () => {}]]);
}

/** The scrolls held now, which may be fewer than were asked about. */
function exchange(player, itemId) {
  const price = refundOf(player, itemId);
  if (!price || player.isLeavingWorld?.()) return;
  if (Common.points(player) + price > Common.data.pointsCap) return player.sendMessage("You can't hold that many reward points.");
  player.getInventory().deleteNumber(itemId, player.getInventory().getAmount(itemId));
  Common.addPoints(player, price);
}

function attachRedirection(api) {
  api.onItemOnItem("Scroll of Redirection", "Teleport to house", choose, { noted: false });
  api.onItemAction("Scroll of Redirection", { Refund: refund });
}

module.exports = { attachRedirection };
