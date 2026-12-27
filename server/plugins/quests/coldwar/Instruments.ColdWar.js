/**
 * The cowbells and the penguin bongos played in the penguin suit, as the user's revision 243.1 capture (ColdWar.bin)
 * plays them; ticks are that recording's.
 *
 * Play (the cowbells t2210, the bongos t3350): the player is busy and becomes the bard with that instrument
 * (peng_ping_instrument 836, peng_pong_instrument 838) in a playing stance of the player's own (peng_cowbell_ready 5673,
 * peng_player_bongo 5674; the form's stance in the cache is the plain stand), with the instrument's jingle; four ticks
 * later (t2214, t3355) they are the suit's penguin again and free. Whoever stepped the tick before waits
 * live's arrive delay (the bongos' click came a tick after a step, and they started at t3351). A click made on the tick
 * the player is let go does nothing (the door at t3355; it opened for the next click, t3357).
 *
 * Ours, as no recording shows them: a click made while still walking ends the walk; a scene, a trip or taking the suit
 * off keeps the instruments silent; and a death, a teleport or a logout ends the tune there.
 */
const createHold = require("../elementalworkshopii/Hold.ElementalWorkshopII");
const { ignoreInputWhenDue } = require("../../objects/ArriveDelay");
const { holdSceneClicks } = require("../QuestScenes");

const BUSY_VARBIT = 12393; // busy
const PLAY_TICKS = 4;

module.exports = function createInstruments(api, ids, suit) {
  const { ITEM, NPC, SEQ, JINGLE } = ids;
  const INSTRUMENTS = new Map([
    [ITEM.COWBELLS, { form: NPC.PING_INSTRUMENT, stance: SEQ.COWBELL_READY, jingle: JINGLE.COWBELLS }],
    [ITEM.BONGOS, { form: NPC.PONG_INSTRUMENT, stance: SEQ.PLAYER_BONGO, jingle: JINGLE.BONGOS }],
  ]);
  const busy = (player, on) => player.getPacketSender().sendVarbit(BUSY_VARBIT, on ? 1 : 0);
  const Hold = createHold(api, { busy: (player) => busy(player, true), idle: (player) => busy(player, false) });

  /** player -> the world cycle a tune let them go on: that tick's clicks, the side tabs' too, still come to nothing. */
  const freedOn = new WeakMap();
  const cycle = () => api.core.World.getProcessCycle();
  const isPlaying = (player) => Hold.isHeld(player) || freedOn.get(player) === cycle();

  const isInstrument = (itemId) => INSTRUMENTS.has(itemId);

  function start(player, { form, stance, jingle }) {
    const penguinAgain = () => suit.setForm(player, NPC.PLAYER_PENGUIN);
    Hold.hold(player, [
      [0, () => {
        suit.setForm(player, form, stance);
        player.getPacketSender().sendJingle(jingle);
      }],
      [PLAY_TICKS, penguinAgain],
    ], { cut: penguinAgain, then: () => void freedOn.set(player, cycle()) });
  }

  function play(player, itemId) {
    if (!suit.transformed(player)) {
      player.sendMessage("You must be wearing the penguin suit to play these.");
      return;
    }
    const ready = () => suit.settled(player) && !player.getMovementQueue().isMovementBlocked()
      && player.getInventory().getAmount(itemId) > 0;
    if (isPlaying(player) || !ready()) return;
    player.getMovementQueue().reset();
    Hold.onArrival(player, () => start(player, INSTRUMENTS.get(itemId)), { ready });
  }

  function register() {
    Hold.register();
    ignoreInputWhenDue(api);
    holdSceneClicks(api, isPlaying);
  }

  return { isInstrument, isPlaying, play, register };
};
