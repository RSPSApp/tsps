/**
 * The Blood Moon Rises: the trip to Darkmeyer (Lowerniel's speech) and the defence of Ivan in the castle courtyard,
 * as rsprox 4288 plays them (ticks 483-1070). Both run in a copy of the courtyard, as live does (its raw tiles are an
 * instance's): the speech in one, the fight in a second (live's second rebuild at 761, Scenes.swap here).
 *
 * Every tick, tile, id and line below is the recording's unless its comment says otherwise. What one recording cannot
 * show is labelled where it is decided: Ivan dying, the player dying, and how live paces spawns for a slower or faster
 * player (here they come on the recorded clock).
 */
const COURTYARD = {
  // The arrival (3595, 3359) to the west wall; the copy covers to x 3599.
  bounds: [3561, 3597, 3347, 3367, 0],
  // The copy: the 13 x 13 chunks a client builds round the courtyard (x 3528-3631, y 3304-3407), so the castle
  // walls and buildings the camera sweeps over are there too.
  instance: { sourceChunk: [441, 413], size: [13, 13] },
  exit: [3599, 9615, 0],
};

// --- The speech (t = 0 is the continue after "Alright... To Darkmeyer then.", 4288 tick 483) ---
const SPEECH = {
  musicTrack: 871, // Gathering (midi 871 at 491; 147 at 486 is the silence before it)
  arrive: [3595, 3359], // 485
  walkTo: [3575, 3359], // 491-510, one tile a tick
  ivan: { id: 15860, at: [3595, 3357], to: [3575, 3358] }, // myq6_ivan_cutscene_disguised, 486-511
  captives: [[15896, 3566, 3361], [15913, 3566, 3355]], // trapped Safalaan and Vanescula, facing east
  trapped: 1811, // vyrelord_trapped on both captives every 3 ticks from 488
  lowerniel: { id: 15919, at: [3567, 3358], anim: 14353, gfx: 1808, tick: 61 }, // 544
  turnTo: [3575, 3359], // the crowd turns to face the player after the last line (755-760)
};

// [id, x, y, spawn facing (Direction), tick the actor turns to the player (null: it does not)], from the adds at 485-486
const CROWD = [
  [16132, 3577, 3355, 0, 758], [16133, 3582, 3355, 0, null], [16130, 3577, 3361, 4, 756], [16131, 3582, 3361, 4, null],
  [16130, 3568, 3366, 4, null], [9687, 3570, 3362, 5, 759], [9701, 3570, 3364, 5, 759], [9692, 3571, 3360, 3, 758],
  [9693, 3571, 3361, 3, 758], [9710, 3571, 3363, 5, 758], [9714, 3571, 3365, 5, 760], [9696, 3573, 3360, 3, 756],
  [9713, 3573, 3361, 3, 756], [9712, 3574, 3361, 3, 756], [9709, 3575, 3360, 3, 755], [8332, 3572, 3362, 3, 757],
  [8333, 3573, 3363, 5, 758], [8334, 3572, 3364, 5, 759], [8334, 3574, 3362, 3, 757], [16121, 3570, 3360, 3, null],
  [9715, 3570, 3353, 1, 760], [9685, 3570, 3352, 1, null], [9700, 3570, 3355, 3, 759], [9686, 3570, 3359, 3, 759],
  [9703, 3571, 3352, 1, null], [9704, 3571, 3354, 3, 759], [9689, 3571, 3356, 3, 758], [9690, 3571, 3357, 3, 758],
  [9691, 3571, 3358, 3, 758], [9706, 3572, 3355, 3, 758], [9702, 3572, 3356, 3, 757], [9694, 3572, 3358, 3, 757],
  [9707, 3572, 3359, 3, 757], [9708, 3573, 3356, 3, 757], [9695, 3573, 3357, 3, 756], [9711, 3573, 3359, 3, 756],
  [9705, 3574, 3355, 3, 758], [9699, 3574, 3356, 3, 757], [9697, 3574, 3359, 3, 755], [9698, 3575, 3357, 3, 756],
  [8332, 3572, 3354, 3, 759], [8333, 3573, 3354, 3, 759], [8334, 3574, 3354, 3, 759], [8335, 3573, 3353, 1, 760],
  [8333, 3572, 3352, 1, null], [16120, 3570, 3358, 3, null], [16133, 3568, 3350, 0, null], [9688, 3571, 3351, 1, null],
  [16134, 3565, 3366, 6, null], [16132, 3565, 3350, 2, null],
];
// The recorded spawnangles (0 north, 1 north-west, 2 north-east, 3 west, 4 south, 5 south-west, 6 south-east) as
// the Direction id each actor spawns facing. A face tile set on spawn reaches the client too late and is lost.
const FACING = [1, 0, 2, 3, 6, 5, 7];
const EAST = 4, WEST = 3;
// The doorway's walls and frames, swapped for invisible non-blocking ones so the walk passes (loc_add_change at 485).
const DOORWAY = [
  ...[[3589, 3356], [3590, 3356], [3591, 3356], [3591, 3360]].map(([x, y]) => ({ id: 29733, x, y, type: 10, face: 0 })),
  ...[3356, 3357, 3358, 3359, 3360].map((y) => ({ id: 44066, x: 3589, y, type: 0, face: 2 })),
];

// The camera, shot by shot: [tick, kind, ...args]. `move`/`look` with rates are cam_moveto_v3/cam_lookat_v3 (232, 100);
// `moveFor`/`lookFor` are the timed _cycles_v3 forms; `arc` is cam_moveto_arc_v3; `pitch` is cam_rotateby.
const SHOTS = [
  [7, "move", 3594, 3358, 120], [7, "look", 3588, 3358, 119], [7, "moveFor", 3581, 3358, 120, 750],
  [19, "moveFor", 3581, 3358, 700, 480], [19, "pitch", 96, 480],
  [38, "move", 3571, 3350, 360], [38, "look", 3566, 3355, 180], [38, "moveFor", 3571, 3366, 360, 600],
  [46, "lookFor", 3566, 3361, 0, 110, true],
  [55, "arc", 3572, 3364, 3573, 3358, 320, 300], [55, "lookFor", 3567, 3358, 160, 300, false],
  [71, "moveFor", 3581, 3358, 700, 330],
];
// Cuts on the speech's lines (582, 636, 692, 745): [speaker, first words, move, look].
const LINE_SHOTS = [
  ["Lord Alexei Jovkai", "And who is to blame", [3567, 3352, 260], [3569, 3362, 60]],
  ["Lowerniel Drakan", "Before you is Safalaan", [3572, 3356, 280], [3565, 3360, 80]],
  ["Lord Alexei Jovkai", "And how do you propose", [3567, 3352, 260], [3569, 3362, 60]],
  ["Lowerniel Drakan", "As a starting point", [3568, 3357, 600], [3575, 3358, 100]],
];
const SPEECH_AT = 83; // the first line, 566

// --- The fight (t = 0 is 761) ---
const FIGHT = {
  musicTrack: 678,
  at: [3573, 3359],
  ivan: { id: 15861, done: 15862, at: [3572, 3358] }, // myq6_ivan_defence (90 HP, "Heal"); _done from 1063
  cameraAngle: [320, 1664], // cam_forceangle (clientscript 143)
  doors: [[61182, 3589, 3356, 0], [61181, 3590, 3356, 2]], // the escape doors the nobles leave by
  blink: 3808, // blood_teleport_spawn on every attacker as it appears
  // The nobles still in the courtyard run east out of the doors (761-774).
  fleeing: [[9685, 3578, 3359], [9686, 3579, 3357], [9689, 3580, 3358], [9707, 3582, 3359], [9690, 3584, 3359], [9709, 3584, 3358]],
  fleeTo: 3590,
  // [tick, id, x, y]: every attacker the recording adds, on its clock.
  attackers: [
    [0, 16141, 3573, 3353], [0, 16139, 3579, 3358], [0, 16142, 3574, 3362],
    [37, 16142, 3573, 3352], [53, 16143, 3582, 3358], [76, 16141, 3572, 3363], [103, 16143, 3582, 3358],
    [108, 16145, 3576, 3361], [136, 16139, 3578, 3359], [153, 16143, 3582, 3358], [159, 16143, 3582, 3358],
    [203, 16143, 3582, 3358], [232, 16147, 3576, 3357], [242, 16145, 3578, 3359], [253, 16143, 3582, 3358],
    [256, 16143, 3582, 3358], [261, 16142, 3578, 3356], [278, 16143, 3582, 3358], [283, 16144, 3573, 3354],
  ],
  bloodveld: 16143,
  // A bloodveld that reaches Ivan bursts on everything beside it: 33 on Ivan and 31 on a sentinel at 1051 (the
  // only burst recorded); the spread is those two.
  burst: [31, 33],
  burstAnim: 8651,
  // [tick, who, line]: the overhead lines (the escaping transcript, word for word); Ivan's also go to the chatbox.
  lines: [
    [3, "player", "Ivan! We need to get out of here!"], [6, "ivan", "Not like this... Not here! Not again!"],
    [9, "player", "Ivan!"], [12, "player", "Damn it!"],
    [104, "player", "Ivan! We can't stay here!"], [107, "ivan", "Okay... I can do this..."],
    [110, "ivan", "I'll try and teleport us out of here! Keep them off me!"],
    [204, "player", "What's happening, Ivan?!"], [207, "ivan", "I'm working on it, but I need more time!"],
    [254, "ivan", "Just a little longer! I'm almost there!"],
  ],
  castFrom: 111, // human_teleport_other_casting every 6 ticks, with failedspell_impact over him
  castEvery: 6,
  castAnim: 1818,
  castGfx: 85,
  doneAt: 302, // 1063: Ivan becomes _done; 1064 the priority cast, 1066 both teleport, 1068 the hideout
  lowLine: "I'm not looking so good here! I could use some food if you have any!",
  // 999 (36 of 90), 1051 and 1055 (23): below half. Live's exact threshold and repeat are not shown; once per 4 ticks
  // at most is the closest pair recorded.
  lowAt: 45,
  lowEvery: 4,
  shock: "You try to heal Ivan, but he's in shock and doesn't respond.", // 850, before he starts casting
  noFood: "You don't have anything suitable to heal Ivan with.",
  // Each Heal: "You heal Ivan." (spam) and a 15 heal splat on him, whatever the food: 1004, 1017, 1054, 1056 and 1057,
  // all with manta rays, the only food in that pack.
  healed: "You heal Ivan.",
  heal: 15,
  healSplat: 6,
  // The landing (1068): the fade back in two ticks later (1070), then "Are you okay, Ivan?" by itself (1072).
  landFade: 2,
  landTalk: 4,
};
const SCENE = "blood-moon-courtyard";

module.exports = function createHideoutDefense({ api, Scenes, stage, hideoutStage, speech, speechOver = () => {}, done, landed = () => {} }) {
  const { Animation, Graphic, Location, Priority, ChatType, World, Skill } = api.core;
  const runs = new Map();

  const sender = (player) => player.getPacketSender();
  const runOf = (player) => runs.get(player) ?? null;
  const sceneOf = (player) => { const scene = Scenes.get(player); return scene?.name === SCENE ? scene : null; };

  function cam(player, kind, ...args) {
    const out = sender(player);
    const tile = (x, y) => Scenes.tileFor(player, [x, y, 0]);
    if (kind === "move" || kind === "look") {
      const [x, y, height] = args, at = tile(x, y);
      out[kind === "move" ? "sendCameraMoveTo" : "sendCameraLookAt"](at.getX(), at.getY(), height, Scenes.CAMERA_RATES);
    } else if (kind === "moveFor") {
      const [x, y, height, cycles] = args, at = tile(x, y);
      out.sendCameraMoveTo(at.getX(), at.getY(), height, { cycles, easing: "linear", ignoreTerrain: true });
    } else if (kind === "lookFor") {
      const [x, y, height, cycles, heightRelative] = args, at = tile(x, y);
      out.sendCameraLookAt(at.getX(), at.getY(), height, { cycles, easing: "linear", heightRelative });
    } else if (kind === "arc") {
      const [cx, cy, x, y, height, cycles] = args, centre = tile(cx, cy), to = tile(x, y);
      out.sendCameraMoveArc(centre.getX(), centre.getY(), to.getX(), to.getY(), height, cycles, "linear", true);
    } else if (kind === "pitch") {
      const [pitch, cycles] = args;
      out.sendCameraRotateBy(pitch, 0, cycles, "linear");
    }
  }

  function walkPlayer(player, to, ticks) {
    const queue = player.getMovementQueue();
    const wasRunning = player.isRunningReturn?.() === true;
    player.setRunning?.(false);
    queue.setBlockMovement(false);
    Scenes.walk(player, [to[0], to[1], 0]);
    Scenes.later(sceneOf(player), ticks, () => {
      queue.reset().setBlockMovement(true);
      if (wasRunning) player.setRunning?.(true);
    });
  }

  // --- The speech ---

  /** "Alright... To Darkmeyer then." continued: fade out, then the courtyard. */
  function depart(player) {
    if (!player || stage(player) !== hideoutStage || sceneOf(player)) return false;
    Scenes.controls(player, true, true);
    Scenes.fade(player, true);
    Scenes.later(player, 2, () => arrive(player));
    return true;
  }

  function arrive(player) {
    if (stage(player) !== hideoutStage) return;
    const scene = Scenes.open(player, SCENE, [COURTYARD.bounds], {
      musicTrack: SPEECH.musicTrack, canTeleport: () => false, multi: true, process: tick, canAttack: canAttack,
    }, { instance: COURTYARD.instance, at: [SPEECH.arrive[0], SPEECH.arrive[1], 0], exit: COURTYARD.exit });
    Scenes.controls(player, true, true);
    const run = { phase: "speech", start: World.getProcessCycle(), crowd: [], captives: [] };
    runs.set(player, run);
    for (const doorway of DOORWAY) {
      // The copy's own wall or frame of that layer goes first: a loc_add_change replaces it, it does not sit beside it.
      const tile = Scenes.tileFor(scene, [doorway.x, doorway.y, 0]);
      const old = scene.area?.getTemplateObject?.(tile, doorway.type);
      if (old) api.core.ObjectManager.deregister(old, false);
      Scenes.loc(scene, doorway);
    }
    for (const [id, x, y, facing, turn] of CROWD) {
      const npc = Scenes.actor(scene, id, [x, y, 0], null, { direction: FACING[facing] });
      if (npc) run.crowd.push({ npc, turn });
    }
    run.captives = SPEECH.captives.map(([id, x, y]) => Scenes.actor(scene, id, [x, y, 0], null, { direction: EAST })).filter(Boolean);
    run.ivan = Scenes.actor(scene, SPEECH.ivan.id, [...SPEECH.ivan.at, 0], null, { direction: WEST });
    // t = 2 here: every later beat is its recorded tick less two.
    for (const [at, kind, ...args] of SHOTS) Scenes.later(scene, at - 2, () => cam(player, kind, ...args));
    Scenes.later(scene, 6, () => {
      Scenes.fade(player, false, 80);
      walkPlayer(player, SPEECH.walkTo, 20);
      if (run.ivan) Scenes.walk(run.ivan, [...SPEECH.ivan.to, 0]);
    });
    Scenes.later(scene, 3, () => trapped(scene, run));
    Scenes.later(scene, SPEECH.lowerniel.tick - 2, () => {
      const { id, at, anim, gfx } = SPEECH.lowerniel;
      run.lowerniel = Scenes.actor(scene, id, [...at, 0], null, { direction: EAST });
      run.lowerniel?.performAnimation(new Animation(anim, Priority.HIGH));
      run.lowerniel?.performGraphic(new Graphic(gfx));
    });
    Scenes.later(scene, SPEECH_AT - 2, () => {
      run.speaking = true;
      speech(player);
    });
  }

  function trapped(scene, run) {
    if (run.phase !== "speech") return;
    for (const npc of run.captives) npc.performGraphic(new Graphic(SPEECH.trapped));
    Scenes.later(scene, 3, () => trapped(scene, run));
  }

  /** A line of the speech is up: the camera cuts on four of them. */
  function speechLine(player, speaker, text) {
    const run = runOf(player);
    if (run?.phase !== "speech") return;
    const shot = LINE_SHOTS.find(([who, words]) => who === speaker && text?.startsWith(words));
    if (!shot) return;
    cam(player, "move", ...shot[2]);
    cam(player, "look", ...shot[3]);
  }

  /** The last line continued (755): the crowd turns to the player, the screen fades (758), the fight begins (761). */
  function speechEnded(player) {
    const scene = sceneOf(player), run = runOf(player);
    if (!scene || run?.phase !== "speech") return false;
    run.phase = "turning";
    Scenes.hold(player);
    for (const { npc, turn } of run.crowd) {
      if (turn !== null) Scenes.later(scene, turn - 755, () => Scenes.face(npc, SPEECH.turnTo));
    }
    Scenes.later(scene, 3, () => {
      Scenes.fade(player, true, 80);
      speechOver(player);
    });
    Scenes.later(scene, 6, () => fight(player));
    return true;
  }

  // --- The fight ---

  function fight(player) {
    const scene = sceneOf(player), run = runOf(player);
    if (!scene || !run) return;
    player.getDialogueManager().reset?.();
    sender(player).sendInterfaceRemoval?.();
    Scenes.swap(scene, COURTYARD.instance, [FIGHT.at[0], FIGHT.at[1], 0]);
    scene.rules.musicTrack = FIGHT.musicTrack;
    Object.assign(run, { phase: "fight", start: World.getProcessCycle(), next: 0, enemies: new Set(), lastLow: -99 });
    run.ivan = Scenes.actor(scene, FIGHT.ivan.id, [...FIGHT.ivan.at, 0], [FIGHT.ivan.at[0] - 1, FIGHT.ivan.at[1]]);
    if (!run.ivan) { abandon(player, "Ivan could not be reached in the castle courtyard. Talk to him in the hideout to try again."); return; }
    run.ivan.setScriptedMovement?.(true);
    run.ivan.setMultiCombat?.(true);
    for (const [id, x, y, face] of FIGHT.doors) Scenes.loc(scene, { id, x, y, face });
    for (const [id, x, y] of FIGHT.fleeing) {
      const npc = Scenes.actor(scene, id, [x, y, 0], [x + 1, y]);
      if (!npc) continue;
      Scenes.walk(npc, [FIGHT.fleeTo, y, 0]);
      Scenes.later(scene, FIGHT.fleeTo - x + 2, () => Scenes.removeActor(scene, npc));
    }
    sender(player).sendCameraReset();
    sender(player).sendClientScript?.(143, ...FIGHT.cameraAngle);
    Scenes.controls(player, false);
    Scenes.fade(player, false);
  }

  function spawnAttacker(player, scene, run, [, id, x, y]) {
    const npc = Scenes.actor(scene, id, [x, y, 0], FIGHT.ivan.at);
    if (!npc) return;
    npc.setMultiCombat?.(true);
    npc.performGraphic(new Graphic(FIGHT.blink));
    run.enemies.add(npc);
    if (id === FIGHT.bloodveld) {
      npc.performAnimation(new Animation(FIGHT.burstAnim));
      // The bloodveld does not fight: it heads straight for Ivan (along y 3358 in every recorded run).
      npc.setScriptedMovement?.(true);
      Scenes.walk(npc, [FIGHT.ivan.at[0] + 1, FIGHT.ivan.at[1], 0]);
    } else {
      npc.getCombat().attack(run.ivan);
    }
  }

  function say(player, run, who, text) {
    if (who === "player") { player.forceChat(text); return; }
    run.ivan?.forceChat(text);
    sender(player).sendTypedMessage?.(ChatType.NPC_SAY, text, "Ivan Strom");
  }

  /** The scene's own tick (the area's process, once a tick for the owner). */
  function tick(mobile) {
    const run = runOf(mobile);
    if (!run || !mobile?.isPlayer?.()) return;
    // The scene holds the player and only the speech's last line goes on, so it opens again whenever something closes it.
    if (run.phase === "speech" && run.speaking && !mobile.getDialogueManager().isActive()) speech(mobile);
    if (run.phase !== "fight") return;
    const player = mobile, scene = sceneOf(player);
    if (!scene) return;
    const t = World.getProcessCycle() - run.start;
    if (t === run.lastTick) return;
    run.lastTick = t;
    if (!run.ivan?.isRegistered?.() || run.ivan.getHitpoints() <= 0) {
      // Not recorded: the fight starts over from the hideout, as the old shortcut did.
      abandon(player, "Ivan falls before he can finish the spell. Talk to him in the hideout to try again.");
      return;
    }
    while (run.next < FIGHT.attackers.length && FIGHT.attackers[run.next][0] <= t) spawnAttacker(player, scene, run, FIGHT.attackers[run.next++]);
    for (const [at, who, text] of FIGHT.lines) if (at === t) say(player, run, who, text);
    if (t >= FIGHT.castFrom && t < FIGHT.doneAt && (t - FIGHT.castFrom) % FIGHT.castEvery === 0) {
      run.ivan.performAnimation(new Animation(FIGHT.castAnim));
      run.ivan.performGraphic(new Graphic(FIGHT.castGfx, 60, 178));
    }
    for (const npc of [...run.enemies]) {
      if (!npc.isRegistered?.() || npc.getHitpoints() <= 0) { run.enemies.delete(npc); continue; }
      if (npc.getId() === FIGHT.bloodveld && chebyshev(npc, run.ivan) <= 1) burst(player, scene, run, npc);
      else if (npc.getId() !== FIGHT.bloodveld && !npc.getCombat().getTarget?.()) npc.getCombat().attack(run.ivan);
    }
    if (run.ivan.getHitpoints() < FIGHT.lowAt && t - run.lastLow >= FIGHT.lowEvery) {
      run.lastLow = t;
      say(player, run, "ivan", FIGHT.lowLine);
    }
    if (t === FIGHT.doneAt) finishCasting(player, scene, run);
  }

  function burst(player, scene, run, bloodveld) {
    run.enemies.delete(bloodveld);
    bloodveld.performAnimation(new Animation(FIGHT.burstAnim));
    const [low, high] = FIGHT.burst;
    const near = [run.ivan, player, ...run.enemies].filter((target) => target && chebyshev(target, bloodveld) <= 1);
    for (const target of near) {
      const damage = low + Math.floor(Math.random() * (high - low + 1));
      target.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(damage, api.core.HitMask.RED).setSource(bloodveld)]);
    }
    Scenes.later(scene, 1, () => Scenes.removeActor(scene, bloodveld));
  }

  /** 1063-1068: Ivan's spell takes, both teleport, and they land in the hideout. */
  function finishCasting(player, scene, run) {
    run.phase = "escaping";
    for (const npc of run.enemies) npc.getCombat().reset?.();
    run.ivan.setNpcTransformationId?.(FIGHT.ivan.done);
    Scenes.controls(player, true, true);
    Scenes.later(scene, 1, () => {
      run.ivan.performAnimation(new Animation(14426, Priority.HIGH)); // human_teleport_other_casting_priority
      run.ivan.performGraphic(new Graphic(343)); // teleport_other_casting
    });
    Scenes.later(scene, 3, () => {
      for (const mobile of [player, run.ivan]) {
        mobile.performAnimation(new Animation(14425, Priority.HIGH)); // human_teleport_other_impact_priority
        mobile.performGraphic(new Graphic(342, 0, 92)); // teleport_other_impact
      }
      Scenes.fade(player, true);
    });
    Scenes.later(scene, 5, () => {
      runs.delete(player);
      Scenes.end(player, false);
      player.moveTo(new Location(...COURTYARD.exit));
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION); // rsprox 4288 t1068
      done(player);
    });
    // On the player's own clock, which outlives the scene (and skips a player who has logged out).
    Scenes.later(player, 5 + FIGHT.landFade, () => Scenes.fade(player, false));
    Scenes.later(player, 5 + FIGHT.landTalk, () => landed(player));
  }

  function abandon(player, message) {
    runs.delete(player);
    if (sceneOf(player)) Scenes.end(player, false);
    player.moveTo(new Location(...COURTYARD.exit));
    player.sendMessage(message);
  }

  /** Ivan's "Heal": food from the pack once he has started casting, as 1017 and 1054-1057 show. */
  function healIvan(player, npc) {
    const run = runOf(player);
    if (!run || run.ivan !== npc) return false;
    const t = World.getProcessCycle() - run.start;
    if (run.phase !== "fight" || t < FIGHT.castFrom) { player.sendMessage(FIGHT.shock); return true; }
    const food = findFood(player);
    if (!food) { player.sendMessage(FIGHT.noFood); return true; }
    player.getInventory().deleteNumber(food.id, 1);
    player.performAnimation(new Animation(829)); // human_eat (on Ivan in the recording)
    npc.performAnimation(new Animation(829));
    npc.setHitpoints(Math.min(npc.getHitpoints() + FIGHT.heal, npc.getDefinition?.()?.getHitpoints?.() ?? 90));
    npc.showHitsplat?.(FIGHT.heal, { mine: FIGHT.healSplat, others: FIGHT.healSplat });
    sender(player).sendTypedMessage?.(ChatType.SPAM, FIGHT.healed);
    return true;
  }

  /** The first food in the pack (data/food.json); what it would heal the player does not matter here. */
  function findFood(player) {
    const { foodBite } = require("../../items/Food.plugin.js");
    for (const item of player.getInventory().getItems?.() ?? []) {
      const id = item?.getId?.() ?? -1;
      if (id > 0 && foodBite(id)) return { id };
    }
    return null;
  }

  function canAttack(attacker, target) {
    const run = runOf(attacker?.isPlayer?.() ? attacker : attacker?.__questSceneOwner);
    if (!run) return null;
    // Ivan is the attackers' target (his 90 HP fall to 36 by 999 and 23 by 1051) and nobody else's; he fights no one.
    if (target === run.ivan) return run.phase === "fight" && run.enemies.has(attacker) ? true : false;
    if (attacker === run.ivan) return false;
    return run.phase === "fight" ? null : false;
  }

  function chebyshev(left, right) {
    const a = left.getLocation(), b = right.getLocation();
    return Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
  }

  function onPlayerLogout({ player }) {
    runs.delete(player);
  }

  /**
   * A save left in the real courtyard before the trip played in a copy (the old shortcut fought there): back to the
   * hideout, where an interrupted trip starts over with Ivan.
   */
  function repairStranded({ player }) {
    if (!player || stage(player) !== hideoutStage || sceneOf(player)) return;
    const at = player.getLocation?.();
    const [minX, maxX, minY, maxY, z] = COURTYARD.bounds;
    if (!at || at.getZ() !== z || at.getX() < minX || at.getX() > maxX || at.getY() < minY || at.getY() > maxY) return;
    player.moveTo(new Location(...COURTYARD.exit));
  }

  api.onPlayerLogout(onPlayerLogout);
  api.onPlayerLogin(repairStranded);
  api.onNpcInteraction("Ivan Strom", {
    Heal: (event) => {
      if (!healIvan(event?.player, event?.npc)) return false;
      event.handled = true;
      return true;
    },
  });
  return { depart, speechLine, speechEnded, healIvan, sceneOf, runs, FIGHT, SPEECH, COURTYARD, tick };
};
