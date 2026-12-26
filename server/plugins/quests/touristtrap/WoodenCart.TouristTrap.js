"use strict";

const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { Stage, PAGE } = require("./Stages.TouristTrap");
const { onTalk } = require("./Talks.TouristTrap");

/**
 * The wooden cart out of the camp: Ana loaded onto it, its driver talked round, and the ride past the gates.
 *
 * Recorded (rsprox.com c4d5249a, rev 243): the cart at ticks 17128-17141, the driver at 17143-17257 and the ride at
 * 17260-17284. The driver's word changes no stage: it is 25 from Ana on the cart to the end of the ride.
 */
/** The camp's cart: the map's parent, and what it turns into by varbit 2809. */
const CAMP_CART_IDS = new Set([2682, 18958, 18959]);

const LOADING_ANIMATION = 5050; // tourtrap_qip_loading_barrel_a
const LOADING_TICKS = 3;

const VARIANT = "returning-to-the-surface-";
const DRIVER_VARIANT = `${VARIANT}talking-to-mine-cart-driver`;

const PLACE_ANA_MESSAGE = "lzufem";
/** The Wiki's line after the driver's "Tut !"; the recording goes on to the menu without it. */
const UNSEEN_CHUCKLE_MESSAGE = "Dj7ovp";

const RIOT_LINE = "Oh, right... Okay, you'd better jump in the cart then! Quickly!";
const BRIBE_LINE = "Okay, get in the back of the cart then!";
const NOT_ENOUGH_COINS_CONDITION = "UcVjZ2";
const BRIBE_COINS = 100;
const DRIVER_AGREED_ATTRIBUTE = "the-tourist-trap:driver-agreed";

const CLIMB_ANIMATION = 828; // human_reachforladder
const CART_SOUND = 3214; // tt_cart_loop
const CART_SOUND_LOOPS = 20;
const CLIMB_TICKS = 3;
const RIDE_TICKS = 3;
const OUTSIDE_TILE = [3258, 3029, 0];
const ESCAPE_VARIANT = `${VARIANT}searching-the-wooden-cart-after-paying-the-mine-cart-driver-or-convincing-him-of-a-prison-riot`;
const SPACE_ON_CART_MESSAGE = "qyZYGL";
const CLIMB_ON_MESSAGE = "7fFqMk";
const RIDE_MESSAGE = "6Syk31";

function createWoodenCart(api, { startTranscript, stageOf, advance, giveItem }) {
  const { core } = api;
  const { ItemIdentifiers: Item, NpcIdentifiers: Npc } = core;

  const holds = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;
  const holdsAna = (player) => holds(player, Item.ANA_IN_A_BARREL);
  const take = (player, itemId, amount = 1) => player.getInventory().deleteNumber(itemId, amount);
  const talk = (player, variant, select) => startTranscript(api, player, Npc.ANA, PAGE, VARIANT + variant, select);

  function useOnCart(event) {
    const { player, objectId, itemId } = event;
    if (itemId !== Item.ANA_IN_A_BARREL || !CAMP_CART_IDS.has(objectId)) return;
    event.handled = true;
    if (!mayLoad(player) || ObstacleRunner.isBusy(player)) return;
    ObstacleRunner.run({ player }, [{ anim: LOADING_ANIMATION }, { wait: LOADING_TICKS }], {
      busyVarbit: true,
      onFinish: (completed) => {
        if (!completed || !mayLoad(player)) return;
        take(player, Item.ANA_IN_A_BARREL);
        advance(player, Stage.ANA_ON_CAMP_CART);
        talk(player, "use-ana-in-a-barrel-on-the-wooden-cart");
      },
    });
  }

  const mayLoad = (player) => stageOf(player) === Stage.ANA_PICKED_UP && holdsAna(player);

  function searchCart(event) {
    const { player, objectId } = event;
    if (!CAMP_CART_IDS.has(objectId)) return false;
    const stage = stageOf(player);
    if (mayRide(player)) {
      player.sendMessage("You search the mine cart.");
      startTranscript(api, player, Npc.MINE_CART_DRIVER, PAGE, ESCAPE_VARIANT);
    } else if (stage === Stage.ANA_ON_CAMP_CART) talk(player, "search-wooden-cart-after-putting-ana-on-the-cart");
    else if (mayLoad(player)) talk(player, "search-wooden-cart-while-holding-ana-in-a-barrel");
    else return false;
    event.handled = true;
    return true;
  }

  const agreed = (player) => player.getAttribute(DRIVER_AGREED_ATTRIBUTE) === true;
  const agree = (player) => player.setAttribute(DRIVER_AGREED_ATTRIBUTE, true);
  const mayRide = (player) => stageOf(player) === Stage.ANA_ON_CAMP_CART && agreed(player);

  /** Onto the cart, black, and out of it past the gates with Ana. */
  function ride(event) {
    const { player, text } = event;
    event.handled = true;
    event.end = true;
    if (!mayRide(player) || ObstacleRunner.isBusy(player)) return;
    if (player.getInventory().getFreeSlots() < 1) {
      player.sendMessage("You have no space for Ana in the barrel.");
      return;
    }
    const closeChat = () => player.getPacketSender().sendInterfaceRemoval();
    closeChat();
    const trip = ObstacleRunner.run({ player }, [
      { anim: CLIMB_ANIMATION },
      { fade: "out" },
      { wait: CLIMB_TICKS },
      { run: () => core.StatementDialogue.send(player, text, false) },
      { wait: RIDE_TICKS },
      { run: () => {
        closeChat();
        // No room for her after all: the player is still by the cart, and may ride again.
        if (!giveItem(player, Item.ANA_IN_A_BARREL)) {
          trip.stop();
          return;
        }
        player.setAttribute(DRIVER_AGREED_ATTRIBUTE, false);
        advance(player, Stage.ESCAPED);
        // Not a `tele` step: logging out would play that one alone, and leave her behind.
        player.moveTo(new core.Location(...OUTSIDE_TILE));
      } },
      { sound: CART_SOUND, loops: CART_SOUND_LOOPS },
      { fade: "in" },
      { wait: 2 },
    ], { busyVarbit: true, onFinish: (completed) => { if (!completed) closeChat(); } }); // the box has no continue
  }

  function followMessage(event) {
    if (event.kind !== "message" || event.playing?.page !== PAGE) return;
    const { player, stepId } = event;
    const { variant } = event.playing;
    if (!variant.startsWith(VARIANT)) return;
    if (stepId === UNSEEN_CHUCKLE_MESSAGE) event.handled = true;
    else if (stepId === RIDE_MESSAGE) ride(event);
    else if (variant === DRIVER_VARIANT || stepId === SPACE_ON_CART_MESSAGE || stepId === CLIMB_ON_MESSAGE || stepId === PLACE_ANA_MESSAGE) event.box = { statement: true };
  }

  /** The driver agrees as his last line is continued: a riot costs nothing, a bribe its coins. */
  function followLine(event) {
    if (event.npcId !== Npc.MINE_CART_DRIVER || event.playing?.variant !== DRIVER_VARIANT) return;
    const bribe = event.text === BRIBE_LINE;
    if (!bribe && event.text !== RIOT_LINE) return;
    const { player } = event;
    event.after = () => {
      if (stageOf(player) !== Stage.ANA_ON_CAMP_CART || agreed(player)) return;
      if (bribe && !holds(player, Item.COINS, BRIBE_COINS)) {
        player.sendMessage("You no longer have enough coins.");
        return;
      }
      if (bribe) take(player, Item.COINS, BRIBE_COINS);
      agree(player);
    };
  }

  function answerCondition({ player, npcId, stepId }) {
    if (npcId === Npc.MINE_CART_DRIVER && stepId === NOT_ENOUGH_COINS_CONDITION) return !holds(player, Item.COINS, BRIBE_COINS);
    return null;
  }

  function driverVariant(player) {
    if (stageOf(player) === Stage.ESCAPED && !holdsAna(player)) return VARIANT + "talking-to-the-mine-cart-driver-after-already-escaping-once";
    if (stageOf(player) !== Stage.ANA_ON_CAMP_CART) return "inside-the-camp-talking-to-the-mine-cart-driver";
    if (!agreed(player)) return DRIVER_VARIANT;
    // Recorded after the riot too (rsprox.com 8292afa5, rev 243, tick 6928), where the Wiki has a line of its own.
    return VARIANT + "talking-to-the-mine-cart-driver-after-paying-him";
  }

  function attach() {
    api.persistAttribute(DRIVER_AGREED_ATTRIBUTE, false);
    api.onObjectInteraction("Wooden cart", { Search: searchCart });
    api.onItemOnObject(useOnCart);
    api.onNpcDialogueCondition(answerCondition);
    onTalk(api, "line", followLine);
    onTalk(api, "action", followMessage);
  }

  return { attach, driverVariant, agree };
}

module.exports = { createWoodenCart };
