"use strict";

/**
 * Star fragment (https://oldschool.runescape.wiki/w/Star_fragment), from Dusuri's Star Shop.
 *
 * Used on a piece of the Prospector kit, it opens the Wiki transcript's confirmation
 * (https://oldschool.runescape.wiki/w/Transcript:Star_fragment): a two-item box, then
 * "Proceed with the recolour?" with "Yes." and "No.". Yes destroys the fragment and turns the
 * piece into its golden variant; No changes nothing. A fragment used on a golden piece does
 * nothing: the Star fragment page calls it "a one time use per prospector item" and lists only
 * the plain pieces as inputs. The recolour is not reversible.
 *
 * Each piece has two cache ids: the Motherlode Mine one (12013-12016) and the Volcanic Mine
 * reward-shop one (29472, 29474, 29476, 29478). Both recolour to the same golden piece
 * (25549, 25551, 25553, 25555). The placeholder ids of either variant are never carried, so
 * they are left out.
 *
 * The fragment and the pieces are members items, so the shared FreeToPlay item-use veto covers
 * a free-to-play world (as it does for the celestial ring); the plugin itself is free-to-play
 * because crashed stars land there.
 *
 * The texts are the Wiki transcript's; no recording of the use exists.
 */

const Common = require("./Common.ShootingStars");

const COMBINE_TEXT = "Combining a Star fragment with a piece of Prospector equipment will recolour that piece gold. The Star fragment will be destroyed, and the process will not be reversable.";
const RECOLOUR_QUESTION = "Proceed with the recolour?";
const RECOLOUR_TEXT = "You use a Star fragment to recolour a piece of your Prospector equipment gold.";

/** The plain pieces (name, both cache ids) and the golden piece each becomes. */
function pieces() {
  const I = Common.core.ItemIdentifiers;
  return [
    { name: "Prospector helmet", plain: [I.PROSPECTOR_HELMET, I.PROSPECTOR_HELMET_3], golden: I.GOLDEN_PROSPECTOR_HELMET },
    { name: "Prospector jacket", plain: [I.PROSPECTOR_JACKET, I.PROSPECTOR_JACKET_3], golden: I.GOLDEN_PROSPECTOR_JACKET },
    { name: "Prospector legs", plain: [I.PROSPECTOR_LEGS, I.PROSPECTOR_LEGS_3], golden: I.GOLDEN_PROSPECTOR_LEGS },
    { name: "Prospector boots", plain: [I.PROSPECTOR_BOOTS, I.PROSPECTOR_BOOTS_3], golden: I.GOLDEN_PROSPECTOR_BOOTS },
  ];
}

/** The golden piece a plain piece id becomes, or null for anything else (another item, a placeholder). */
function goldenFor(itemId) {
  return pieces().find((piece) => piece.plain.includes(itemId))?.golden ?? null;
}

/** The item-on-item: the fragment may be on either side of the event. */
function useFragment(event) {
  const fragmentFirst = event.usedItemId === Common.core.ItemIdentifiers.STAR_FRAGMENT;
  const fragment = fragmentFirst ? event.usedItem : event.usedWithItem;
  const piece = fragmentFirst ? event.usedWithItem : event.usedItem;
  const golden = goldenFor(piece?.getId?.());
  if (!golden || fragment?.getId?.() !== Common.core.ItemIdentifiers.STAR_FRAGMENT) return false;
  event.handled = true;
  confirm(event.player, { fragment, piece, pieceId: piece.getId(), golden });
}

/**
 * The confirmation, as the transcript asks it. The pending items live in this chain only: a
 * replaced or abandoned dialogue drops them, and recolour() checks they are still carried.
 */
function confirm(player, pending) {
  const { DialogueChainBuilder, DoubleItemStatementDialogue, OptionDialogue, ItemIdentifiers } = Common.core;
  const owner = {};
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new DoubleItemStatementDialogue(0, pending.pieceId, ItemIdentifiers.STAR_FRAGMENT, COMBINE_TEXT))
    .add(new OptionDialogue(1, {
      executeOption: (option) => {
        player.getPacketSender().closeChatboxFor(owner);
        if (Number(option) === 1) recolour(player, pending);
      },
    }, "Yes.", "No.").setTitle(RECOLOUR_QUESTION)), owner);
}

/**
 * Consumes the fragment and swaps the piece. The dialogue outlives a drag, so the two items are
 * found by identity wherever they are now; dropped, banked or replaced, the recolour is gone.
 */
function recolour(player, pending) {
  const inventory = player.getInventory();
  const items = inventory.getItems();
  const fragmentSlot = items.indexOf(pending.fragment);
  if (fragmentSlot < 0 || items.indexOf(pending.piece) < 0) return;
  if (pending.piece.getId() !== pending.pieceId || goldenFor(pending.pieceId) !== pending.golden) return;
  if (pending.fragment.getId() !== Common.core.ItemIdentifiers.STAR_FRAGMENT) return;
  if (pending.piece.getAmount() !== 1 || pending.fragment.getAmount() !== 1) return;
  inventory.deleteAtSlot(fragmentSlot, 1, false);
  pending.piece.setId(pending.golden);
  inventory.refreshItems();
  showRecolour(player, pending.golden);
}

/** The transcript's closing item box: the golden piece and the line. */
function showRecolour(player, goldenId) {
  const { DialogueChainBuilder, ItemStatementDialogue, EndDialogue } = Common.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new ItemStatementDialogue(0, goldenId, RECOLOUR_TEXT), new EndDialogue(1)));
}

module.exports = function attachStarFragment(api) {
  for (const piece of pieces()) {
    api.onItemOnItem("Star fragment", piece.name, useFragment, { noted: false });
  }
};

Object.assign(module.exports, { useFragment, confirm, recolour, showRecolour, pieces, goldenFor, COMBINE_TEXT, RECOLOUR_QUESTION, RECOLOUR_TEXT });
