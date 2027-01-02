/**
 * The Path of Glouphrie's final scene: the two guards behind the heavy door flood the room with tar and gas, and Hazelmere takes
 * the player out. rsprox 226/1694 (ticks 4255 to 4374, the ones below) and 243/970523 (6285 to 6489) time it alike.
 *
 * It plays in the player's own copy of the guards' room. Whoever is taken out of it early stands where it began.
 */
const { stageFor } = require("../eyesofglouphrie/Stage.EyesOfGlouphrie");

const EXIT_ATTRIBUTE = "the-path-of-glouphrie:scene-exit";
const THOUGHT = "<col=000080>";
const ROOM = [174, 547], ROOM_BOUNDS = [[1375, 1400, 4375, 4395, 1]];
const PLAYER_AT = [1392, 4383, 1], STUCK_AT = [1386, 4383, 1];
/** pog_engineered_terror_bird_guard_1_cutscene and _2, and their _panic forms. */
const GUARD_21 = { id: 12482, panic: 12484, at: [1398, 4383, 1], faces: [1397, 4382] };
const GUARD_72 = { id: 12483, panic: 12485, at: [1396, 4384, 1], faces: [1395, 4383] };
/** pog_cutscene_hazelmere, his form with the seed, and grandtree_hazelmere, whose head speaks. */
const HAZELMERE = { id: 12473, seed: 13803, head: 1422, at: [1385, 4383, 1] };
/** The doors have no options in the copy: pog_sewer_grate_door_noop and pog_hatch_open_door_noop. */
const DOORS = [{ id: 49890, x: 1375, y: 4383, z: 1, type: 0, face: 0 }, { id: 49890, x: 1378, y: 4383, z: 1, type: 0, face: 2 },
  { id: 49601, x: 1393, y: 4383, z: 1, type: 0, face: 0 }];
/** Two of each, at y 4388 and 4390: pog_cave_gas_jet_anim, then pog_gas_cloud. */
const JETS = { id: 49762, x: 1392, face: 1, animation: 10431 }, CLOUDS = { id: 49680, x: 1391, face: 0, animation: 10493 };
const SHIELD = { id: 49679, x: 1384, y: 4381, z: 1 }; // pog_shield
const CAMERA = {
  GUARDS: [[1392, 4381, 420], [1402, 4386, 220]],
  PLAYER: [[1390, 4383, 700], [1392, 4383, 30]],
  TAR: [[1395, 4383, 500], [1378, 4383, 300]],
  GAS: [[1389, 4389, 300], [1395, 4389, 275]],
  STUCK: [[1387, 4389, 400], [1385, 4381, 300]],
};
const SOUND = { NOISE: 7523, SQUAWK: 7522, BUTTON: 2400, JET: 7492, GAS: 7507, SHIELD: 9752, SEED_BREAKS: 9133, TELEPORT: 201 };
const ANIMATION = { BUTTON: 10449, STUCK: 10440, DIZZY: 10441, SEED: 11318, CAST: 10492, POD: 4544 };
const GRAPHIC = { HAZELMERE_IN: 2566, HAZELMERE_OUT: 2564, POD: 767 };
/** Overlays: the seed in his hand (pog_tele_seed_ready), and wilting (pog_tele_seed_breaking). */
const ATMOSPHERE = (161 << 16) | 1, SEED_READY = 858, SEED_BREAKING = 851;
const HEAD = { IDLE: 8, SAD: 6824, PUZZLED: 9, HAPPY: 7, CONFUSED: 575, SHOCKED: 571, FAINT: 13967, IN_MIND: 13982, CALM: 588, CALM_LONG: 589 };

/** `escaped(player)` as Hazelmere takes the player away, `home(player)` once they stand at `house`. */
function createFinalScene(api, { house, escaped, home }) {
  const { Animation, Graphic, PrayerHandler } = api.core;
  const stage = stageFor(api, EXIT_ATTRIBUTE);
  const { Scenes, me, say } = stage;
  const guard21 = (text, head) => say(GUARD_21.id, "Terrorbird Guard 21", text, head);
  const guard72 = (text, head) => say(GUARD_21.id, "Terrorbird Guard 72", text, head); // live shows the first guard's head for both
  const hazelmere = (text, head) => say(HAZELMERE.head, "Hazelmere", text, head);

  function* scene(run) {
    const { player } = run;
    const sender = player.getPacketSender();
    const sound = (id, delay = 0) => sender.sendSoundEffect(id, 1, delay);
    const camera = ([move, look]) => Scenes.camera(player, move, look);
    const animate = (mobile, id, delay = 0) => mobile.performAnimation(new Animation(id, delay));
    const panic = (npc, form) => {
      npc.setNpcTransformationId(form);
      Scenes.face(npc, PLAYER_AT);
      sound(SOUND.SQUAWK);
    };
    const gas = ({ id, x, face, animation }) => {
      for (const y of [4388, 4390]) sender.sendObjectAnimation(Scenes.loc(run.scene, { id, x, y, z: 1, face }), new Animation(animation));
      sound(SOUND.JET, 1);
      sound(SOUND.GAS, 1);
    };

    Scenes.fade(player, true); // 4255
    stage.holdBox(run);
    yield 2;
    PrayerHandler.deactivatePrayers(player); // 4257
    stage.curtain(run);
    const copy = stage.open(run, "guards' room", ROOM, ROOM_BOUNDS, PLAYER_AT);
    Scenes.face(player, [1396, 4383]); // towards the guards, not as the fight left them
    const first = Scenes.actor(copy, GUARD_21.id, GUARD_21.at, GUARD_21.faces);
    const second = Scenes.actor(copy, GUARD_72.id, GUARD_72.at, GUARD_72.faces);
    for (const door of DOORS) Scenes.loc(copy, door);
    yield 1;
    camera(CAMERA.GUARDS); // 4258
    yield 1;
    Scenes.fade(player, false); // 4259
    yield 2;
    yield guard21("So, how did you get this ropey old job then, Seventy Two?", HEAD.IDLE); // 4261
    yield guard72("I think it's a punishment, Twenty One.", HEAD.SAD);
    yield guard21("What for?", HEAD.IDLE);
    yield guard72("I fell asleep while guarding upstairs.", HEAD.SAD);
    yield guard21("You fell asleep? I thought the masters made it impossible for us to fall asleep.", HEAD.PUZZLED);
    yield guard72("I dunno, maybe I'm defective. I blame the masters myself. Anyway, I got the choice, either take this job or go outside.", HEAD.SAD);
    yield guard21("Outside?! I don't even want to think about it!", HEAD.PUZZLED);
    yield guard21("Still, at least you got to guard upstairs! Things are always happening up there. I've been down here since I was de-podded and nothing happens down here.", HEAD.HAPPY);
    yield guard72("You'd have thought the masters would make it impossible for us to get bored as well.", HEAD.SAD);
    yield guard21("You'd think so, but they always seem to be making a mess of the pods. After all, you've seen how many failures get dumped outside.", HEAD.IDLE);
    yield guard72("True.", HEAD.IDLE);
    sound(SOUND.NOISE);
    yield guard72("Wait! Did you hear something?", HEAD.PUZZLED);
    yield guard21("Calm down, nothing ever-", HEAD.IDLE);
    panic(second, GUARD_72.panic);
    yield guard72("There's someone outside! What do we do?", HEAD.PUZZLED);
    panic(first, GUARD_21.panic);
    yield guard21("Press the red button! Quickly!", HEAD.PUZZLED);
    yield guard72("They told us to never press the red button!", HEAD.PUZZLED);
    yield guard21("Unless it's an emergency! Press the red button. Now!", HEAD.PUZZLED);
    yield guard72("Don't panic!", HEAD.PUZZLED);
    yield guard21("I'm not panicking, you're panicking! Press the red button!", HEAD.PUZZLED);
    stage.holdBox(run); // 4282
    stage.walk(run, first, [[1399, 4382, 1]]);
    yield 1;
    Scenes.face(first, [1407, 4383]);
    yield 1;
    animate(first, ANIMATION.BUTTON); // 4284
    sound(SOUND.BUTTON, 20);
    yield 3;
    camera(CAMERA.PLAYER); // 4287
    yield me("This might be a problem...", HEAD.CONFUSED);
    stage.holdBox(run); // 4289
    stage.walk(run, player, [[1391, 4383], [1390, 4383]]);
    yield 2;
    camera(CAMERA.TAR); // 4291
    yield 1;
    yield me("Yup, that's a problem!", HEAD.SHOCKED);
    stage.holdBox(run); // 4293
    stage.walk(run, player, [[1389, 4383], [1388, 4383], [1387, 4383], STUCK_AT]);
    yield 4;
    animate(player, ANIMATION.STUCK); // 4297
    yield 2;
    yield me("Oh good. Now I'm stuck!", HEAD.SHOCKED);
    stage.holdBox(run); // 4303
    camera(CAMERA.GAS);
    yield 1;
    gas(JETS);
    yield 1;
    gas(CLOUDS);
    yield 5;
    camera(CAMERA.STUCK); // 4310
    yield me("Gas as well? Wonderful!", HEAD.SHOCKED);
    animate(player, ANIMATION.DIZZY);
    yield me("Feeling dizzy... I can't think straight...", HEAD.CONFUSED);
    stage.holdBox(run); // 4314
    Scenes.fade(player, true);
    yield 3;
    Scenes.fade(player, true, 0, 0); // 4317: black, as it already is
    yield me(`${THOUGHT}This is it. This is the end.`, HEAD.FAINT);
    yield me(`${THOUGHT}Help! Someone, help me! I'm dying...`, HEAD.FAINT);
    yield hazelmere(`${THOUGHT}What are you doing, stupid human?`, HEAD.IN_MIND);
    yield me(`${THOUGHT}Are you Death? You remind me a lot of a gnome I knew when I was alive.`, HEAD.FAINT);
    yield hazelmere(`${THOUGHT}You're not dead yet, fool! Snap out of it!`, HEAD.IN_MIND);
    player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
    yield me(`${THOUGHT}Hazelmere?`, HEAD.FAINT);
    stage.holdBox(run); // 4328
    Scenes.fade(player, false);
    yield 2;
    const seedPod = Scenes.tileFor(copy, HAZELMERE.at);
    sender.sendGraphic(new Graphic(GRAPHIC.HAZELMERE_IN), seedPod);
    yield 2;
    const wizard = Scenes.actor(copy, HAZELMERE.id, HAZELMERE.at, STUCK_AT); // 4332
    yield 3;
    yield hazelmere("Pull yourself together! We haven't got much time.", HEAD.CALM);
    stage.holdBox(run); // 4337
    yield 1;
    animate(wizard, ANIMATION.SEED);
    yield 1;
    wizard.setNpcTransformationId(HAZELMERE.seed);
    yield 1;
    sender.sendSubInterface(ATMOSPHERE, SEED_READY, 1); // 4340
    yield hazelmere("Argento's last gift to me. I was saving it for a special occasion. I suppose saving your hide counts.", HEAD.CALM_LONG);
    stage.holdBox(run); // 4343
    sender.closeSubInterface(ATMOSPHERE);
    animate(wizard, ANIMATION.CAST, 40);
    yield 2;
    Scenes.loc(copy, SHIELD);
    sound(SOUND.SHIELD);
    yield 2;
    yield me("Wow, that's some trick!", HEAD.SHOCKED);
    stage.holdBox(run); // 4349
    sender.sendSubInterface(ATMOSPHERE, SEED_BREAKING, 1);
    sound(SOUND.SEED_BREAKS);
    yield 5;
    wizard.setNpcTransformationId(-1); // 4354
    yield hazelmere("Megal!", HEAD.SHOCKED);
    yield hazelmere("It seems I have made my choice. So be it.", HEAD.CALM);
    sender.closeSubInterface(ATMOSPHERE);
    yield me("What did you say?", HEAD.SHOCKED);
    yield hazelmere("Nothing you need to worry about now. We need to get out of here.", HEAD.CALM_LONG);
    stage.holdBox(run); // 4361
    animate(wizard, ANIMATION.CAST);
    sound(SOUND.TELEPORT);
    yield 2;
    player.performGraphic(Graphic.delayed(GRAPHIC.POD, 5));
    animate(player, ANIMATION.POD, 5);
    sender.sendGraphic(new Graphic(GRAPHIC.HAZELMERE_OUT), seedPod);
    yield 3;
    escaped(player); // 4366
    Scenes.removeActor(copy, wizard);
    Scenes.fade(player, true);
    yield 4;
    run.at = house; // 4370
    stage.closeChat(player);
    stage.leave(run);
    player.setPositionToFace(house.clone().add(4, 0)); // towards Hazelmere
    player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
    yield 2;
    stage.lift(run); // 4372
    run.hold = player.getMovementQueue().setBlockMovement(true).getBlockMovementGeneration(); // they stand still until Hazelmere speaks
    yield 2;
  }

  return {
    isPlaying: stage.isPlaying,
    play(player) {
      if (stage.isPlaying(player)) return;
      player.getPacketSender().sendInterfaceRemoval(); // a window open since the fight would stay over the scene
      stage.play(player, scene, { done: home });
    },
  };
}

module.exports = { createFinalScene, EXIT_ATTRIBUTE };
