/**
 * The inversion potion, made in the pack: Arianwyn's old crystal ground to dust, Elena's elder cadantine in a vial of
 * water, and the dust in that.
 *
 * Recorded once (rsprox 236/911323, world 514, ticks 4939, 4944 and 4948), all on the tick of the click:
 * - the crystal: human_herbing_grind, "You grind the crystal into dust." (spam), and the dust in the crystal's slot;
 * - each mix: human_herbing_vial and no message. The herb was used on the vial and the dust on the unfinished potion, and
 *   the product took the slot of the vial and of that potion;
 * - the same sound for all three, and Herblore experience for the last only. The Wiki gives it as 5 (Inversion potion).
 *
 * Ours: the product takes the same slot when the two are clicked the other way round.
 */
const GRIND_ANIMATION = 364; // human_herbing_grind
const MIX_ANIMATION = 363; // human_herbing_vial
const SOUND = 2608;

/** `inChapter(player)`: whether the quest is at the potion. */
module.exports = function createInversionPotion(api, { inChapter }) {
  const { Animation, ChatType, Item, ItemIdentifiers: I, Skill } = api.core;

  /** `into` becomes `product` in its own slot. `added` is used up, unless the step keeps it. */
  const STEPS = [
    { added: I.PESTLE_AND_MORTAR, kept: true, into: I.CRYSTAL_5, product: I.CRYSTAL_DUST, animation: GRIND_ANIMATION,
      message: "You grind the crystal into dust." },
    { added: I.ELDER_CADANTINE, into: I.VIAL_OF_WATER, product: I.ELDER_CADANTINE_POTION_UNF_, animation: MIX_ANIMATION },
    { added: I.CRYSTAL_DUST, into: I.ELDER_CADANTINE_POTION_UNF_, product: I.INVERSION_POTION, animation: MIX_ANIMATION, xp: 5 },
  ];

  /** "item-on-item"; true once a step is made. */
  function useItems(event) {
    const { player, usedItemId, usedWithItemId, usedItemSlot, usedWithItemSlot } = event;
    const step = STEPS.find(({ added, into }) =>
      (usedItemId === added && usedWithItemId === into) || (usedItemId === into && usedWithItemId === added));
    if (!step || !inChapter(player)) return false;
    event.handled = true;
    const inventory = player.getInventory();
    const [intoSlot, otherSlot] = usedItemId === step.into ? [usedItemSlot, usedWithItemSlot] : [usedWithItemSlot, usedItemSlot];
    if (!step.kept) inventory.deleteAtSlot(otherSlot, 1, false);
    inventory.setItem(intoSlot, new Item(step.product, 1));
    inventory.refreshItems();
    player.performAnimation(new Animation(step.animation));
    player.getPacketSender().sendSound(SOUND, 1, 0);
    if (step.message) player.getPacketSender().sendTypedMessage(ChatType.SPAM, step.message);
    if (step.xp) player.getSkillManager().addExperiences(Skill.HERBLORE, step.xp);
    return true;
  }

  return { useItems };
};
