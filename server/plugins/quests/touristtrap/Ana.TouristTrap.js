"use strict";

const { ownsAnywhere } = require("../OwnedItems.Quests");
const { inMine, inCamp, onGrounds } = require("./Places.TouristTrap");
const { startDialogue } = require("../QuestRuntime");

/**
 * Ana's way out of the mine in her barrel: the mine carts, the lift and its winch, and the guards who take her back.
 *
 * The words and the order are the transcript's (Transcript:The Tourist Trap, "The deeper mine" and "Returning to the
 * surface"). Wherever the guards drag her away she is back at her place in the mine, for the barrel to be used on her "a
 * second time". The transcript also lets a jump into the mine cart fail; no source gives the chance, so every jump lands.
 */
const PAGE = "The Tourist Trap";
const ANA_IN_BARREL_NPC = 4630;
const LIFT_GUARD_NPC = 4666;
const MINE_CART_ID = 2684;
const WINCH_BUCKET_ID = 18951;
const WINCH_ID = 18888;
/** The two ends of the track; anything past the divider is Ana's side. */
const CART_DIVIDER_X = 3310;
const EAST_CART_TILE = [3318, 9430, 0];
const WEST_CART_TILE = [3303, 9417, 0];

const DROPPED = "the-deeper-mine-dropping-ana-in-a-barrel";
const MINE_DOOR = "the-deeper-mine-trying-to-leave-out-the-main-entrance-while-holding-ana-in-a-barrel";
const CAMP_GATE = "returning-to-the-surface-trying-to-exit-the-gates-while-holding-ana-in-a-barrel";
const CELL_WINDOW = "returning-to-the-surface-trying-to-escape-through-the-cell-window-while-holding-ana-in-a-barrel";
const TELEPORT = "returning-to-the-surface-trying-to-teleport-while-holding-ana-in-a-barrel";
const WEST_CART = "the-deeper-mine-searching-the-mine-cart";
const EAST_CART = "the-deeper-mine-searching-mine-cart-in-the-eastern-room";
const ANA_ON_CART = "the-deeper-mine-using-ana-in-a-barrel-on-the-mine-cart";
const ANA_ON_CART_AGAIN = "the-deeper-mine-using-ana-in-a-barrel-on-the-mine-cart-again";
const LIFT = "the-deeper-mine-using-the-winch-bucket";
const LIFT_WITH_ANA = "the-deeper-mine-using-ana-in-a-barrel-on-the-winch";
const LIFT_AFTER_ANA = "the-deeper-mine-using-the-winch-after-using-ana-on-it";
const WINCH_WITH_ANA = "returning-to-the-surface-operate-winch-with-ana-in-it";
const WINCH_EMPTY = "returning-to-the-surface-operate-winch-after-retrieving-ana";

/** Wiki, Ana in a barrel, Trivia: in the Kharidian Desert she won't be dropped, and she can't be alchemised. */
const DESERT_LINE = "You can't drop me here! I'll die in the desert on my own. Take me to the Shantay pass near Al Kharid.";
const ALCHEMY_LINE = "You can't do that to the poor girl!";
const ANA_ON_LIFT_BARREL = "the-deeper-mine-searching-empty-barrel-by-the-mine-cart";

/** The transcript's message boxes in those talks; its other messages are chat lines. */
const BOXES = new Set([
  "fqWmQI", "nWfa_I", "VdbjA0", "etQ5Eh", "JFDeQF", "SahIvA", "yF-m8C", "nyJyPq", "OukbSI", "pc2kLU", "0j3nkW", "KzE1rz",
  "WcYgpB", "ZbFD8D", "kqiJKI", "6_HqYX", "kWcncK", "9Cceh5", "0J6Db1", "Hg6ayn", "YTJEbE", "o1jTU6",
]);
/** The failed jump, and how it ends: "bangs their head", "falls off". */
const JUMP_FAILS = new Set(["FbX26s", "2hc9I9", "r5PAkW", "Sov0pp", "CCqjaW", "OvsTmK"]);

const ON_LIFT_ATTRIBUTE = "the-tourist-trap:ana-on-lift";

function createAna(api, { startTranscript, stages, stageOf, setStage, advance, applyVarbits, retrievedAttribute }) {
  const { ANA_IN_A_BARREL } = api.core.ItemIdentifiers;

  const amount = (player) => player.getInventory().getAmount(ANA_IN_A_BARREL);
  /** Holding her while the guards still want her back: not once the cart has got them both out. */
  const smuggling = (player) => amount(player) > 0 && stageOf(player) < stages.RETURNED;
  const onLift = (player) => player.getAttribute(ON_LIFT_ATTRIBUTE) === true;
  const read = (player, variant, npcId = ANA_IN_BARREL_NPC, select) => startTranscript(api, player, npcId, PAGE, variant, select);

  /** Hands the barrel over; false when it is still in the pack, which must not count as sent. */
  function handOver(player) {
    const before = amount(player);
    player.getInventory().deleteNumber(ANA_IN_A_BARREL, 1);
    return before > 0 && amount(player) === before - 1;
  }

  /** The guards drag her back to her place in the mine. */
  function dragAway(player) {
    player.getInventory().deleteNumber(ANA_IN_A_BARREL, amount(player));
    player.setAttribute(retrievedAttribute, false);
    player.setAttribute(ON_LIFT_ATTRIBUTE, false);
    if (stageOf(player) > stages.EAST_MINE) setStage(player, stages.EAST_MINE);
    applyVarbits(player);
  }

  /**
   * On the camp's grounds she gets out at once; the arrest is the talk's last step, and where no guard comes only her
   * own line fits. Anywhere else she stays in the barrel until the quest is over.
   */
  function drop(event) {
    const { player, itemId } = event;
    if (itemId !== ANA_IN_A_BARREL || stageOf(player) >= stages.COMPLETE) return;
    event.handled = true;
    const at = player.getLocation();
    if (!smuggling(player) || !onGrounds(at)) {
      startDialogue(api, player, { npcId: ANA_IN_BARREL_NPC }, [{ npc: [DESERT_LINE] }]);
      return;
    }
    dragAway(player);
    read(player, DROPPED, ANA_IN_BARREL_NPC, inMine(at) || inCamp(at) ? undefined : (steps) => steps.slice(0, 1));
  }

  function refuseTeleport(event) {
    const { player } = event;
    if (amount(player) < 1 || stageOf(player) >= stages.COMPLETE) return;
    event.allow = false;
    read(player, TELEPORT);
  }

  /** Wiki, Ana in a barrel, 13 June 2013: "Players can no longer bank Ana in a barrel." One banked before can be taken out. */
  function refuseBanking(event) {
    if (event.item?.getId?.() !== ANA_IN_A_BARREL) return;
    event.allow = false;
    // Ours: the server's usual refusal; the page gives no line.
    if (!event.quiet) event.player.sendMessage("A magical force prevents you from banking this item!");
  }

  function refuseAlchemy(event) {
    if (event.itemId !== ANA_IN_A_BARREL || !/alchemy/i.test(event.spellName ?? "")) return;
    event.handled = true;
    event.player.sendMessage(ALCHEMY_LINE);
  }

  /** A way out she can't be smuggled through: true, and its talk, for a player holding her. */
  const stopsAt = (variant) => (player) => smuggling(player) && read(player, variant);

  function searchCart(event) {
    const { player, objectId } = event;
    if (objectId !== MINE_CART_ID) return false;
    event.handled = true;
    read(player, player.getLocation().getX() > CART_DIVIDER_X ? EAST_CART : WEST_CART);
    return true;
  }

  function ride(player, tile) {
    const stage = stageOf(player);
    if (tile === WEST_CART_TILE) {
      if (stage === stages.ANA_ON_CART) advance(player, stages.ANA_SENT_UP);
    } else if (stage >= stages.IN_DEEP_MINE) advance(player, stages.EAST_MINE);
    player.moveTo(new api.core.Location(...tile));
  }

  function sendDownTrack(player) {
    if (stageOf(player) >= stages.ANA_ON_CART) {
      read(player, ANA_ON_CART_AGAIN);
      return;
    }
    if (!handOver(player)) return;
    player.setAttribute(retrievedAttribute, false);
    advance(player, stages.ANA_ON_CART);
    read(player, ANA_ON_CART);
  }

  function useLift(event) {
    const { player, objectId } = event;
    if (objectId !== WINCH_BUCKET_ID) return false;
    event.handled = true;
    read(player, smuggling(player) ? LIFT_WITH_ANA : onLift(player) ? LIFT_AFTER_ANA : LIFT, LIFT_GUARD_NPC);
    return true;
  }

  function placeOnLift(player) {
    if (!smuggling(player) || !handOver(player)) return false;
    player.setAttribute(retrievedAttribute, true);
    player.setAttribute(ON_LIFT_ATTRIBUTE, true);
    advance(player, stages.ANA_SENT_UP);
    return true;
  }

  function operateWinch(event) {
    const { player, objectId } = event;
    if (objectId !== WINCH_ID) return false;
    event.handled = true;
    read(player, onLift(player) ? WINCH_WITH_ANA : WINCH_EMPTY);
    return true;
  }

  /** The barrel by the mine cart, while she waits on the lift. */
  const tellsOnLift = (player) => onLift(player) && read(player, ANA_ON_LIFT_BARREL);

  function haulUp(player) {
    player.setAttribute(ON_LIFT_ATTRIBUTE, false);
    advance(player, stages.ANA_SURFACE);
  }

  function useOnObject(event) {
    const { player, objectId, itemId } = event;
    if (itemId !== ANA_IN_A_BARREL || !smuggling(player)) return;
    if (objectId === WINCH_BUCKET_ID) useLift(event);
    else if (objectId === MINE_CART_ID) {
      event.handled = true;
      sendDownTrack(player);
    }
  }

  /** What each talk does at the step that says so. */
  function playStep(event) {
    const { player, stepId } = event;
    if (event.kind !== "message" || event.playing?.page !== PAGE || !BOXES.has(stepId)) return;
    if (stepId === "VdbjA0" || stepId === "yF-m8C") dragAway(player);
    else if (stepId === "0j3nkW") ride(player, EAST_CART_TILE);
    else if (stepId === "ZbFD8D") ride(player, WEST_CART_TILE);
    else if (stepId === "Hg6ayn") haulUp(player);
    else if (stepId === "0J6Db1" && !placeOnLift(player)) {
      event.handled = true;
      event.end = true;
      return;
    }
    event.box = stepId === "etQ5Eh" ? { items: [ANA_IN_A_BARREL] } : { statement: true };
  }

  function answerCondition({ player, playing, stepId, text }) {
    if (playing?.page !== PAGE || (playing.variant !== WEST_CART && playing.variant !== EAST_CART)) return null;
    if (JUMP_FAILS.has(stepId)) return false;
    return text === "If the player is holding Ana in a barrel:" ? amount(player) > 0 : null;
  }

  /**
   * Saves from before the guards took a dropped Ana back: with her gone for good, she is back in the mine. The lift had
   * no state of its own then, so an Ana already fetched from the cart and no longer anywhere is on it.
   */
  function settle(player) {
    const stage = stageOf(player);
    if (stage !== stages.ANA_IN_BARREL && stage !== stages.ANA_SENT_UP) return;
    if (onLift(player) || (stage === stages.ANA_SENT_UP && player.getAttribute(retrievedAttribute) !== true)) return;
    if (ownsAnywhere(api, player, ANA_IN_A_BARREL)) return;
    if (stage === stages.ANA_IN_BARREL) dragAway(player);
    else player.setAttribute(ON_LIFT_ATTRIBUTE, true);
  }

  function attach() {
    api.persistAttribute(ON_LIFT_ATTRIBUTE, false);
    api.onItemDropPolicy(drop);
    api.onCanTeleport(refuseTeleport);
    api.onCanBankItem(refuseBanking);
    api.onSpellOnItem(refuseAlchemy);
    api.onObjectInteraction("Mine Cart", { Search: searchCart });
    api.onObjectInteraction("Winch bucket", { Use: useLift });
    api.onObjectInteraction("Winch", { Operate: operateWinch });
    api.onItemOnObject(useOnObject);
    api.onCustomEvent("npc-dialogue:action", playStep);
    api.onNpcDialogueCondition(answerCondition);
  }

  return {
    attach, settle, onLift, tellsOnLift,
    stopsAtMineDoor: stopsAt(MINE_DOOR), stopsAtGate: stopsAt(CAMP_GATE), stopsAtWindow: stopsAt(CELL_WINDOW),
  };
}

module.exports = { createAna };
