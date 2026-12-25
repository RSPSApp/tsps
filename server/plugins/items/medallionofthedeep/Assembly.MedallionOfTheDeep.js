/**
 * One fragment used on another: the medallion, for a player who has read the journal and carries all eight.
 *
 * Wiki: Transcript:Medallion fragment (oldid=15433752) for the boxes, Medallion of the Deep (oldid=15385643) for the
 * experience. Its recipe names Sailing 63, which the page explains as the level that reaches the last island; the
 * transcript has no refusal for it, so nothing is asked here.
 * Ours: the number of missing pieces is a figure and counts those not carried; the pieces are kept while the experience
 * can't be had (::lockxp), as with other rewards that are used up; preset copies (PvP presets) are refused, as in Crafting.
 */
const { plainAmount, takePlain, PRESET_TEXT } = require("../PoweredStaff");
const State = require("./State.MedallionOfTheDeep");

const EXPERIENCE = [["SAILING", 750], ["CRAFTING", 500]];
const TEXT = {
  unread: "You aren't really sure what you're meant to do with these fragments.",
  missing: (count) => `Based on the contents of the waterlogged journal you found, you think there should be eight pieces of the medallion in total. You'll need to find the remaining ${count}.`,
  made: "Using the knowledge from the waterlogged journal you found on the Pandemonium, you assemble the Medallion of the Deep!",
};

/** Whether something keeps this experience from the player other than the skill being full. */
function isRefused(player, skill, experience) {
  const skills = player.getSkillManager();
  return !skills.canGainExperience(skill, experience) && skills.getExperience(skill) < State.core().SkillManager.MAX_EXPERIENCE;
}

function assemble({ player }) {
  if (!State.is(player, State.READ)) return void State.box(player, TEXT.unread);
  const { ItemIdentifiers, Skill } = State.core();
  const inventory = player.getInventory();
  const pieces = State.fragments();
  const missing = pieces.filter((id) => !inventory.contains(id)).length;
  if (missing > 0) return void State.box(player, TEXT.missing(missing));
  if (pieces.some((id) => plainAmount(inventory, id) < 1)) return void player.sendMessage(PRESET_TEXT);
  if (EXPERIENCE.some(([skill, amount]) => isRefused(player, Skill[skill], amount))) {
    return void player.sendMessage("You cannot gain experience in that skill right now.");
  }
  for (const id of pieces) takePlain(inventory, id, 1);
  State.give(player, ItemIdentifiers.MEDALLION_OF_THE_DEEP);
  State.set(player, State.CRAFTED);
  for (const [skill, amount] of EXPERIENCE) player.getSkillManager().addExperiences(Skill[skill], amount);
  State.box(player, TEXT.made, ItemIdentifiers.MEDALLION_OF_THE_DEEP);
}

function attach(api) {
  api.onItemOnItem("Medallion fragment", "Medallion fragment", assemble, { noted: false });
}

module.exports = { attach };
