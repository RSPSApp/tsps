/**
 * Break on a Bones to bananas or Bones to peaches tablet (made at a house lectern).
 *
 * Sources:
 * - Wiki (Bones to peaches (tablet) rev 15276525, Bones to bananas (tablet) rev 15185095): breaking the tablet casts
 *   the spell without its Magic level, runes or the Mage Training Arena unlock, and grants no experience. It doesn't
 *   count for the Lumbridge & Draynor Diary task, so no "magic:spell-effect-succeeded" here. Inside the Creature
 *   Graveyard the Mage Training Arena answers Break itself (Graveyard.MageTrainingArena.js); this is the fallback.
 * - rsprox_transcripts/229/02804.txt: with no bones, "You aren't holding any bones!" and the tablet stays (ticks 14,
 *   16). With bones (ticks 252, 291) one tablet goes and every bone (big bones too) becomes one fruit, filling the
 *   first free slots, the tablet's included; the spell's animation 722 and spotanim 141 at height 92 play, with
 *   synth sounds 979 (delay 14, the tablet breaking) and 114 (the spell). No message and no Magic experience.
 */
const NO_BONES_MESSAGE = "You aren't holding any bones!";
const SEQUENCE = 722;
const SPOTANIM = 141;
const SOUND_BREAK = { id: 979, delay: 14 };
const SOUND_SPELL = { id: 114, delay: 0 };

/** The fruit each tablet makes, by cache name. */
const BANANA = "banana";
const PEACH = "peach";

let core = null;

function breakBananasTablet(event) {
  return breakTablet(event, BANANA);
}

function breakPeachesTablet(event) {
  return breakTablet(event, PEACH);
}

/** One tablet turns every bone carried into `fruit`; with none, the tablet stays. */
function breakTablet({ player, itemId }, fruit) {
  const { EffectSpells, CacheDefinitions, Animation, Graphic, GraphicHeight } = core;
  const fruitId = CacheDefinitions.getObjId(fruit);
  const inventory = player.getInventory();
  if (!inventory.getValidItems().some((invItem) => EffectSpells.FRUIT_BONES.has(invItem.getId()))) {
    player.sendMessage(NO_BONES_MESSAGE);
    return true;
  }
  inventory.deleteNumber(itemId, 1);
  for (const invItem of inventory.getValidItems()) {
    if (EffectSpells.FRUIT_BONES.has(invItem.getId())) inventory.deleteNumber(invItem.getId(), 1).adds(fruitId, 1);
  }
  player.performAnimation(new Animation(SEQUENCE));
  player.performGraphic(Graphic.atHeight(SPOTANIM, GraphicHeight.SPELL_CAST));
  const sender = player.getPacketSender();
  sender.sendSoundEffect(SOUND_BREAK.id, 1, SOUND_BREAK.delay, 255);
  sender.sendSoundEffect(SOUND_SPELL.id, 1, SOUND_SPELL.delay, 255);
  return true;
}

module.exports = {
  name: "Bones tablets",
  description: "Bones to bananas and Bones to peaches tablets: Break uses up one tablet and turns each bone carried that the spell accepts (bones, big, bat, wolf and similar; not dragon bones) into fruit, without the spell's level or runes, or tells the player they hold no bones.",
  members: true,
  breakTablet,
  register(api) {
    core = api.core;
    api.onItemAction("Bones to bananas", { Break: breakBananasTablet }, { fallback: true });
    api.onItemAction("Bones to peaches", { Break: breakPeachesTablet }, { fallback: true });
  },
};
