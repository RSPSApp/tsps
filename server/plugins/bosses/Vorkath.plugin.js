/**
 * Vorkath, post-quest form (https://oldschool.runescape.wiki/w/Vorkath): poke her awake on
 * Ungael and fight her with melee, magic, ranged, three dragonfire tiers and the deadly
 * fireball, alternating acid/rapid-fire and freeze/zombified-spawn specials every six
 * standards, with the boss health bar. A death in the crater leaves the items with Torfinn
 * (Retrieval.Vorkath). Drops roll automatically from
 * data/definitions/npc-drops.json.
 */
const Shared = require("./vorkath/Shared.Vorkath");
const Wake = require("./vorkath/Wake.Vorkath");
const Combat = require("./vorkath/Combat.Vorkath");
const Specials = require("./vorkath/Specials.Vorkath");
const Area = require("./vorkath/Area.Vorkath");
const Hud = require("./vorkath/Hud.Vorkath");
const CombatAchievements = require("./vorkath/CombatAchievements.Vorkath");
const Retrieval = require("./vorkath/Retrieval.Vorkath");
const { initDragonfireProtectionCoreAccess } = require("../combat/DragonfireProtection");

function describeEncounters({ npcIds }) {
  npcIds.add(Shared.AWAKE_ID);
  npcIds.add(Shared.QUEST_AWAKE_ID);
}

module.exports = {
  name: "Vorkath",
  description: "Vorkath after Dragon Slayer II: wake her on Ungael, fight her fireballs and acid, rapid-fire and freeze specials, with Torfinn returning items on death.",
  members: true,
  register(api) {
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    initDragonfireProtectionCoreAccess(api);
    Wake.attach(api);
    Combat.attach(api);
    Specials.attach(api);
    Area.attach(api);
    api.onCustomEvent("league:can-summon-guardian", Area.refuseGuardian);
    Hud.attach(api);
    CombatAchievements.attach(api);
    Retrieval.attach(api);
  },
};
