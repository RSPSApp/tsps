/**
 * Developer commands for testing Echo Cerberus: ::echocerberus puts a League character beside the
 * north arena's Iron Winch with an Asgarnia echo orb and at least 91 Slayer (Turn the winch and
 * answer Yes), and ::echocerberushp <hitpoints> sets the player's Echo Cerberus' hitpoints (1,620 at
 * most) to reach her half-health summon or the kill.
 */
const Common = require("./Common.Cerberus");
const Echo = require("./Echo.Cerberus");

const ORB = "ASGARNIA_ECHO_ORB";
/** Beside the north arena's winch, in the Key Master's hall. */
const WINCH_SIDE = [1309, 1269, 0];

function toWinch({ player }) {
  const { Item, ItemIdentifiers, Skill, SkillManager } = Common.core;
  const orb = ItemIdentifiers[ORB];
  if (!player.getInventory().contains(orb)) {
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("Make room for the Asgarnia echo orb first.");
      return true;
    }
    player.getInventory().add(new Item(orb, 1));
  }
  const skills = player.getSkillManager();
  const level = Common.data.echo.slayerLevel;
  if (skills.getMaxLevel(Skill.SLAYER) < level) {
    skills.setCurrentLevels(Skill.SLAYER, level).setMaxLevel(Skill.SLAYER, level)
      .setExperience(Skill.SLAYER, SkillManager.getExperienceForLevel(level));
  }
  player.moveTo(Common.toLocation(WINCH_SIDE));
  player.sendMessage("Turn the Iron Winch and answer Yes: it needs a Leagues VI character.");
  return true;
}

function setHitpoints({ player, parts }) {
  const npc = Echo.cerberusOf(player);
  const hitpoints = Number(parts?.[1]);
  if (!npc || npc.getHitpoints() <= 0) {
    player.sendMessage("You are not fighting the Echo of Cerberus.");
    return true;
  }
  if (!Number.isInteger(hitpoints) || hitpoints < 1) {
    player.sendMessage("Use ::echocerberushp <hitpoints>.");
    return true;
  }
  npc.setHitpoints(Math.min(hitpoints, npc.getMaxHitpoints()));
  player.sendMessage(`Cerberus (Echo) now has ${npc.getHitpoints()} hitpoints.`);
  return true;
}

module.exports = function attachCommands(api) {
  const { DEVELOPER } = api.core.PlayerRights;
  api.registerCommand("echocerberus", toWinch, DEVELOPER, "Go beside Cerberus' north winch with an Asgarnia echo orb and 91 Slayer");
  api.registerCommand("echocerberushp", setHitpoints, DEVELOPER, "Set your Echo Cerberus' hitpoints: ::echocerberushp <hitpoints>");
};
