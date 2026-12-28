/**
 * The death of Argento, the silver spirit tree, and Glouphrie's banishment, as Hazelmere shows them in his story. Four public rsprox.com
 * recordings time them alike (docs/quests/eyes-of-glouphrie-banishment.md); the ticks below are dcbee996's.
 */
const { stageFor } = require("./Stage.EyesOfGlouphrie");

const THOUGHT = "<col=000080>";
const HAZELMERE = 1422; // the narrator
const YOUNG_HAZELMERE = 4647, OAKNOCK = 4644, GLOUPHRIE = 4645, KING_HEALTHORG = 4646;

const JINGLE = { ARGENTO: 224, AFTER_ARGENTO: 225, COUNCIL: 210, REVEALED: 211, EXPLAIN: 212, EVEN_THE_KING: 213, ENOUGH: 214, NAIVE: 215, LEAVES: 216 };
const COUNCIL_JINGLE_LENGTH_MS = 110000; // cues 210 through 215
const SOUND = { SHADOW: 2941, LIGHTNING: 3424, SPLIT: 2945, MACHINE: 2944 };

const TREE_ZONE = [302, 424], TREE_BOUNDS = [[2405, 2440, 3385, 3415]];
const ARGENTO = [2423, 3399, 0], NARRATOR = [2431, 3392, 0];
/** Argento's forms: whole, struck, split, and with a shadow passing. */
const TREE = { WHOLE: 17273, STRUCK: 17274, SPLIT: 17277, SHADOWED: 17279 };
const TREE_ANIMATION = { WHOLE: 4570, SHADOWED: 4571, REVEALED: 4576 };
const SPLIT_GRAPHIC = { id: 775, height: 2, at: [2424, 3400, 0] };
/** Full-screen overlays: the shadow, and the lightning's three. */
const ATMOSPHERE = (161 << 16) | 1;
const OVERLAY = { SHADOW: 450, DARK: 97, FLASH: 98, WHITE: 96 };
/** Live takes the map's own loc off this tile for the council (1199). */
const CLEARED_TILE = [2424, 3394, 0];
const SARKO_ANIMATION = 4582; // eyeglo_glouphrie_expulsion

const CUT = { rate: 232, rate2: 232 };
const rate = (value) => ({ rate: value, rate2: value });

function createBanishment(api) {
  const { Animation, GameObject, Graphic } = api.core;
  const stage = stageFor(api);
  const { Scenes, say } = stage;
  const thinks = (text, head) => say(HAZELMERE, "Hazelmere", THOUGHT + text, head);

  const sound = (player, id) => player.getPacketSender().sendSound(id, 1, 0);

  function overlay(player, id) {
    if (id === null) player.getPacketSender().closeSubInterface(ATMOSPHERE);
    else player.getPacketSender().sendSubInterface(ATMOSPHERE, id, 1);
  }

  /** Swaps the loc on a tile of the scene for another, only for the player. */
  function setLoc(run, [x, y], id, animation) {
    const loc = Scenes.loc(run.scene, { id, x, y });
    if (animation) run.player.getPacketSender().sendObjectAnimation(loc, new Animation(animation));
    return loc;
  }

  function open(run, name, { zone, bounds, at }) {
    stage.curtain(run);
    return stage.open(run, name, zone, bounds, at);
  }

  function sceneTile(run, x, y) {
    const tile = Scenes.tileFor(run.scene, [x, y, 0]);
    return [tile.getX(), tile.getY()];
  }

  function* argento(run) {
    const { player } = run;
    const sender = player.getPacketSender();
    yield 1;
    sender.sendJingle(JINGLE.ARGENTO, 155000); // 1135
    Scenes.fade(player, true);
    stage.closeChat(player);
    yield 4;
    const scene = open(run, "argento", { zone: TREE_ZONE, bounds: TREE_BOUNDS, at: [2421, 3398, 0] }); // 1139
    stage.unseen(player, true);
    Scenes.actor(scene, HAZELMERE, NARRATOR);
    stage.holdBox(run);
    yield 1;
    const whole = setLoc(run, ARGENTO, TREE.WHOLE); // 1140
    yield 2;
    sender.sendObjectAnimation(whole, new Animation(TREE_ANIMATION.WHOLE)); // 1142
    Scenes.fade(player, false);
    Scenes.camera(player, [2422, 3397, 450], [2423, 3399, 400], CUT);
    sender.sendCameraMoveTo(...sceneTile(run, 2425, 3394), 525, rate(1));
    yield thinks("I felt a shadow pass over me, and a tingling in the air, even though the weather was fine and dry.", 13983);
    yield 1;
    setLoc(run, ARGENTO, TREE.SHADOWED, TREE_ANIMATION.SHADOWED); // 1146
    stage.holdBox(run);
    sound(player, SOUND.SHADOW);
    overlay(player, OVERLAY.SHADOW);
    yield 6;
    overlay(player, OVERLAY.DARK); // 1152
    stage.closeChat(player);
    yield 1;
    setLoc(run, ARGENTO, TREE.STRUCK); // 1153
    overlay(player, OVERLAY.FLASH);
    overlay(player, OVERLAY.WHITE);
    sound(player, SOUND.LIGHTNING);
    yield 2;
    overlay(player, null); // 1155
    yield 1;
    overlay(player, OVERLAY.WHITE); // 1156
    yield thinks("Then I felt a sudden pain, as if the Anima Mundi was crying out with the loss of a favoured child....", 13983);
    yield 1;
    stage.holdBox(run); // 1160
    overlay(player, null);
    yield 1;
    setLoc(run, ARGENTO, TREE.SPLIT); // 1161
    sender.sendGraphic(new Graphic(SPLIT_GRAPHIC.id, 0, SPLIT_GRAPHIC.height), Scenes.tileFor(scene, SPLIT_GRAPHIC.at));
    sound(player, SOUND.SPLIT);
    yield 1;
    overlay(player, OVERLAY.FLASH); // 1162
    yield 1;
    overlay(player, null); // 1163
    yield thinks("And I knew that one of the Old Ones had died, and I had lost a friend.", 13983);
    yield 1;
    sender.sendJingle(JINGLE.AFTER_ARGENTO, 12000); // 1167
    Scenes.fade(player, true);
    stage.closeChat(player);
    yield 4;
    stage.leave(run); // 1171
    yield 4;
    stage.lift(run); // 1175
  }

  function* council(run) {
    const { player } = run;
    const sender = player.getPacketSender();
    sender.sendJingle(JINGLE.COUNCIL, COUNCIL_JINGLE_LENGTH_MS); // 1194
    Scenes.fade(player, true);
    stage.closeChat(player);
    yield 4;
    const scene = open(run, "council", { zone: TREE_ZONE, bounds: TREE_BOUNDS, at: [2422, 3399, 0] }); // 1198
    stage.unseen(player, true);
    Scenes.actor(scene, HAZELMERE, NARRATOR);
    stage.holdBox(run);
    yield 1;
    const standing = (id, x, y) => Scenes.actor(scene, id, [x, y, 0], ARGENTO); // 1199
    const king = standing(KING_HEALTHORG, 2423, 3398), glouphrie = standing(GLOUPHRIE, 2422, 3398);
    const oaknock = standing(OAKNOCK, 2421, 3399), hazelmere = standing(YOUNG_HAZELMERE, 2422, 3400);
    setLoc(run, ARGENTO, TREE.STRUCK);
    sender.sendObjectRemoval(new GameObject(0, Scenes.tileFor(scene, CLEARED_TILE), 10, 0));
    yield 2;
    Scenes.fade(player, false); // 1201
    Scenes.camera(player, [2424, 3395, 325], [2423, 3399, 100], CUT);
    const healthorg = (text, head) => say(KING_HEALTHORG, "King Healthorg", text, head);
    const oaknockSays = (text, head) => say(OAKNOCK, "Oaknock the Engineer", text, head);
    const glouphrieSays = (text, head) => say(GLOUPHRIE, "Glouphrie the Untrusted", text, head);
    yield healthorg("Why have you summoned us here?", 588);
    yield oaknockSays("You'll see sire. Switch the machine on!", 588);
    yield 1;
    const split = setLoc(run, ARGENTO, TREE.SPLIT); // 1207
    stage.holdBox(run);
    sender.sendJingle(JINGLE.REVEALED, COUNCIL_JINGLE_LENGTH_MS);
    sound(player, SOUND.MACHINE);
    yield 1;
    sender.sendObjectAnimation(split, new Animation(TREE_ANIMATION.REVEALED)); // 1208
    yield 3;
    yield healthorg("What is the meaning of this?", 571); // 1211
    yield oaknockSays("The Silver Spirit Tree is dead!", 614);
    yield oaknockSays("Glouphrie has been using his foul arts to mask the truth! What other secrets has he been keeping?", 615);
    yield 1;
    stage.holdBox(run); // 1220
    sender.sendJingle(JINGLE.EXPLAIN, COUNCIL_JINGLE_LENGTH_MS);
    stage.walk(run, glouphrie, [[2422, 3397], [2423, 3397]]);
    yield 2;
    Scenes.face(king, [2423, 3397]); // 1222
    Scenes.face(glouphrie, [2423, 3398]);
    Scenes.camera(player, [2425, 3400, 250], [2423, 3397, 100], rate(1), rate(5));
    yield healthorg("Explain yourself!", 614);
    yield glouphrieSays("I live to serve you sire. I work for the good of us all.", 592);
    Scenes.face(glouphrie, ARGENTO); // 1229
    for (const npc of [oaknock, hazelmere]) Scenes.removeActor(scene, npc);
    yield healthorg("How can lying to your fellow gnomes be 'Good'?", 614);
    yield glouphrieSays("Some things are best kept secret...", 592);
    sender.sendJingle(JINGLE.EVEN_THE_KING, COUNCIL_JINGLE_LENGTH_MS); // 1235
    yield healthorg("Even from your King!?", 614);
    yield glouphrieSays("Occasionally.", 592);
    sender.sendJingle(JINGLE.ENOUGH, COUNCIL_JINGLE_LENGTH_MS); // 1241
    sender.sendCameraMoveTo(...sceneTile(run, 2425, 3394), 350, rate(1));
    yield healthorg("Enough! How can I trust a gnome who hides things from me?", 572);
    yield glouphrieSays("No gnome can blame you for what you do not know.", 592);
    yield healthorg("That is NOT how I rule.", 614);
    yield healthorg("Glouphrie. You are no longer my advisor. Leave this place.", 615);
    sender.sendJingle(JINGLE.NAIVE, COUNCIL_JINGLE_LENGTH_MS); // 1255
    yield glouphrieSays("Only the naive believe they can rule without someone like me.", 615);
    yield glouphrieSays("Your empire will crack and gnomes will become but a joke.", 615);
    king.performAnimation(new Animation(SARKO_ANIMATION)); // 1262
    yield healthorg("Sarko!", 614);
    yield glouphrieSays("So be it. I'll be watching.", 592);
    yield thinks("And so Glouphrie left and travelled with some companions to a place they called Arposandra. We have heard nothing but rumours about them since...", 13985);
    sender.sendJingle(JINGLE.LEAVES, 14000); // 1272
    stage.closeChat(player);
    stage.walk(run, glouphrie, [[2423, 3396], [2423, 3395], [2423, 3394], [2423, 3393]]);
    yield 5;
    Scenes.removeActor(scene, glouphrie); // 1277
    yield 1;
    Scenes.fade(player, true); // 1278
    yield 4;
    stage.leave(run); // 1282
    yield 4;
    stage.lift(run); // 1286
  }

  const play = (script) => (player, done) => stage.play(player, script, { done });
  return { argento: play(argento), council: play(council) };
}

module.exports = { createBanishment };
