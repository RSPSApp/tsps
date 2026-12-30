/**
 * Beneath Cursed Sands at Nardah, as the user's capture "BeneathCursedSands" (rev 243) plays it:
 *
 * - "Maisa departs." / "Maisa departs for the necropolis.": fade out, the stage three ticks later and the fade in
 *   (t7088-t7092, t7537-t7540); her multinpc follows the stage.
 * - The stepping stone (bcs_stepping_stone 43988, 3353,2923) to the lily's island: Roger the crocodile first ("Roger
 *   stares at you.", stage 74, t7373-t7377); with meat, the meat goes, fade out, three ticks later stage 76 and the fade
 *   in (t7384-t7388), and continuing the box crosses. A crossing: "You attempt to cross using the stepping stone...",
 *   two hops two ticks apart (exact moves of a tick, seq 741 and sound 2461 both delayed 15 cycles), then "You
 *   successfully make it to the other side." (t7392-t7396, back t7412-t7416).
 * - The lily (bcs_lily 44593, 3353,2927): seq 9417, sound 2581 (delay 58), two ticks later the box, stage 78 and
 *   bcs_lily_type 2 (t7402-t7406).
 * - Zahur's chemistry table (44594, 3423,2905) opens bcs_burner (751) once she has explained it (stage 82). Buttons 23/24
 *   turn burner 1 up/down, 25/26 burner 2, 27/28 burner 3: the one turned moves 3 and the other two 3 the other way,
 *   each held to 0..45; 12/39/45 cures: stage 84, the modal closes, sound 2655, and Zahur's "Excellent! I think I have
 *   it!" (t7480-t7524).
 *
 * Wiki only: any raw or cooked meat but fish, raw bird, yak, pyre fox, chompy and t-bone feeds Roger (Talk's list).
 */
const BURNER = { INTERFACE: 751, BUTTONS: [23, 24, 25, 26, 27, 28], STEP: 3, MAX: 45, TARGET: [12, 39, 45] };
const STONE = { tile: [3353, 2923], south: [3353, 2921], north: [3353, 2925] };
const LILY_TILE = [3353, 2927];

/** Burner values after button `button` (23..28) from `values`. */
function turnBurner(values, button) {
  const index = Math.floor((button - 23) / 2);
  const up = (button - 23) % 2 === 0;
  return values.map((value, other) => {
    const delta = (other === index) === up ? BURNER.STEP : -BURNER.STEP;
    return Math.max(0, Math.min(BURNER.MAX, value + delta));
  });
}

function register(api, common, talk) {
  const { Location } = api.core;
  const { STAGE, ITEM, LOC, SEQ, SOUND } = common;
  const { V, STEP } = talk;
  const stage = (player) => common.stage(player);
  const uid = (group, child) => (group << 16) | child;
  const Scenes = require("../QuestScenes").createQuestScenes(api);
  const fade = (player, out) => Scenes.fade(player, out, 50, 255);
  /** Runs `fn` once the player's chatbox is closed (a box continued). */
  function whenClosed(player, fn) {
    common.later(player, 1, () => (Scenes.chatOpen(player) ? whenClosed(player, fn) : fn(player)));
  }

  function fadeStage(player, to, then) {
    fade(player, true);
    common.later(player, 3, () => {
      common.advance(player, to);
      fade(player, false);
      then?.(player);
    });
  }

  // ---- the river -------------------------------------------------------------------------------
  function cross(player) {
    const here = player.getLocation();
    const north = here.getY() >= STONE.north[1];
    const path = north ? [STONE.tile, STONE.south] : [STONE.tile, STONE.north];
    player.sendMessage("You attempt to cross using the stepping stone...");
    common.run(player, [
      { move: [...path[0], 0], anim: SEQ.SPOT_JUMP, speed: [30, 45], ticks: 1 },
      { sound: SOUND.JUMP, delay: 15 },
      { wait: 1 },
      { move: [...path[1], 0], anim: SEQ.SPOT_JUMP, speed: [30, 45], ticks: 1 },
      { sound: SOUND.JUMP, delay: 15 },
      { wait: 1 },
      { msg: "You successfully make it to the other side." },
    ]);
  }
  function stone(player) {
    const s = stage(player);
    if (s < STAGE.MAISA_LEFT) return false;
    if (common.field(player, "LILY_TYPE") === 0 && s < STAGE.ROGER_FED) common.setField(player, "LILY_TYPE", 1);
    if (s >= STAGE.ROGER_FED) return cross(player);
    if (s === STAGE.ROGER) return talk.play(player, holdsMeat(player) ? V.ROGER_MEAT : V.ROGER_NO_MEAT);
    return talk.play(player, V.ROGER);
  }
  function rogerFed({ player, meat }) {
    const chosen = talk.context.get(player)?.meat;
    const held = chosen != null && common.has(player, chosen) ? chosen : talk.meatHeld(player);
    if (held != null) common.take(player, held);
    // t7387: the meat goes and the stage moves on the same tick; the box stays up through the fade, and continuing
    // it crosses (t7391).
    common.advance(player, STAGE.ROGER_FED);
    fade(player, true);
    common.later(player, 3, () => {
      fade(player, false);
      whenClosed(player, cross);
    });
  }
  const holdsMeat = (player) => talk.answer(player, STEP.HAS_MEAT) === true;

  function lily(player) {
    const s = stage(player);
    if (s < STAGE.ROGER_FED) return false;
    if (s >= STAGE.LILY && (common.owns(player, ITEM.LILY) || s >= STAGE.LILY_GIVEN)) return talk.play(player, V.LILY);
    if (common.freeSlots(player) === 0) return talk.play(player, V.LILY);
    common.anim(player, SEQ.PICK_LILY);
    common.sound(player, SOUND.PICK_LILY, 58);
    common.later(player, 2, () => talk.play(player, V.LILY));
    return true;
  }
  function lilyPicked({ player }) {
    if (!common.has(player, ITEM.LILY)) common.give(player, ITEM.LILY);
    common.setField(player, "LILY_TYPE", 2);
    common.advance(player, STAGE.LILY);
  }

  // ---- the burner ------------------------------------------------------------------------------
  function table(player) {
    if (stage(player) !== STAGE.BURNER) return false;
    common.burners(player).forEach((value, index) => player.getPacketSender().sendVarbit(common.VARBIT.BURNER[index], value));
    player.getPacketSender().sendInterface(BURNER.INTERFACE);
    return true;
  }
  function burnerButton({ player, buttonId }) {
    if (!player || stage(player) !== STAGE.BURNER) return false;
    const button = buttonId & 0xffff;
    const next = turnBurner(common.burners(player), button);
    common.setBurners(player, next);
    if (next.every((value, index) => value === BURNER.TARGET[index])) {
      common.advance(player, STAGE.CURE_MADE);
      player.getPacketSender().sendInterfaceRemoval();
      common.sound(player, SOUND.FOUND_GEM);
      talk.play(player, V.CURE_MADE, { npcId: common.NPC.ZAHUR });
    }
    return true;
  }

  function objectInteraction(event) {
    const { player, objectId } = event;
    if (!player || event.handled) return;
    let handled;
    if (objectId === LOC.STEPPING_STONE) handled = stone(player);
    else if (objectId === LOC.LILY) handled = lily(player);
    else if (objectId === LOC.CHEMISTRY_TABLE) handled = table(player);
    else return;
    if (handled !== false && handled !== undefined) event.handled = true;
  }

  /** Meat used on the stone feeds Roger with that meat (stage 72-74). */
  function itemOnObject(event) {
    const { player, objectId, itemId } = event;
    if (!player || event.handled || objectId !== LOC.STEPPING_STONE) return;
    const s = stage(player);
    if (s < STAGE.MAISA_LEFT || s >= STAGE.ROGER_FED || ![...talk.MEATS.RAW_BEEF, ...talk.MEATS.COOKED].includes(itemId)) return;
    event.handled = true;
    talk.play(player, V.ROGER_MEAT, { meat: itemId });
  }

  /**
   * The stone stands in the river: live acts on it from two tiles off, on the bank (3353,2921, t7381) or the island
   * (3353,2925, t7410); the lily from the island tile beside it.
   */
  function route(event) {
    const { player, objectId } = event ?? {};
    if (!player || stage(player) < STAGE.MAISA_LEFT) return;
    const at = player.getLocation();
    if (at.getZ() !== 0) return;
    const x = at.getX(), y = at.getY();
    const near = (tile, range) => Math.max(Math.abs(x - tile[0]), Math.abs(y - tile[1])) <= range;
    if (objectId === LOC.STEPPING_STONE) event.approachRange = 2;
    if (objectId === LOC.LILY && near(LILY_TILE, 1)) event.destination = { x, y, z: 0 };
  }

  api.onObjectRoute(route);
  api.onBeforeObjectInteraction(objectInteraction);
  api.onItemOnObject(itemOnObject, { noted: false });
  api.onInterfaceActionButton(BURNER.BUTTONS.map((child) => uid(BURNER.INTERFACE, child)), burnerButton);
  api.onCustomEvent("bcs:roger-fed", rogerFed);
  api.onCustomEvent("bcs:lily-picked", lilyPicked);
  api.onCustomEvent("bcs:maisa-departs", ({ player, to }) => fadeStage(player, to));
  api.onCustomEvent("bcs:action", ({ player, stepId }) => {
    if (stepId === STEP.ROGER_MEAT_NEXT) talk.play(player, V.ROGER_MEAT);
  });

  return { cross, turnBurner, table };
}

module.exports = { register, turnBurner, BURNER, STONE, LILY_TILE };
