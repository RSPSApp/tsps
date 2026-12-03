/**
 * The Forthos Dungeon's Sacred Bone Burner (https://oldschool.runescape.wiki/w/Sacred_Bone_Burner,
 * "Faith level"): draconic bones used on it raise the player's faith (baby and dragon 1, lava 2,
 * superior 3), from 100 they pay 300% Prayer experience, and reaching 200 gives the temple key.
 * Check-Faith reads the Wiki's five lines.
 * ponytail: the temple coin, Olbertus, ordinary bones and ashes, and the gates the key opens are
 * not here. "sacred-bone-burner:temple-key" { player }.
 */
const BURNER = 34855;
const TEMPLE_KEY = 23502;
/** Bone id -> faith points and the bone's own Prayer experience. */
const BONES = { 534: [1, 30], 536: [1, 72], 11943: [2, 85], 22124: [3, 150] };
const FAITH_ATTRIBUTE = "sacred-bone-burner:faith";
const KEY_FAITH = 200;
const XP_FAITH = 100;
const LINES = [
  "The shrine is icy to the touch, you do not sense any divine presence.",
  "The shrine is cold to the touch, you do not sense any divine presence.",
  "The shrine is smooth to the touch. You faintly sense Ralos' power.",
  "The shrine is warm to the touch, Ralos' power is growing.",
  "The shrine is hot to the touch as it swells with Ralos' power.",
];

let api;
let core;

const faithOf = (player) => Number(player.getAttribute(FAITH_ATTRIBUTE)) || 0;
const lineFor = (faith) => LINES[Math.min(LINES.length - 1, Math.floor(faith / 50))];

function offer(event) {
  const { player, itemId, object } = event;
  const bone = BONES[itemId];
  if (event.handled || !bone || object?.getId?.() !== BURNER) return;
  event.handled = true;
  const [points, xp] = bone;
  const before = faithOf(player);
  const keyDue = before < KEY_FAITH && before + points >= KEY_FAITH;
  if (keyDue && player.getInventory().getFreeSlots() < 1) {
    player.sendMessage("You need a free inventory space first.");
    return;
  }
  player.getInventory().deleteNumber(itemId, 1);
  player.setAttribute(FAITH_ATTRIBUTE, before + points);
  if (before >= XP_FAITH) player.getSkillManager().addExperiences(core.Skill.PRAYER, xp * 3);
  player.sendMessage(lineFor(before + points));
  if (!keyDue) return;
  player.getInventory().adds(TEMPLE_KEY, 1);
  api.emitCustomEvent("sacred-bone-burner:temple-key", { player });
}

function checkFaith(event) {
  if (event.objectId !== BURNER || String(event.option ?? "").toLowerCase() !== "check-faith") return;
  event.handled = true;
  event.player.sendMessage(lineFor(faithOf(event.player)));
}

module.exports = {
  name: "SacredBoneBurner",
  description: "Offers draconic bones on the Forthos Dungeon's burner for faith and the temple key.",
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(FAITH_ATTRIBUTE, 0);
    api.onItemOnObject(offer);
    api.onObjectInteraction(checkFaith);
  },
};
