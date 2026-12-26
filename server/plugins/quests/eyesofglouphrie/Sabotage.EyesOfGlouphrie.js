/**
 * The sabotage: the player tells Brimstail Hazelmere's story while a hidden gnome walks past them and breaks Oaknock's
 * machine. Four public rsprox.com recordings time it alike (docs/quests/eyes-of-glouphrie-sabotage.md); the ticks below are
 * dcbee996's.
 */
const { stageFor } = require("./Stage.EyesOfGlouphrie");

const CAVE = [301, 1227];
const CAVE_BOUNDS = [[2380, 2415, 9808, 9830]];
const BRIMSTAIL = 4914; // gnome_brimstail_cutscene
const SABOTEUR = 1426; // no model or name: only his steps are sent
const JINGLE_STORY = 221, JINGLE_AFTER = 222;
const GIVE_ANIMATION = 832;
const SABOTAGE_ANIMATION = 4579; // eyeglo_machine_sabortage
const SABOTAGE_SOUNDS = [2934, 2937];

const BESIDE_HIM = [2409, 9817, 0], HIS_PLACE = [2410, 9818, 0], SNEAKS_IN = [2411, 9815, 0];
const LISTENING = { move: [2413, 9823, 350], look: [2409, 9817, 100], rates: { rate: 5, rate2: 10 }, lookRates: { rate: 50, rate2: 44 } };
const BY_THE_PIT = [2390, 9822, 0];
const AT_THE_MACHINE = { move: [2392, 9821, 300], look: [2390, 9825, 300], rates: { rate: 50, rate2: 100 } };

/** `breaks(player)` as the machine breaks, `finish(player)` as the scene ends, `cut(player)` when it is cut short. */
function createSabotage(api, { breaks, finish, cut }) {
  const { Animation, Location } = api.core;
  const stage = stageFor(api);
  const { Scenes, me, say } = stage;
  const brimstail = (text, head) => say(BRIMSTAIL, "Brimstail", text, head);

  function* sabotage(run) {
    const { player } = run;
    const sender = player.getPacketSender();
    stage.holdMe(run, "Right. Well it starts during the Great Migration...", 567); // 1479
    yield 3;
    stage.holdBox(run, "You tell Brimstail everything Hazelmere told you - Brimstail takes<br>lots of notes."); // 1482
    Scenes.fade(player, true);
    yield 4;
    stage.curtain(run); // 1486
    sender.sendJingle(JINGLE_STORY, 150000);
    yield 4;
    const scene = stage.open(run, "sabotage", CAVE, CAVE_BOUNDS, BESIDE_HIM); // 1490
    const host = Scenes.actor(scene, BRIMSTAIL, HIS_PLACE, BESIDE_HIM);
    const saboteur = Scenes.actor(scene, SABOTEUR, SNEAKS_IN);
    Scenes.face(player, HIS_PLACE);
    yield 3;
    Scenes.camera(player, LISTENING.move, LISTENING.look, LISTENING.rates, LISTENING.lookRates); // 1493
    yield 2;
    Scenes.fade(player, false); // 1495
    yield 1;
    yield brimstail("So the machine emits an anti-illusion glamour?", 567); // 1496
    stage.closeChat(player); // 1498
    stage.walk(run, saboteur, [[2412, 9815], [2412, 9816], [2412, 9817]]);
    yield 4;
    yield me("Glamour? What's that?", 567); // 1502
    yield brimstail("Don't you know anything? *sigh* A glamour is a type of enchantment or magical effect.", 611);
    yield me("Oh yes it does have such a glamour. It seems to use crystal discs to work in some way.", 568);
    yield stage.box("You show Brimstail the disc Hazelmere gave you."); // 1512
    stage.closeChat(player); // 1516
    player.performAnimation(new Animation(GIVE_ANIMATION));
    stage.walk(run, saboteur, [[2412, 9818], [2412, 9819]]);
    yield 4;
    yield brimstail("Oh, crystal discs? I may have a few of those in a drawer somewhere.", 568); // 1520
    stage.closeChat(player); // 1523
    stage.walk(run, saboteur, [[2412, 9820], [2412, 9821], [2411, 9822], [2411, 9823]]);
    yield 6;
    yield me("What's that? Something just moved behind you...", 571); // 1529
    stage.closeChat(player); // 1532: over to the machine, the player out of sight while the gnome is at work
    stage.unseen(player, true);
    Scenes.place(player, BY_THE_PIT);
    host.moveTo(Scenes.tileFor(scene, [2391, 9822, 0]));
    saboteur.moveTo(Scenes.tileFor(scene, [2390, 9823, 0]));
    Scenes.face(host, player.getLocation());
    Scenes.camera(player, AT_THE_MACHINE.move, AT_THE_MACHINE.look, AT_THE_MACHINE.rates);
    yield 1;
    stage.walk(run, saboteur, [[2390, 9824], [2390, 9825]]);
    yield 5;
    saboteur.performAnimation(new Animation(SABOTAGE_ANIMATION)); // 1538
    for (const sound of SABOTAGE_SOUNDS) sender.sendSound(sound, 1, 0);
    yield 4;
    yield brimstail("Really? Wait - what's that banging noise?", 554); // 1542
    stage.closeChat(player); // 1546
    breaks(player);
    stage.walk(run, saboteur, [[2391, 9824], [2392, 9824], [2393, 9824]]);
    yield 5;
    stage.unseen(player, false); // 1551
    yield 1;
    stage.walk(run, player, [[2390, 9823], [2390, 9824], [2390, 9825]]); // 1552
    yield 1;
    stage.walk(run, host, [[2392, 9821]]);
    yield 3;
    stage.walk(run, host, [[2391, 9822], [2391, 9823], [2391, 9824], [2391, 9825]]); // 1556
    yield 3;
    yield brimstail("What's happened to the machine? It's broken!", 571); // 1559
    yield me("Hmm, something is afoot.  I sense sabotage....", 592);
    yield 1;
    stage.closeChat(player); // 1566
    sender.sendJingle(JINGLE_AFTER, 15000);
    stage.walk(run, player, [[2390, 9824], [2390, 9823], [2390, 9822]]);
    yield 4;
    stage.walk(run, host, [[2390, 9824], [2391, 9823]]); // 1570
    yield 2;
    finish(player); // 1572
    Scenes.fade(player, true);
    yield 2;
    stage.leave(run); // 1574
    yield 4;
    stage.lift(run); // 1578
  }

  return { play: (player) => stage.play(player, sabotage, { cut }) };
}

module.exports = { createSabotage };
