/**
 * The fire between the Chasm of Fire's black demons and its infernal shale (cof_firewall_active, "Pass", 1462,10092,0).
 *
 * Wiki (Infernal shale rocks, Infernal shale deposit): the mine "can only be accessed after speaking to Yama and agreeing
 * to sign his contract".
 *
 * Recorded once each way (revision 243): one two-tile step at walking speed onto the far side, a tick after a click from
 * beside the fire or a tick after arriving there on foot, and a tick later the player faces the fire. No message, sound,
 * animation or damage.
 *
 * Ours: the refusal's line, no contract asked for on the way out, so nobody is shut in, and what a click read on the tick
 * the player faces the fire does, as none is recorded: a Pass, a walk, a spell or a click on another player is dropped;
 * food is eaten, and an attack on something in reach swings.
 */
const ObstacleRunner = require("../skills/agility/ObstacleRunner.Agility");
const { CONTRACT_SIGNED_ATTRIBUTE } = require("../bosses/yama/Common.Yama");
const { across } = require("./MythsGuildBarrier.plugin");

const FIRE_LOC = "cof_firewall_active";
const REFUSED = "You need to sign Yama's contract before you can pass through the fire.";

let core;

function pass({ player, object, objectId }) {
  if (objectId !== core.CacheDefinitions.getLocId(FIRE_LOC)) return false;
  if (ObstacleRunner.isBusy(player)) return true;
  const at = object.getLocation();
  const fire = { x: at.getX(), y: at.getY(), z: at.getZ() };
  const from = player.getLocation();
  const to = across(fire, from.getX(), from.getY(), from.getZ());
  if (!to) return true;
  const inwards = to[0] > fire.x;
  if (inwards && player.getAttribute(CONTRACT_SIGNED_ATTRIBUTE) !== true) {
    player.sendMessage(REFUSED);
    return true;
  }
  ObstacleRunner.run({ player, object }, [
    { walk: [to], tilesPerTick: 2, traversalType: 1, arrive: true },
    { wait: 1 },
    // Forced: the click already faces this tile, and live sends the facing again a tick after the step.
    { run: () => player.forcePositionToFace(new core.Location(fire.x, fire.y, fire.z)) },
    // Held for the rest of this tick too: a second Pass read now would take them straight back.
    { wait: 1 },
    // Food eaten or a swing made on that tick plays on.
  ], { keepAnimation: true });
  return true;
}

module.exports = {
  name: "ChasmOfFireBarrier",
  description: "The Chasm of Fire's fire barrier: Pass to the infernal shale once Yama's contract is signed, and back.",
  members: true,
  register(api) {
    core = api.core;
    ObstacleRunner.init(api);
    api.onObjectInteraction("Fire", { Pass: pass });
  },
};
