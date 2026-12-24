/**
 * What a caught rat means to Ratcatchers: the Sisters Grime's eight, the mansion's six, and the rat pole.
 *
 * Recorded (local 1003249 ticks 487, 2095-2105, 2640-2645 and 2833-2857; 1003250 tick 848): each catch raises
 * `ratcatch_ometer`; the eighth rat sends 15 and the last mansion rat 35 with the cat's conversation in the same tick,
 * and a player holding a rat pole is asked "Do you want to add a rat to the pole?" (Yes.|No.), after the conversation.
 * The mansion's rats are the player's own to see: a catch hides one (`vc_raton_off1`-`6`) and leaves it for others.
 *
 * Wiki (Rat, Cats; Cat): a kitten catches 40% and a cat 70% of the mansion's rats, and other cats as anywhere. (The
 * quest page says 75% for a cat.) Wiki (Rat pole): the pole has to be wielded and takes six rats.
 */
const { STAGE, ATTRIBUTE, RATS_TO_CATCH, PARTY_RATS } = require("./State.Ratcatchers");

const PARTY_RAT_IDS = [6224, 6225, 6226, 6227, 6228, 6229]; // vc_partyrat_multi1..6
const PARTY_CHANCE = { kitten: 0.4, hellkitten: 0.4, cat: 0.7, hellcat: 0.7 };
const NO_RATS = "There aren't any rats around.";
const CAUGHT = "Well done, Puss, you got it!";
const SEWERS = { minX: 3150, maxX: 3350, minY: 9800, maxY: 9950 };
const EMPTY_POLE = 6773; // vc_rat_pole; the next six ids carry one to six rats
const FULL_POLE = EMPTY_POLE + 6;
const ADD_PROMPT = "Do you want to add a rat to the pole?";
const ADDED = "You add a rat to the pole.";

module.exports = function attachChase(api, { state, talk, inMansion }) {
  const { Equipment, Item } = api.core;
  const inSewers = (at) => at.getZ() === 0 && at.getX() >= SEWERS.minX && at.getX() <= SEWERS.maxX && at.getY() >= SEWERS.minY && at.getY() <= SEWERS.maxY;

  function rules(request) {
    const { player, stage } = request;
    if (!inMansion(player.getLocation())) {
      const isVermin = request.isVermin;
      // The warehouse's rats and the smoked-out ones belong to their scenes; "There aren't any vermin around." (1003249 tick 4055).
      request.isVermin = (npc) => !npc.__questSceneOwner && isVermin(npc);
      return;
    }
    const caught = state.partyRats(player);
    request.isVermin = (npc) => {
      const index = PARTY_RAT_IDS.indexOf(npc.getId());
      return index >= 0 && ((caught >> index) & 1) === 0;
    };
    request.keepsVermin = true;
    request.chance = PARTY_CHANCE[stage] ?? request.chance;
    request.none = NO_RATS;
    request.caught = CAUGHT;
  }

  const wieldedPole = (player) => player.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() ?? -1;
  const takesRat = (player) => wieldedPole(player) >= EMPTY_POLE && wieldedPole(player) < FULL_POLE;

  function askPole(player) {
    if (!takesRat(player)) return;
    api.sendMultiChatboxPrompt(player, ADD_PROMPT, "Yes.", () => {
      player.getPacketSender().sendInterfaceRemoval();
      if (!takesRat(player)) return;
      player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(wieldedPole(player) + 1));
      player.getEquipment().refreshItems();
      player.getUpdateFlag().flag(api.core.Flag.APPEARANCE);
      player.sendMessage(ADDED);
    }, "No.", () => player.getPacketSender().sendInterfaceRemoval());
  }

  function caught(event) {
    const { player, cat, location, verminId, verminName } = event;
    if (takesRat(player)) event.followUp = () => askPole(player);
    const then = event.followUp ?? null;
    const stage = state.stage(player);
    if (stage === STAGE.SISTERS_TASK && verminName === "Rat" && inSewers(location)) {
      const count = state.ratsCaught(player) + 1;
      if (count > RATS_TO_CATCH) return;
      player.setAttribute(ATTRIBUTE.RATS, count);
      state.syncTask(player);
      if (count < RATS_TO_CATCH) return;
      state.mark(player, 0);
      event.followUp = () => talk.play(player, cat.getId(), [...talk.variant("grimesquit-phingspet-upon-catching-the-8th-rat"), ...after(then)], cat);
      return;
    }
    const index = PARTY_RAT_IDS.indexOf(verminId);
    if (index < 0 || !inMansion(location) || stage < STAGE.JIMMY_TASK || stage > STAGE.AT_MANOR) return;
    const mask = state.partyRats(player) | (1 << index);
    player.setAttribute(ATTRIBUTE.PARTY_RATS, mask);
    state.syncTask(player);
    if (mask !== (1 << PARTY_RATS) - 1) return;
    state.setStage(player, STAGE.MANOR_CLEARED);
    event.followUp = () => talk.play(player, cat.getId(), [...talk.variant("jimmy-dazzler-s-task-at-the-manor-after-catching-the-final-rat"), ...after(then)], cat);
  }
  const after = (then) => (then ? [talk.run(() => queueMicrotask(then))] : []);

  api.onCustomEvent("pets:chase-rules", rules);
  api.onCustomEvent("pets:vermin-caught", caught);
};
