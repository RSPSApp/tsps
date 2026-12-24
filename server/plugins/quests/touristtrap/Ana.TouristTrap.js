"use strict";

const { ownsAnywhere } = require("../OwnedItems.Quests");
const { inMine, inCamp, inDesert, onGrounds } = require("./Places.TouristTrap");
const { startDialogue } = require("../QuestRuntime");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

/**
 * Ana's way out of the mine in her barrel: the mine carts, the lift and its winch, and the guards who take her back.
 *
 * The words are the transcript's (Transcript:The Tourist Trap, "The deeper mine" and "Returning to the surface"). The
 * order, waits, animations and sounds are live's, from five recordings of rev 243 on rsprox.com (in brackets the number
 * the maintainers know them by), cited below by the start of their ids:
 *   8292afa5a81342a999bd711229848baf (923978), 002fadcbc3784031bff52c7ae9f75e85 (970707),
 *   c4d5249a9b7c4705a3eb9f0c0816b148 (970705), 294bc8295cd847f58509ad03f54636ba (970021) and
 *   a17834c9dc0d47048b76d86e705849bd (923641).
 * None of them shows her dropped or taken by the guards; wherever that happens she is back at her place in the mine, for
 * the barrel to be used on her "a second time". Live plays each cart ride as a scene on the track, not built here.
 */
const PAGE = "The Tourist Trap";
const ANA_NPC = 4629;
const ANA_IN_BARREL_NPC = 4630;
const LIFT_GUARD_NPC = 4666;
const MINE_CART_ID = 2684;
const WINCH_BUCKET_ID = 18951;
const WINCH_ID = 18888;
/** The two ends of the track, and where a ride sets the player down (8292afa5, 002fadcb). Past the divider is Ana's side. */
const CART_DIVIDER_X = 3310;
const EAST_LANDING = [3319, 9431, 0];
const WEST_LANDING = [3302, 9417, 0];

const CART_FALL_ANIMATION = 5047; // tourtrap_qip_cart_failure_b
const CART_JUMP_ANIMATION = 5049; // tourtrap_qip_cart_success
const LOAD_BARREL_ANIMATION = 5052; // tourtrap_qip_loading_barrel_c
const WINCH_TURNS_ANIMATION = 5053; // tourtrap_qip_winching_machine
const WINCHING_ANIMATION = 5054; // tourtrap_qip_human_winching
const WINCH_SOUND = 3212; // tt_winching_loop
const HURT_SOUND = 519; // human_hit_2
/**
 * Our estimate: 2 of the 9 jumps in the five recordings fail (8292afa5 t6245, 002fadcb t4259), both from the west side at
 * the first try. No source gives the chance. Live also counts failed jumps, which isn't built: varbit 2806
 * (tourtrap_qip_cart_attempts) is 1 from the damage until the next ride. Both next jumps landed, and no recording fails
 * twice, so whether the count changes the chance isn't known.
 */
const JUMP_FAIL_CHANCE = 2 / 9;

const BARREL_ON_ANA = "the-deeper-mine-using-the-barrel-on-ana";
const BARREL_ON_ANA_AGAIN = "the-deeper-mine-using-the-barrel-on-ana-a-second-time";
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
  "fqWmQI", "nWfa_I", "VdbjA0", "etQ5Eh", "JFDeQF", "SahIvA", "yF-m8C", "nyJyPq", "OukbSI", "pc2kLU", "KzE1rz", "WcYgpB",
  "kqiJKI", "6_HqYX", "kWcncK", "9Cceh5", "0J6Db1", "Hg6ayn", "YTJEbE", "o1jTU6", "r1Gwyp", "LJCdtZ",
]);
/** The boxes a ride ends with, on landing. */
const RIDES = new Map([["0j3nkW", EAST_LANDING], ["ZbFD8D", WEST_LANDING]]);
/** The failed jump, from the west cart and the east one. */
const JUMP_FAILS = new Set(["FbX26s", "2hc9I9"]);
/** How it ends: "falls off" in both recorded ones; "bangs their head" is not recorded, and left out. */
const FALLS_OFF = new Set(["Sov0pp", "OvsTmK"]);
const BANGS_HEAD = new Set(["r5PAkW", "CCqjaW"]);
const FALL_MESSAGES = new Set(["Xxo5SM", "DIZJ30"]);
/** She changes hands as these lines are continued. */
const CAUGHT_LINE = "Hey, what do you think you're doing?";
const LOADED_LINE = "Oh, there's no one operating the lift up top";

const ON_LIFT_ATTRIBUTE = "the-tourist-trap:ana-on-lift";
/** The guards have had her back once, which is when her transcript for the barrel changes. */
const TAKEN_BACK_ATTRIBUTE = "the-tourist-trap:ana-taken-back";

function createAna(api, { startTranscript, stages, stageOf, setStage, advance, applyVarbits, retrievedAttribute }) {
  const { ANA_IN_A_BARREL, BARREL } = api.core.ItemIdentifiers;

  const amount = (player, itemId = ANA_IN_A_BARREL) => player.getInventory().getAmount(itemId);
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
    player.setAttribute(TAKEN_BACK_ATTRIBUTE, true);
    if (stageOf(player) > stages.EAST_MINE) setStage(player, stages.EAST_MINE);
    applyVarbits(player);
  }

  /**
   * Wiki, Ana in a barrel: dropped, she "will climb out of it, and she will appear in the mines again", but not in the
   * Kharidian Desert, where she refuses. On the camp's grounds the talk ends in the arrest; where no guard comes only
   * her own line fits.
   */
  function drop(event) {
    const { player, itemId } = event;
    if (itemId !== ANA_IN_A_BARREL || stageOf(player) >= stages.COMPLETE) return;
    event.handled = true;
    const at = player.getLocation();
    if (inDesert(at) && !(smuggling(player) && onGrounds(at))) {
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

  /** Not until the ride, the fall or the winch in progress is over. */
  function searchCart(event) {
    const { player, objectId } = event;
    if (objectId !== MINE_CART_ID) return false;
    event.handled = true;
    if (ObstacleRunner.isBusy(player)) return true;
    read(player, player.getLocation().getX() > CART_DIVIDER_X ? EAST_CART : WEST_CART);
    return true;
  }

  /** The stage moves with the jump (8292afa5 t6267); the box comes on landing. */
  function ride(player, landing, text) {
    const stage = stageOf(player);
    if (landing === WEST_LANDING) {
      if (stage === stages.ANA_ON_CART) advance(player, stages.ANA_SENT_UP);
    } else if (stage >= stages.IN_DEEP_MINE) advance(player, stages.EAST_MINE);
    ObstacleRunner.run({ player }, [
      { anim: CART_JUMP_ANIMATION, delay: 25 }, { fade: "out" }, { wait: 3 },
      { tele: landing }, { msg: { mesbox: text } }, { fade: "in" }, { wait: 2 },
    ]);
  }

  /** 8292afa5 t6245-6254, 002fadcb t4259-4268. */
  function fallOff(player) {
    ObstacleRunner.run({ player }, [
      { anim: CART_FALL_ANIMATION }, { wait: 9 }, { hit: 3 }, { sound: HURT_SOUND, delay: 20 },
    ]);
  }

  /** The transcript lists the player's overhead line last; live says it between Ana's two (8292afa5, 002fadcb). */
  function squeezeIn(player) {
    read(player, player.getAttribute(TAKEN_BACK_ATTRIBUTE) === true ? BARREL_ON_ANA_AGAIN : BARREL_ON_ANA, ANA_NPC,
      ([complaint, squeezed, hush]) => [complaint, hush, squeezed]);
  }

  function fillBarrel(player) {
    if (stageOf(player) !== stages.EAST_MINE || amount(player, BARREL) < 1) return;
    player.getInventory().deleteNumber(BARREL, 1);
    player.getInventory().adds(ANA_IN_A_BARREL, 1);
    advance(player, stages.ANA_IN_BARREL);
  }

  function sendDownTrack(player) {
    if (stageOf(player) >= stages.ANA_ON_CART) {
      read(player, ANA_ON_CART_AGAIN);
      return;
    }
    if (!handOver(player)) return;
    player.performAnimation(new api.core.Animation(LOAD_BARREL_ANIMATION));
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
    if (!smuggling(player) || !handOver(player)) return;
    player.setAttribute(retrievedAttribute, true);
    player.setAttribute(ON_LIFT_ATTRIBUTE, true);
    advance(player, stages.ANA_SENT_UP);
  }

  function operateWinch(event) {
    const { player, objectId } = event;
    if (objectId !== WINCH_ID) return false;
    event.handled = true;
    if (ObstacleRunner.isBusy(player)) return true;
    if (onLift(player)) turnWinch(event);
    else read(player, WINCH_EMPTY);
    return true;
  }

  /** 294bc829 t785-797, and the same in 8292afa5, 002fadcb and c4d5249a. The box, and with it the stage, comes 12 ticks later. */
  function turnWinch({ player, object }) {
    const sender = player.getPacketSender();
    ObstacleRunner.run({ player, object }, [
      { msg: "You try to operate the winch." }, { anim: WINCHING_ANIMATION }, { objAnim: WINCH_TURNS_ANIMATION },
      { run: () => {
        sender.sendCameraMoveTo(3281, 3022, 425, { rate: 100, rate2: 100 });
        sender.sendCameraLookAt(3280, 3018, 100, { rate: 100, rate2: 100 });
        sender.sendCameraMoveTo(3275, 3019, 400, { rate: 2, rate2: 2 });
      } },
      { sound: WINCH_SOUND, loops: 5, delay: 10 }, { wait: 12 },
      { run: () => { if (onLift(player)) read(player, WINCH_WITH_ANA, undefined, (steps) => steps.slice(1)); } },
    ], { keepAnimation: true, onFinish: () => sender.sendCameraReset() });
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
    if (event.kind !== "message" || event.playing?.page !== PAGE) return;
    if (FALL_MESSAGES.has(stepId)) fallOff(player);
    if (RIDES.has(stepId) || (stepId === "0J6Db1" && !smuggling(player))) {
      if (RIDES.has(stepId)) ride(player, RIDES.get(stepId), event.text);
      event.handled = true;
      event.end = true;
      return;
    }
    if (!BOXES.has(stepId)) return;
    if (stepId === "VdbjA0" || stepId === "yF-m8C") dragAway(player);
    else if (stepId === "Hg6ayn") haulUp(player);
    event.box = stepId === "etQ5Eh" ? { items: [ANA_IN_A_BARREL] } : { statement: true };
  }

  /** The barrel leaves the pack as these two lines are continued (8292afa5 t6370 and t6639). */
  function playLine(event) {
    const { player, playing, text } = event;
    if (playing?.page !== PAGE) return;
    if (playing.variant === LIFT_WITH_ANA && text.startsWith(LOADED_LINE)) event.after = () => placeOnLift(player);
    else if ((playing.variant === BARREL_ON_ANA || playing.variant === BARREL_ON_ANA_AGAIN) && text.startsWith(CAUGHT_LINE)) {
      event.after = () => fillBarrel(player);
    }
  }

  function answerCondition({ player, playing, stepId, text }) {
    if (playing?.page !== PAGE || (playing.variant !== WEST_CART && playing.variant !== EAST_CART)) return null;
    if (JUMP_FAILS.has(stepId)) return Math.random() < JUMP_FAIL_CHANCE;
    if (FALLS_OFF.has(stepId)) return true;
    if (BANGS_HEAD.has(stepId)) return false;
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
    api.persistAttribute(TAKEN_BACK_ATTRIBUTE, false);
    api.onItemDropPolicy(drop);
    api.onCanTeleport(refuseTeleport);
    api.onCanBankItem(refuseBanking);
    api.onSpellOnItem(refuseAlchemy);
    api.onObjectInteraction("Mine Cart", { Search: searchCart });
    api.onObjectInteraction("Winch bucket", { Use: useLift });
    api.onObjectInteraction("Winch", { Operate: operateWinch });
    api.onItemOnObject(useOnObject);
    api.onCustomEvent("npc-dialogue:action", playStep);
    api.onCustomEvent("npc-dialogue:line", playLine);
    api.onNpcDialogueCondition(answerCondition);
  }

  return {
    attach, settle, onLift, squeezeIn, tellsOnLift,
    stopsAtMineDoor: stopsAt(MINE_DOOR), stopsAtGate: stopsAt(CAMP_GATE), stopsAtWindow: stopsAt(CELL_WINDOW),
  };
}

module.exports = { createAna };
