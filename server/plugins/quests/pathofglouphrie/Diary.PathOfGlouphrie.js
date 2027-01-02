/**
 * Bolrie's diary: its three chapters play out in private copies of the places they tell of. The ticks below are
 * rsprox.net 1694's; rsprox.com 2325d95e (3954 to 4250) has all three with the same steps the same ticks apart.
 */
const { NORTH, SOUTH, WEST, EAST } = require("./Stage.PathOfGlouphrie");

const NARRATOR = 12472, BOLRIE = 12471, ADVISOR = 12474, ARGENTHORG = 12475, YEWNOCK = 12470, GLOUPHRIE = 4645, SABOTEUR = 1426;
const DIARY_MUSIC = 769, STOREROOM_MUSIC = 772;
/** [interface, its black layer]. */
const OVERLAY = { UNREST: [857, 7], STATUE: 853, POSTERS: [856, 6], VANISHED: 859, EXILE: [855, 5] };

const THRONE = { name: "diary-1", zone: [317, 395], bounds: [[2515, 2560, 3145, 3185, 1]], at: [2537, 3166, 1], music: DIARY_MUSIC };
const THRONE_CAMERA = { move: [2528, 3166, 480], look: [2538, 3166, 300] };
const ADVISOR_WALK = [[2539, 3163], [2538, 3163], [2537, 3163], [2536, 3164], [2536, 3165]];

const STRONGHOLD = { name: "diary-2", zone: [307, 434], bounds: [[2440, 2480, 3455, 3495, 0]], at: [2460, 3476, 0], music: DIARY_MUSIC };
const STRONGHOLD_CAMERA = { move: [2459, 3474, 670], look: [2462, 3477, 170] };
const SOUND = { HAMMER: 7519, CROWD: 7498, MACHINE: 7515, VANISH: 7494 };

const HALL = { name: "diary-3", zone: [291, 677], bounds: [[2315, 2355, 5395, 5435, 0], [2375, 2410, 9805, 9845, 0]], at: [2335, 5417, 0], music: DIARY_MUSIC, hideRoofs: 2 };
const HALL_CAMERA = { move: [2340, 5412, 600], look: [2337, 5416, 20] };
const HALL_CAMERA_LATER = { move: [2340, 5418, 260], look: [2335, 5413, 160] };
const TABLES = [[2335, 5415, 0], [2335, 5416, 0], [2336, 5417, 0]];
/** The three tables: bare, being laid, laid. */
const BARE = [17129, 17129, 17129], BEING_LAID = [49603, 49604, 49602], LAID = [49606, 49607, 49605];
const LAY_ANIMATIONS = [10464, 10464, 10461];
const SABOTEUR_IN = [[2337, 5414], [2337, 5415], [2336, 5416]], SABOTEUR_OUT = [[2337, 5415], [2337, 5414], [2337, 5413]];
const CONJURE_ANIMATION = 10492;
const UNMASKED = { at: [2337, 5415, 0], loc: 49608, animation: 10468 };

const WORKSHOP = { zone: [298, 1228], at: [2391, 9825, 0] };
const WORKSHOP_CAMERA = { move: [2390, 9819, 370], look: [2390, 9828, 70] };
const WORKSHOP_LOCS = [[29733, 2387, 9826], [17243, 2388, 9825], [17241, 2389, 9825], [49905, 2390, 9826], [49906, 2391, 9826], [29733, 2392, 9825]];
const CALIBRATE_ANIMATION = 10470;
const SHORT_FADE = 15;
const COPY_CHUNKS = 13, HALF_COPY = Math.floor(COPY_CHUNKS / 2);

const copyOf = ([x, y]) => ({ sourceChunk: [x - HALF_COPY, y - HALF_COPY], size: COPY_CHUNKS });

/** `read(player, chapter)` as a chapter ends, `closed(player)` once the player is back at the lectern. */
function createDiary(stage, { read, closed }) {
  const { Scenes, say } = stage;
  const writes = (text, head) => stage.thinks(NARRATOR, "Bolrie", text, head);
  const bolrie = (text, head) => say(BOLRIE, "King Bolrie", text, head);
  const advisor = (text, head) => say(ADVISOR, "Advisor", text, head);
  const argenthorg = (text, head) => say(ARGENTHORG, "Argenthorg", text, head);
  const glouphrie = (text, head) => say(GLOUPHRIE, "Glouphrie the Untrusted", text, head);
  const lookAt = (player, { move, look }) => stage.camera(player, move, look);

  /** Back at the lectern, where the diary opens again two ticks after the screen. */
  function* goBack(run) {
    yield* stage.depart(run, STOREROOM_MUSIC, SOUTH);
    yield 2;
  }

  function* badAdvice(run) {
    const { player } = run;
    yield* stage.arrive(run, THRONE); // 3059, 3061
    const king = stage.actor(run, BOLRIE, [2536, 3166, 1], WEST);
    const counsel = stage.actor(run, ADVISOR, [2540, 3163, 1], WEST);
    yield 1;
    lookAt(player, THRONE_CAMERA); // 3062
    stage.overlay(player, OVERLAY.UNREST[0]);
    yield 1;
    stage.fadeOverlay(player, OVERLAY.UNREST, false); // 3063
    yield 2;
    yield writes("When I became King of the Tree Gnome Village, I thought I was lucky, for I did so during a time of peace. However, it seemed that peace was not to last.", 590); // 3065
    yield writes("Human activity in the area was increasing, and conflict between our two races seemed inevitable.", 589);
    yield writes("Fearing the worst, I had my trusted advisor reach out to King Healthorg of the Gnome Stronghold, but his response left much to be desired...", 590);
    yield 1;
    stage.holdBox(run); // 3086
    stage.fadeOverlay(player, OVERLAY.UNREST, true);
    yield 2;
    stage.overlay(player, null); // 3088
    stage.fade(player, false);
    stage.walk(run, counsel, ADVISOR_WALK);
    yield 4;
    stage.turn(king, SOUTH); // 3092
    yield 1;
    yield advisor("My King, we have received word from King Healthorg.", 592); // 3093
    yield bolrie("Finally! How long before we can expect his support?", 567);
    yield advisor("He will not be sending any support, my King. He does not wish to start a conflict with the humans.", 593);
    yield bolrie("What? But can't he see what will happen if we don't act now! The humans will destroy us!", 615);
    yield advisor("I have conversed with the spirit trees, my King, and they are in full agreement. If we do not act, Khazard and his forces will. It is not a question of if, but when.", 594);
    yield bolrie("Healthorg has become a weak old fool! He's blind to our problems.", 615);
    yield advisor("All may not be lost. I hear his illness is progressing. Soon, the Gnome Stronghold will need to pick a new ruler.", 594);
    yield bolrie("They'll almost certainly pick his son, but Argenthorg is just as bad as his father. If he becomes King, he will only appease the humans!", 616);
    yield advisor("Then perhaps they need presenting with an alternate option.", 593);
    yield bolrie("Yes... perhaps they do.", 592);
    read(player, 0); // 3104
    stage.holdBox(run);
    stage.fade(player, true);
    yield* goBack(run); // 3106, 3108, 3110
  }

  function* kingIsDead(run) {
    const { player } = run;
    yield* stage.arrive(run, STRONGHOLD); // 3112, 3114
    yield 1;
    lookAt(player, STRONGHOLD_CAMERA); // 3115
    yield 1;
    stage.fade(player, false); // 3116
    yield 2;
    yield writes("And so the reign of the most famous gnome king came to an end.", 589); // 3118
    yield writes("With Healthorg gone, voting on his replacement would soon begin. Many expected his son, Argenthorg, to be the only serious contender.", 590);
    yield writes("But my advisor and I had other ideas...", 588);
    stage.holdBox(run); // 3121
    stage.overlay(player, OVERLAY.STATUE);
    stage.sound(player, SOUND.HAMMER, 20);
    stage.sound(player, SOUND.CROWD, 220);
    yield 12;
    stage.overlay(player, OVERLAY.POSTERS[0]); // 3133
    yield 4;
    read(player, 1); // 3137
    stage.fadeOverlay(player, OVERLAY.POSTERS, true);
    yield* goBack(run); // 3139, 3141, 3143
  }

  const lay = (run, ids, animations = []) => TABLES.map((tile, index) => stage.setLoc(run, tile, ids[index], { face: 2, animation: animations[index] }));

  /** The hall again after the workshop, with everybody where they stood. */
  function cast(run) {
    return {
      heir: stage.actor(run, ARGENTHORG, [2338, 5417, 0], SOUTH),
      king: stage.actor(run, BOLRIE, [2338, 5415, 0], NORTH),
      counsel: stage.actor(run, ADVISOR, [2337, 5415, 0], NORTH),
    };
  }

  function* sabotage(run) {
    const { player } = run;
    const saboteur = stage.actor(run, SABOTEUR, [2337, 5411, 0], NORTH);
    lay(run, BARE);
    yield 1;
    lookAt(player, HALL_CAMERA); // 3148
    yield 1;
    stage.fade(player, false); // 3149
    yield 2;
    yield writes("Despite our best attempts, Argenthorg looked certain to win the election.", 589); // 3151
    yield writes("Healthorg was a great king far longer than he was a weak one. Everyone assumed his son would be as great as he was.", 590);
    yield writes("We needed to show them the truth. We needed to show them that Argenthorg was weak. My advisor said he knew how...", 590);
    stage.holdBox(run); // 3154
    saboteur.moveTo(Scenes.tileFor(run.scene, [2337, 5413, 0]));
    yield 2;
    stage.walk(run, saboteur, SABOTEUR_IN); // 3156
    yield 4;
    stage.animate(saboteur, CONJURE_ANIMATION); // 3160
    const tables = lay(run, BEING_LAID);
    yield 1;
    tables.forEach((table, index) => stage.animateLoc(run, table, LAY_ANIMATIONS[index])); // 3161
    yield 3;
    stage.walk(run, saboteur, SABOTEUR_OUT); // 3164
    yield 3;
    saboteur.moveTo(Scenes.tileFor(run.scene, [2337, 5411, 0])); // 3167
    yield 3;
    Scenes.removeActor(run.scene, saboteur); // 3170
    lay(run, LAID);
  }

  function* accused(run, heir) {
    const king = stage.actor(run, BOLRIE, [2338, 5411, 0], SOUTH);
    const counsel = stage.actor(run, ADVISOR, [2337, 5411, 0], NORTH);
    yield 1;
    king.moveTo(Scenes.tileFor(run.scene, [2338, 5413, 0])); // 3171
    counsel.moveTo(Scenes.tileFor(run.scene, [2337, 5413, 0]));
    yield 2;
    stage.walk(run, king, [[2338, 5414], [2338, 5415]]); // 3173
    stage.walk(run, counsel, [[2337, 5414], [2337, 5415]]);
    yield 3;
    stage.turn(counsel, [-20, 10]); // 3176
    yield 1;
    stage.turn(king, [-20, 9]); // 3177
    stage.turn(heir, [-10, -2]);
    yield advisor("Argenthorg... this is human food!", 592);
    stage.turn(king, NORTH); // 3179
    stage.turn(counsel, NORTH);
    yield bolrie("So it's true! A gnome who loves humans more than his own kind!", 615);
    stage.turn(heir, SOUTH); // 3180
    yield argenthorg("I don't understand! What is this?", 571);
    yield bolrie("The truth is out now, Argenthorg. You are not fit to be a king!", 615);
    yield argenthorg("This is all a lie! I've been framed!", 614);
    yield advisor("The evidence is right in front of us, Argenthorg.", 592);
    yield argenthorg("Wait... I know what this is! Father warned me about this!", 615);
    yield bolrie("What are you on about?", 575);
    yield argenthorg("Guards! Seek out Yewnock at once. Tell him to switch the machine on!", 615);
  }

  function* yewnockSwitchesItOn(run) {
    const { player } = run;
    stage.holdBox(run); // 3187
    stage.fade(player, true, SHORT_FADE);
    yield 1;
    stage.swap(run, copyOf(WORKSHOP.zone), WORKSHOP.at); // 3188
    for (const [id, x, y] of WORKSHOP_LOCS) stage.setLoc(run, [x, y, 0], id);
    yield 1;
    const engineer = stage.actor(run, YEWNOCK, [2390, 9825, 0], NORTH); // 3189
    lookAt(player, WORKSHOP_CAMERA);
    yield 1;
    stage.fade(player, false, SHORT_FADE); // 3190
    yield 1;
    stage.animate(engineer, CALIBRATE_ANIMATION); // 3191
    yield 15;
    stage.fade(player, true, SHORT_FADE); // 3206
    yield 1;
    stage.swap(run, copyOf(HALL.zone), HALL.at); // 3207
  }

  function* unmasked(run) {
    const { player } = run;
    const { heir, king, counsel } = cast(run);
    lay(run, LAID);
    yield 1;
    lay(run, BARE); // 3208
    lookAt(player, HALL_CAMERA_LATER);
    yield 1;
    stage.fade(player, false, SHORT_FADE); // 3209
    yield 2;
    Scenes.removeActor(run.scene, counsel); // 3211
    const changing = stage.setLoc(run, UNMASKED.at, UNMASKED.loc, { face: 2 });
    stage.sound(player, SOUND.MACHINE);
    yield 1;
    Scenes.face(heir, [2337, 5414]); // 3212
    stage.animateLoc(run, changing, UNMASKED.animation);
    yield 9;
    stage.clearLoc(changing); // 3221
    const traitor = stage.actor(run, GLOUPHRIE, UNMASKED.at, NORTH);
    yield argenthorg("Glouphrie!", 614);
    stage.turn(king, WEST); // 3223
    yield bolrie("No! I don't believe it. I trusted you!", 571);
    stage.turn(traitor, EAST); // 3224
    yield glouphrie("As you should have. I sought only to strengthen the Gnomish Kingdoms, just like you did.", 593);
    yield bolrie("Liar! You deceived me!", 614); // 3225; "Lier!" in the older recording
    yield glouphrie("No, I simply told you what you wanted to hear, Bolrie. Never forget that...", 593);
  }

  function* eyesOpened(run) {
    const { player } = run;
    yield* stage.arrive(run, HALL); // 3145, 3147
    const heir = stage.actor(run, ARGENTHORG, [2338, 5417, 0], SOUTH);
    yield* sabotage(run);
    yield* accused(run, heir);
    yield* yewnockSwitchesItOn(run);
    yield* unmasked(run);
    stage.holdBox(run); // 3227
    stage.sound(player, SOUND.VANISH, 70);
    stage.overlay(player, OVERLAY.VANISHED);
    yield 3;
    stage.overlay(player, OVERLAY.EXILE[0]); // 3230
    yield 2;
    yield writes("There ended my campaign to become the new king of the Gnome Stronghold. Argenthorg was crowned soon after and Glouphrie disappeared once more.", 590); // 3232
    yield writes("I don't know what the gnomes of the Tree Gnome Village will think once they hear what I've done, but it does not matter. They deserve a better ruler than I.", 590);
    yield writes("And so I am preparing to leave the lands of my people, but before I go, I will ensure foul illusions cannot be allowed to shame us gnomes again.", 590);
    yield writes("As for the one who chooses to practise such dark arts... He will be punished. I will make it my life's purpose...", 589);
    read(player, 2); // 3239
    stage.holdBox(run);
    stage.fadeOverlay(player, OVERLAY.EXILE, true);
    yield* goBack(run); // 3241, 3243, 3245
  }

  const CHAPTERS = [badAdvice, kingIsDead, eyesOpened];
  return { play: (player, chapter) => stage.play(player, CHAPTERS[chapter], { done: closed }) };
}

module.exports = { createDiary };
