/**
 * The Fishing Guild's door (https://oldschool.runescape.wiki/w/Fishing_Guild): coming in needs 68
 * Fishing, boosts allowed; the Master fisher turns the rest away (Transcript:Master fisher, "Without
 * 68 Fishing"). Leaving is never stopped. Doors.plugin.js opens the door itself.
 */
const DOOR = 20925;
const REQUIRED_LEVEL = 68;
const REFUSAL_VARIANT = "standard-dialogue-without-68-fishing";
/** The guild is north of the door; the door's outside tile is 2611,3393. */
const INSIDE_FROM_Y = 3394;

let api;
let core;

function guardDoor(request) {
  if (request.handled || request.objectId !== DOOR) return;
  const { player } = request;
  if (player.getLocation().getY() >= INSIDE_FROM_Y) return;
  if (player.getSkillManager().getCurrentLevel(core.Skill.FISHING) < REQUIRED_LEVEL) {
    request.handled = true;
    api.emitCustomEvent("npc-dialogue:start", { player, npcId: core.NpcIdentifiers.MASTER_FISHER, variant: REFUSAL_VARIANT, handled: false });
    return;
  }
  api.emitCustomEvent("fishing-guild:entered", { player });
}

module.exports = {
  name: "FishingGuild",
  description: "Lets players into the Fishing Guild only with 68 Fishing (boosts allowed), with the Master fisher's refusal.",
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.onCustomEvent("door:toggle", guardDoor);
  },
};
