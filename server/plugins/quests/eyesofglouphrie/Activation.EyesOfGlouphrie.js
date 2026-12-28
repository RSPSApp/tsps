/**
 * Oaknock's machine starts and Izzie shows her true form, as five public rsprox.com recordings time it
 * (docs/quests/eyes-of-glouphrie-activation.md); the ticks below are dcbee996's.
 */
const { stageFor } = require("./Stage.EyesOfGlouphrie");

const CAVE = [301, 1227];
const CAVE_BOUNDS = [[2380, 2415, 9808, 9830]];
const BRIMSTAIL = 4914; // gnome_brimstail_cutscene
const CUTE = 1240, IZZIE = 1239; // eyeglo_fluffie_cute_1, and the multinpc that shows her evil form
const JINGLE_WORKING = 218, JINGLE_REVEALED = 219;
const JOY_ANIMATION = 3862;
/** eyeglo_fluffy_reveal_anim, its animation, the spotanim over it and eyeglo_transform. */
const REVEAL = { loc: 13113, animation: 4477, graphic: 776, sound: 2943 };

const FIRST_AT = [2409, 9817, 0], BY_MACHINE = [2391, 9825, 0], HIS_PLACE = [2405, 9817, 0], HER_PLACE = [2405, 9818, 0];
const COMES_IN = [2406, 9821, 0];
const AT_THE_MACHINE = { move: [2393, 9823, 275], look: [2391, 9825, 225], rates: { rate: 100, rate2: 100 }, lookRates: { rate: 50, rate2: 175 } };
const WITH_BRIMSTAIL = { move: [2408, 9821, 300], look: [2405, 9817, 300], rates: { rate: 100, rate2: 100 } };
/** Two moves in one tick: the camera sinks towards Izzie. */
const ON_IZZIE = [{ move: [2407, 9820, 125], look: [2405, 9818, 100] }, { move: [2406, 9819, 125], look: [2405, 9818, 25] }];
const DRIFT = { rate: 1, rate2: 1 };

/** `reveals(player)` as she changes, `finish(player)` as the scene ends, `cut(player)` when it is cut short. */
function createActivation(api, { reveals, finish, cut }) {
  const { Animation, Graphic, ObjectManager } = api.core;
  const stage = stageFor(api);
  const { Scenes, me, say } = stage;
  const brimstail = (text, head) => say(BRIMSTAIL, "Brimstail", text, head);

  function* activation(run) {
    const { player } = run;
    const sender = player.getPacketSender();
    Scenes.fade(player, true); // 2286
    yield 4;
    stage.curtain(run); // 2290
    sender.sendJingle(JINGLE_WORKING, 107000);
    yield 4;
    const scene = stage.open(run, "activation", CAVE, CAVE_BOUNDS, FIRST_AT); // 2294
    yield 2;
    Scenes.place(player, BY_MACHINE); // 14062 to 14064 in 7b489d53
    const host = Scenes.actor(scene, BRIMSTAIL, HIS_PLACE);
    const pet = Scenes.actor(scene, CUTE, HER_PLACE);
    Scenes.camera(player, AT_THE_MACHINE.move, AT_THE_MACHINE.look, AT_THE_MACHINE.rates, AT_THE_MACHINE.lookRates);
    Scenes.fade(player, false);
    yield 1;
    player.forceChat("Huzzah!"); // 2298
    yield me("Huzzah! It's working!", 567);
    yield 1;
    stage.closeChat(player); // 2301
    stage.walk(run, player, [[2391, 9824], [2392, 9824], [2393, 9824]]);
    yield 4;
    Scenes.place(player, COMES_IN); // 2305
    yield 1;
    stage.walk(run, player, [[2406, 9820]]);
    yield 1;
    Scenes.face(player, HIS_PLACE); // 2307
    Scenes.face(host, HER_PLACE);
    host.performAnimation(new Animation(JOY_ANIMATION));
    Scenes.camera(player, WITH_BRIMSTAIL.move, WITH_BRIMSTAIL.look, WITH_BRIMSTAIL.rates);
    yield brimstail(`Well done ${player.getDisplayName()}! I knew you'd work it out. I'll make a mage out of you yet...`, 568);
    yield brimstail("Wait ... What's happening...", 554); // 2311
    stage.closeChat(player); // 2314
    Scenes.removeActor(scene, pet);
    const reveal = Scenes.loc(scene, { id: REVEAL.loc, x: HER_PLACE[0], y: HER_PLACE[1] });
    sender.sendObjectAnimation(reveal, new Animation(REVEAL.animation));
    sender.sendGraphic(new Graphic(REVEAL.graphic), reveal.getLocation());
    sender.sendSound(REVEAL.sound, 1, 0);
    yield 3;
    reveals(player); // 2317
    ObjectManager.deregister(reveal, true);
    Scenes.actor(scene, IZZIE, HER_PLACE);
    yield brimstail("Eek!", 571);
    yield me("What on earth!?", 554); // 2320
    Scenes.face(host, [2406, 9819, 0]); // 2322
    sender.sendJingle(JINGLE_REVEALED, 13000);
    for (const { move, look } of ON_IZZIE) Scenes.camera(player, move, look, DRIFT);
    yield brimstail("Izzie! No! There's something very wrong going on here...", 597);
    yield 1;
    stage.closeChat(player); // 2326
    yield 4;
    finish(player); // 2330
    Scenes.fade(player, true);
    yield 2;
    stage.leave(run); // 2332
    yield 4;
    stage.lift(run); // 2336
  }

  return { play: (player) => stage.play(player, activation, { cut }) };
}

module.exports = { createActivation };
