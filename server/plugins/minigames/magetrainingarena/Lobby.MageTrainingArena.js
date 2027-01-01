/**
 * The entrance hall (Wiki: Mage_Training_Arena, Enchanters_Teleport, Exit_Teleport):
 * - the hall shows the four Pizazz Point totals while the player is in it;
 * - the Enchanters Teleport takes a player with Magic 7 to the Enchanting Chamber (the
 *   Alchemists, Graveyard and Telekinetic Teleports are their rooms' units);
 * - every room's Exit Teleport brings the player back to the hall, before that room's portal.
 */
const Entering = require("../../combat/EnteringInCombat");
const Common = require("./Common.MageTrainingArena");
const Rewards = require("./Rewards.MageTrainingArena");

/** Main hall doorway: loc animation3024 and the two tiles either side (rsprox1757). */
function enterArena({ player, object, objectId }) {
  if (objectId !== Common.ids.locs.entranceDoor) return false;
  const at = object.getLocation();
  player.getPacketSender().sendObjectAnimation(object, new Common.core.Animation(
    Common.core.CacheDefinitions.getSeqId("magictraining_light_door_open")));
  player.moveTo(new Common.core.Location(at.getX(), at.getY() + (player.getLocation().getY() < at.getY() ? 1 : -1), at.getZ()));
  return true;
}

function sendLobbyOverlay(player) {
  Common.sendOverlay(player, Common.ids.interfaces.lobby);
  sendTotals(player);
}

function sendTotals(player) {
  const { components } = Common.ids;
  const sender = player.getPacketSender();
  const keys = { telekinetic: "lobbyTelekinetic", alchemist: "lobbyAlchemist", enchantment: "lobbyEnchantment", graveyard: "lobbyGraveyard" };
  for (const type of Common.POINT_TYPES) sender.sendString(Common.points(player, type).toLocaleString("en-GB"), components[keys[type]]);
}

function magicLevel(player) {
  return player.getSkillManager().getCurrentLevel(Common.core.Skill.MAGIC);
}

/** The Enchanters Teleport: Magic 7 (boostable, Wiki), and no clue scrolls or caskets. */
function enterEnchanting({ player, objectId }) {
  if (objectId !== Common.ids.locs.enchantPortal) return false;
  if (Entering.refused(player)) return true;
  const { level, arrive } = Common.data.enchanting;
  if (magicLevel(player) < level) {
    player.sendMessage(Common.message("level", { level, room: "Enchanting Chamber" }));
    return true;
  }
  if (Common.refuseClues(player)) return true;
  Common.warnIfCapped(player, "enchantment");
  player.moveTo(Common.toLocation(arrive));
  Common.spam(player, Common.message("enchantingEntered"));
  return true;
}

function exit({ player, objectId }) {
  if (objectId !== Common.ids.locs.exit) return false;
  const { exits, arrive } = Common.data.lobby;
  const room = Object.keys(exits).find((name) => Common.inBox(player.getLocation(), Common.data[name].bounds, Common.data[name].levels ?? null));
  player.moveTo(Common.toLocation(exits[room] ?? arrive));
  return true;
}

function defineArea() {
  const { Area, Boundary } = Common.core;
  const { levels, interior } = Common.data.lobby;
  return class MageTrainingArenaHall extends Area {
    constructor() {
      super(levels.flatMap((z) => interior.map((box) => new Boundary(...box, z))));
    }

    getName() {
      return "Mage Training Arena";
    }

    postEnter(mobile) {
      if (mobile?.isPlayer?.()) sendLobbyOverlay(mobile.getAsPlayer());
    }

    /** Live sends the totals again every 5 ticks, but not under a window: a purchase shows as the shop closes (rsprox 1757 t18275-18276). */
    process(mobile) {
      if (mobile?.isPlayer?.() && !Rewards.shopOpen(mobile.getAsPlayer())) sendTotals(mobile.getAsPlayer());
    }

    postLeave(mobile) {
      if (mobile?.isPlayer?.()) Common.closeOverlay(mobile.getAsPlayer());
    }
  };
}

function attach(api) {
  api.registerArea(new (defineArea())());
  api.onObjectInteraction("Doorway", { Enter: enterArena });
  api.onObjectInteraction("Enchanters Teleport", { Enter: enterEnchanting });
  api.onObjectInteraction("Exit Teleport", { Enter: exit });
}

module.exports = { attach, sendLobbyOverlay, enterEnchanting, exit };
