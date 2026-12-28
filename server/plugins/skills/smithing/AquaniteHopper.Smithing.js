/**
 * The aquanite hopper (https://oldschool.runescape.wiki/w/Aquanite_hopper): an aquanite tendon used on an anvil, with a
 * mithril bar and a hammer carried, 60 Smithing (boostable), 350 XP, 7 ticks. The two boxes and the tendon's Inspect are
 * the Wiki's Transcript:Aquanite tendon.
 *
 * Not recorded, so ours: the hammering (at once and again 4 ticks later, as the zombie axe's repair), the first box staying
 * up meanwhile and a click elsewhere stopping it (as the godsword's), and the words for a missing bar, hammer or level.
 */
const Core = require("./Core.Smithing");
const Sessions = require("./Sessions.Smithing");
const DragonShields = require("./DragonShields.Smithing");
const { messageBox, itemBox, hasHammer, smithingLevel, hammering, PRESET_TEXT } = require("./Common.Smithing");

const LEVEL = 60;
const XP = 350;
const TICKS = 7;
const SHAPING = "You begin shaping the mithril into a hopper.";
const DONE = "You attach the tendon to the line of hooks around the inside of the hopper. It looks ready to load some bolts!";
const INSPECT = "This tendon is very springy and stretchy.";
const IDEA = "With this and a bit of mithril, I reckon I could make something useful to use with my crossbow...";
/** Named "Anvil" too, but these two "can only be used" for things of their own (Wiki: Anvil). */
const SPECIAL_ANVILS = ["chasm_anvil", "ds2_ac_forge_anvil"];

const parts = () => [Core.ItemIdentifiers.AQUANITE_TENDON, Core.ItemIdentifiers.MITHRIL_BAR];

/** What stops the player making one, or null. */
function problem(player) {
  if (!Core.WorldDefinition.isMembersWorld()) return "You need to be on a members' world to do that.";
  if (DragonShields.presetOnly(player, parts())) return PRESET_TEXT;
  if (!DragonShields.carries(player, parts())) return "You need a mithril bar to make a hopper.";
  if (!hasHammer(player)) return "You need a hammer to make a hopper.";
  if (smithingLevel(player) < LEVEL) return `You need a Smithing level of ${LEVEL} to make a hopper.`;
  return null;
}

/** An ordinary anvil: the experimental one of The Tourist Trap makes its dart tip only. */
function isOrdinary({ definition, object, objectId }) {
  return (definition ?? object.getDefinition()).getName() === "Anvil"
    && !SPECIAL_ANVILS.some((name) => Core.CacheDefinitions.getLocId(name) === objectId);
}

function useOnAnvil(event) {
  const { player, itemId } = event;
  if (itemId !== Core.ItemIdentifiers.AQUANITE_TENDON || !isOrdinary(event)) return false;
  event.handled = true;
  const access = { player, object: event.object, denied: false };
  Core.api.emitCustomEvent("smithing:anvil-access", access);
  if (access.denied) return true;
  const refusal = problem(player);
  if (refusal) {
    messageBox(player, refusal);
    return true;
  }
  const [tendon, bar] = parts();
  const hopper = Core.ItemIdentifiers.AQUANITE_HOPPER;
  const animate = () => player.performAnimation(hammering());
  Sessions.timeline(player, "aquanite-hopper", [
    { at: 0, run: () => {
      player.getDialogueManager().startDialogues(new Core.DialogueChainBuilder().add(new Core.DoubleItemStatementDialogue(0, tendon, bar, SHAPING)));
      animate();
    } },
    { at: 4, run: animate },
    { at: TICKS, run: () => {
      if (!DragonShields.carries(player, [tendon, bar])) return;
      // The box first: a level gained here then waits for it instead of being replaced by it.
      itemBox(player, hopper, DONE);
      DragonShields.give(player, [tendon, bar], hopper, XP, DragonShields.anvilSource(event));
    } },
  ]);
  return true;
}

function inspect({ player, itemId }) {
  player.getDialogueManager().startDialogues(new Core.DialogueChainBuilder()
    .add(new Core.ItemStatementDialogue(0, itemId, INSPECT), new Core.PlayerDialogue(1, IDEA)));
}

module.exports = function attach(api) {
  api.onItemAction("Aquanite tendon", { Inspect: inspect });
};
Object.assign(module.exports, { useOnAnvil });
