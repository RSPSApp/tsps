/**
 * Yewnock's machine starts and Dumpling shows her true form, in a private copy of the Tree Gnome Village: the ticks below are
 * rsprox.net 1694's, and rsprox.com 2325d95e (4493 to 4517) agrees on the timing. Only 1694 has a jingle.
 */
const { NORTH, WEST } = require("./Stage.PathOfGlouphrie");

const VILLAGE = { name: "dumpling", zone: [316, 396], bounds: [[2515, 2555, 3150, 3190]], at: [2533, 3169, 0], music: 147 };
const DUMPLING = [2534, 3169, 0];
const CUTE = 12478, EVIL = 12479;
const CAMERA = { move: [2534, 3172, 200], look: [2534, 3168, 100] };
const REVEAL = { loc: 49588, face: 2, graphic: 776, sound: 2943 };
const STOREROOM_MUSIC = 772;

/** `reveals(player)` as she is found out, and also when the scene is cut short before that; `over(player)` at its end. */
function createReveal(stage, { reveals, over }) {
  const { Scenes } = stage;

  function* reveal(run) {
    const { player } = run;
    yield* stage.arrive(run, VILLAGE); // 3306, 3308
    const cute = stage.actor(run, CUTE, DUMPLING, NORTH);
    yield 1;
    stage.camera(player, CAMERA.move, CAMERA.look); // 3309
    yield 1;
    stage.fade(player, false);
    yield 6;
    Scenes.removeActor(run.scene, cute); // 3316
    const smoke = stage.setLoc(run, DUMPLING, REVEAL.loc, { face: REVEAL.face });
    stage.graphic(run, REVEAL.graphic, DUMPLING);
    stage.sound(player, REVEAL.sound);
    yield 3;
    stage.actor(run, EVIL, DUMPLING, NORTH); // 3319
    stage.clearLoc(smoke);
    yield 7;
    reveals(player); // 3326
    stage.fade(player, true);
    yield* stage.depart(run, STOREROOM_MUSIC, WEST); // 3328, 3330
  }

  return { play: (player) => stage.play(player, reveal, { done: over, cut: (each) => { reveals(each); over(each); } }) };
}

module.exports = { createReveal };
