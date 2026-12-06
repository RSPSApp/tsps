/**
 * Crystal of memories (https://oldschool.runescape.wiki/w/Crystal_of_Echoes, "Past appearances"; Trailblazer
 * Reloaded League/Relics, tier 3's passive): handed out with the tier 3 relic, whichever is chosen (the
 * relics' `grants`; the Sage gives it back), it teleports its owner back to where they last teleported
 * from. Not from an instance, nor from the places the same item refuses in Shattered Relics (Entrana, the rune essence
 * mine, Pyramid Plunder, underwater on Fossil Island...: `noRecall`, inferred for Trailblazer Reloaded). The cooldown is 6 minutes less one for every 300 total levels, none from
 * 1,800. Custom item 50006 over the Crystal of Echoes; Teleport-back is its one option and the lines are ours.
 *
 * It hears the core's `teleport:landed` ({ from, fromInstance }), so every teleport counts: spells,
 * jewellery and the crystal's own (which swaps the place back and forth).
 */
const Common = require("./Common.LeagueRelics");
const Teleports = require("./Teleports.LeagueRelics");
const { recallAllowed } = require("../league/FragmentSage.LeagueMode");

const MEMORY_ATTRIBUTE = "league:memories";
const READY_ATTRIBUTE = "league:memories-ready";
const KEY = "crystal-of-memories";

let core;
let effect;

function ours(player) {
  return player?.isPlayer?.() === true && Common.leagueOf(player) === 4;
}

/** The cooldown in milliseconds for a total level (Wiki table: 6 minutes at 32, none at 1,800). */
function cooldownMs(totalLevel) {
  return Math.max(0, effect.cooldownMinutes - Math.floor(totalLevel / effect.levelsPerMinute)) * 60000;
}

function landed({ player, from, fromInstance }) {
  if (!ours(player) || fromInstance || !from || !recallAllowed(from)) return;
  player.setAttribute(MEMORY_ATTRIBUTE, { x: from.getX(), y: from.getY(), z: from.getZ() });
}

function teleportBack(event) {
  const { player } = event;
  if (!ours(player)) return;
  event.handled = true;
  const saved = player.getAttribute(MEMORY_ATTRIBUTE);
  if (!saved || !Number.isInteger(saved.x)) {
    player.sendMessage(Common.message("memoriesNothing"));
    return;
  }
  const wait = (player.getAttribute(READY_ATTRIBUTE) ?? 0) - Date.now();
  if (wait > 0) {
    const minutes = Math.ceil(wait / 60000);
    player.sendMessage(Common.message("memoriesCooling", { minutes, unit: minutes === 1 ? "minute" : "minutes" }));
    return;
  }
  const location = new core.Location(saved.x, saved.y, saved.z);
  Teleports.go(player, KEY, { label: "Memory", location, remember: false }, {
    wildernessLevel: 20,
    onArrival: () => {
      player.setAttribute(READY_ATTRIBUTE, Date.now() + cooldownMs(player.getSkillManager().getTotalLevel()));
      player.sendMessage(Common.message("memoriesRub"));
    },
  });
}

module.exports = function attach(api) {
  core = api.core;
  effect = Common.data.effects.crystalOfMemories;
  api.persistAttribute(MEMORY_ATTRIBUTE, null);
  api.persistAttribute(READY_ATTRIBUTE, 0);
  api.onItemAction(effect.toolName, { "Teleport-back": teleportBack });
  api.onCustomEvent("teleport:landed", landed);
};

module.exports.cooldownMs = cooldownMs;
