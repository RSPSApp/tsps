/**
 * Scroll of redirection (https://oldschool.runescape.wiki/w/Scroll_of_redirection): used on a Teleport to house
 * tablet it turns one into a tablet for a house portal's town, or Trollheim; Refund gives an unused scroll's points
 * back in full. Each town needs the Construction level of its house portal (house-locations.json), and some a quest.
 * The tablets themselves (Break, Revert) are combat/SpellTeleports.plugin.js.
 *
 * No recording shows a scroll used or refunded, so these are ours: the menu and its order, every line, one scroll
 * per Refund, and that a boost does not count (as at the estate agent, for the same levels).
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
const TOWNS = HOUSES.map(({ name, level }) => ({ name, level }));
TOWNS.splice(-1, 0, { name: "Trollheim", level: 1 });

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
  Common.listMenu(player, "Redirect the tablet to:", [...TOWNS.map(({ name }) => name), "Cancel"], (index) => {
    if (TOWNS[index]) redirect(player, TOWNS[index]);
  });
}

function refund(event) {
  event.handled = true;
  const { player, itemId } = event;
  if (!player.getInventory().contains(itemId)) return;
  const price = Rewards.resourcePrice(itemId);
  if (Common.points(player) + price > Common.data.pointsCap) return player.sendMessage("You can't hold any more reward points.");
  player.getInventory().deleteNumber(itemId, 1);
  Common.addPoints(player, price);
  player.sendMessage(`You are refunded ${price} reward points.`);
}

function attachRedirection(api) {
  api.onItemOnItem("Scroll of Redirection", "Teleport to house", choose, { noted: false });
  api.onItemAction("Scroll of Redirection", { Refund: refund });
}

module.exports = { attachRedirection };
