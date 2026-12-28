/**
 * Smokin' Joe's rat hole: the pot of weeds and the two scenes it plays, the smoke that fails and the cat's ambush.
 *
 * Sources: the user's revision 243 recordings (local 1003249 ticks 4930-5120, 1003250 ticks 6060-6330). Both scenes run
 * in an instance: fade out, the copy 3 ticks later, the smoke 5 after that; the rats come out of the other hole when it
 * has passed through, and either go back or are caught one by one. `ratcatch_catknowsdrill` is set as the first scene
 * starts with a cat following, `ratcatch_cathas_expressed` once the cat has offered to do the catching.
 *
 * Ours: a cat that has made its offer is not asked again if the conversation is dropped; it goes straight to its place.
 */
const { STAGE, ATTRIBUTE, SMOKE } = require("./State.Ratcatchers");

const HOLE = 10350; // ratcatchers_rathole5
const FIRE_SIDE = [2933, 10212, 0];
const EXIT_SIDE = [2932, 10207, 0];
const RAT = 2854;
const BOUNDS = [[2918, 2946, 10198, 10222, 0]];
const SOURCE_CHUNK = [360, 1270];
const CAMERA = {
  fire: { move: [2926, 10212, 725], look: [2933, 10212, 150] },
  exit: { move: [2926, 10207, 1725], look: [2932, 10207, 150] },
  rates: { rate: 20, rate2: 20 },
};
const BLOW_SEQ = 2902;
const SMOKE_IN = 484, SMOKE_OUT = 485;
const SOUND = { blow: 1222, scamper: 1225, squeak: 713, pounce: 319 };
const JOE = "smokin-joe-talking-to-joe-again-before-smoking-out-the-rats";
const DRAUGHT = `${JOE}-using-a-smouldering-pot-on-the-other-side-of-the-rat-hole`;
const ACTION = { fails: "z2BtKt", failsAgain: "uMDWim", ambush: "qh1SIt" };

module.exports = function attachSmoke(api, { state, talk, cats, Scenes, show }) {
  const { Animation, Graphic, ItemIdentifiers, NpcIdentifiers } = api.core;
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSoundEffect(id, 1, delay);
  const shoot = (player, { move, look }) => Scenes.camera(player, move, look, CAMERA.rates);
  const know = (player, bit) => {
    player.setAttribute(ATTRIBUTE.SMOKE, state.smoke(player) | bit);
    state.syncTask(player);
  };

  function play(player, ambush, resume) {
    if (!show.begin(player)) return;
    const cat = cats.follower(player);
    const catId = cat?.getId?.() ?? cats.headId(player);
    if (cat) know(player, SMOKE.SEEN);
    Scenes.controls(player, true, true);
    show.closeTabs(player);
    Scenes.fade(player, true);
    Scenes.later(player, 3, () => {
      const scene = Scenes.open(player, "smoke", BOUNDS, show.rules,
        { instance: { sourceChunk: SOURCE_CHUNK }, at: FIRE_SIDE, exit: FIRE_SIDE });
      Scenes.controls(player, true, true);
      if (ambush) state.advance(player, STAGE.JOE_TASK, STAGE.RATS_SMOKED);
      roll(player, scene, { ambush, catId: cat || ambush ? catId : null, resume });
    });
  }

  function roll(player, scene, { ambush, catId, resume }) {
    const at = (ticks, run) => Scenes.later(scene, ticks, run);
    const smoke = (id, tile, delay) => player.getPacketSender().sendGraphic(Graphic.delayed(id, delay), Scenes.tileFor(player, tile));
    let cat = null;
    at(1, () => {
      Scenes.fade(player, false);
      shoot(player, CAMERA.fire);
      if (catId === null) return;
      cat = Scenes.actor(scene, catId, ambush ? [2932, 10206, 0] : FIRE_SIDE);
      cat?.setScriptedMovement(true);
      if (ambush) Scenes.walk(cat, [2930, 10206, 0]);
    });
    at(5, () => {
      Scenes.face(player, [FIRE_SIDE[0], FIRE_SIDE[1] - 1]);
      player.performAnimation(new Animation(BLOW_SEQ));
      sound(player, SOUND.blow, 20);
      smoke(SMOKE_IN, FIRE_SIDE, 25);
    });
    at(7, () => {
      shoot(player, CAMERA.exit);
      smoke(SMOKE_OUT, EXIT_SIDE, 0);
    });
    at(11, () => {
      sound(player, SOUND.scamper);
      if (ambush) cat?.telejump(Scenes.tileFor(player, [2932, 10206, 0]));
      else Scenes.actor(scene, RAT, EXIT_SIDE, [2932, 10200]);
    });
    if (ambush) {
      for (let rat = 0; rat < 4; rat++) catchOne(player, scene, () => cat, 12 + 2 * rat);
    } else {
      at(12, () => Scenes.actor(scene, RAT, [2932, 10206, 0], [2932, 10200]));
      at(13, () => Scenes.actor(scene, RAT, [2931, 10206, 0], [2931, 10200]));
    }
    const over = ambush ? 19 : 14;
    at(over, () => Scenes.fade(player, true));
    at(over + 4, () => {
      Scenes.end(player, false);
      Scenes.place(player, FIRE_SIDE);
      Scenes.fade(player, false);
      resume();
    });
  }

  /** A rat out of the hole as the cat steps aside, and the pounce a tick later. */
  function catchOne(player, scene, cat, tick) {
    let rat = null;
    Scenes.later(scene, tick, () => {
      rat = Scenes.actor(scene, RAT, EXIT_SIDE, [2932, 10200]);
      rat?.forceChat("Squeak!");
      sound(player, SOUND.squeak);
      cat()?.telejump(Scenes.tileFor(player, [2931, 10206, 0]));
    });
    Scenes.later(scene, tick + 1, () => {
      cat()?.telejump(Scenes.tileFor(player, [2932, 10206, 0]));
      sound(player, SOUND.pounce);
      Scenes.removeActor(scene, rat);
    });
  }

  function useOnHole(event) {
    const { player, itemId, objectId, location } = event;
    if (objectId !== HOLE || itemId !== ItemIdentifiers.SMOULDERING_POT || !player) return;
    if (state.stage(player) !== STAGE.JOE_TASK) return;
    event.handled = true;
    if (show.on(player)) return;
    const y = location?.getY?.() ?? location?.y;
    if (y !== undefined && y < 10210) return talk.talk(player, NpcIdentifiers.SMOKIN_JOE, DRAUGHT);
    const seen = (state.smoke(player) & SMOKE.SEEN) !== 0;
    if (!seen || !cats.follower(player)) return talk.talk(player, NpcIdentifiers.SMOKIN_JOE, `${JOE}-using-a-smouldering-pot-on-the-rat-hole`);
    talk.talk(player, cats.headId(player), `${JOE}-smoking-out-the-rat-hole-again`, (steps) => offered(player, steps));
  }

  /** The cat's offer, marked as it is made; one already made starts at "Hey cat, you know the drill". */
  function offered(player, steps) {
    const answered = steps.map((step) => {
      if (step.id !== "rRPak0") return step;
      const drill = step.steps.findIndex((line) => talk.words(line).startsWith("Hey cat, you know the drill"));
      if (state.smoke(player) & SMOKE.OFFERED) return { ...step, steps: step.steps.slice(drill) };
      const offer = step.steps.findIndex((line) => talk.words(line).startsWith("Listen, why don't you leave"));
      return { ...step, steps: [...step.steps.slice(0, offer + 1), talk.run((who) => know(who, SMOKE.OFFERED)), ...step.steps.slice(offer + 1)] };
    });
    return answered;
  }

  function handleAction(event) {
    const ambush = event.stepId === ACTION.ambush;
    if (!ambush && event.stepId !== ACTION.fails && event.stepId !== ACTION.failsAgain) return;
    event.handled = true;
    event.wait = (resume) => play(event.player, ambush, resume);
  }

  function fillPot(event) {
    const { player } = event;
    if (!player || state.stage(player) < STAGE.JOE_TASK) return false;
    const inventory = player.getInventory();
    inventory.deleteAtSlot(event.usedItemSlot, 1, false);
    inventory.deleteAtSlot(event.usedWithItemSlot, 1, false);
    inventory.adds(ItemIdentifiers.POT_OF_WEEDS, 1);
    player.sendMessage("You place the garden weeds into the pot.");
  }

  function lightPot(event) {
    const { player } = event;
    if (!player) return false;
    const inventory = player.getInventory();
    const slot = event.usedItemId === ItemIdentifiers.POT_OF_WEEDS ? event.usedItemSlot : event.usedWithItemSlot;
    if (inventory.getItems()[slot]?.getId() !== ItemIdentifiers.POT_OF_WEEDS) return false;
    // 1003249 tick 4640 clears the selected pot (18) and puts the lit pot in an earlier gap (4).
    inventory.deleteAtSlot(slot, 1, false);
    inventory.adds(ItemIdentifiers.SMOULDERING_POT, 1);
    player.sendMessage("You light the garden weeds in the pot.");
  }

  api.onItemOnObject(useOnHole);
  api.onItemOnItem("Weeds", "Pot", fillPot, { noted: false });
  api.onItemOnItem("Tinderbox", "Pot of weeds", lightPot, { noted: false });
  api.onCustomEvent("npc-dialogue:action", handleAction);
};
