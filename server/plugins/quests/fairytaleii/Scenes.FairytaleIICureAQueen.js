/**
 * Fairytale II's scenes, timed as live plays them (rsprox capture FairyTale2, rev 242.1; ticks are
 * that recording's). Each runs on its own timer keyed to a per-player state object, so a click
 * meanwhile cannot leave it half done, and logout/death end it cleanly.
 *
 * - Fairy Nuff's ransacked grotto: the camera sweep on first entry (283-306).
 * - The Fairy Godfather's pickpocket: the success box and jingle (1603), and the failure, where Fat
 *   Rocco knocks the player out and they wake somewhere outside Zanaris (e4097f31 t4680-4699, t4839-4858).
 * - Fairy Nuff's spell of awakening with the secateurs (1882).
 * - The magic essence poured on the sleeping Queen, who wakes four ticks later (2415-2419).
 * - The star flowers of the cosmic entity's plane, which sprout, bloom and wither (1966-2098).
 */
module.exports = function createFairytaleIIScenes(api, talks) {
  const {
    Animation, CacheDefinitions, Graphic, Location, PathFinder, PlayerDialogue, Sound, Sounds,
    StatementDialogue, Task, TaskManager,
  } = api.core;

  const seq = (name, fallback) => CacheDefinitions.getSeqId?.(name) ?? fallback;
  const spot = (name, fallback) => CacheDefinitions.getSpotanimId?.(name) ?? fallback;
  const synth = (player, id) => Sounds.sendSound(player, new Sound(id, 1, 0, 1));
  const area = (player, id, tile, delay = 0, radius = 10) =>
    player.getPacketSender().sendAreaSound(id, tile.x, tile.y, tile.z ?? 0, 1, delay, radius);

  const BUSY_VARBIT = 12393, BANK_INTERFACE = 12;
  /** Player -> the scene that holds them: { serial, generation, onCut, walking }. */
  const held = new Map();

  function setBusy(player, scene, on) {
    const sender = player.getPacketSender();
    if (on) {
      scene.busyShown = true;
      sender.sendVarbit(BUSY_VARBIT, 1);
      return;
    }
    if (!scene.busyShown) return;
    scene.busyShown = false;
    function release() {
      if (sender.isBusyModal() || player.getInterfaceId() === BANK_INTERFACE || sender.isSubInterfaceOpen(BANK_INTERFACE) || held.has(player)) return;
      // Ordinary spells do not clear busy on landing. Wait until the teleport gives the player back.
      if (player.isTeleportingReturn() && player.isRegistered()) {
        TaskManager.submit(new api.core.CountdownTask(scene, 1, release));
      } else if (!player.isTeleportingReturn() && sender.getVarbit(BUSY_VARBIT)) sender.sendVarbit(BUSY_VARBIT, 0);
    }
    release();
  }

  /** Holds the player still for a scene; `onCut(logout)` puts right what the scene has changed when something ends it early. */
  function hold(player, onCut) {
    const queue = player.getMovementQueue();
    queue.reset().setBlockMovement(true);
    const scene = { serial: player.getTeleportSerial(), generation: queue.getBlockMovementGeneration(), onCut };
    held.set(player, scene);
    return scene;
  }

  /** Gives the player back, unless a death, a teleport or another hold has them now: each lets go of them itself. */
  function letGo(player, scene, { busy = false } = {}) {
    if (held.get(player) === scene) held.delete(player);
    TaskManager.cancelTasks(scene);
    const queue = player.getMovementQueue();
    queue.clearHeldStep();
    queue.setScriptedRun(false);
    if (queue.getBlockMovementGeneration() === scene.generation && !player.isFinishingDeath?.() && !player.isTeleportingReturn?.()) {
      queue.setBlockMovement(false);
    }
    if (!busy) setBusy(player, scene, false);
  }

  /** Ends the player's scene where it is: they died, logged out, teleported or were moved. */
  function cut(player, logout = false) {
    const scene = held.get(player);
    if (!scene) return;
    letGo(player, scene);
    scene.onCut?.(logout);
  }

  /** Runs `steps` ([tick, fn] after the start) while the scene has its player; `busy` (12393) goes on with the first tick. */
  function timeline(player, scene, steps, onDone) {
    let tick = 0;
    const last = Math.max(...steps.map(([at]) => at));
    TaskManager.submit(new (class extends Task {
      execute() {
        if (held.get(player) !== scene) return this.stop();
        if (talks.gone(player) || player.getTeleportSerial() !== scene.serial) {
          this.stop();
          return cut(player);
        }
        if (++tick === 1) setBusy(player, scene, true);
        for (const [at, fn] of steps) if (at === tick) fn();
        if (tick >= last) {
          this.stop();
          onDone?.();
        }
      }
    })(1, scene));
  }

  // ==========================================================================
  // Fairy Nuff's grotto
  // ==========================================================================

  const PAN_HEIGHT = 300;
  const PAN_RATES = { rate: 4, rate2: 10 };
  /** The camera's spot (287) and where it looks, every two ticks from 289 to 303. */
  const PAN_CAMERA = [2386, 4471];
  const PAN_LOOKS = [
    [2387, 4474, 25], [2384, 4474, 75], [2384, 4472, 150], [2384, 4471, 200],
    [2384, 4470, 200], [2385, 4470, 200], [2388, 4470, 200], [2389, 4471, 75],
  ];
  /** The camera moves four ticks after the step in (283 -> 287; 31ae2e18 t9721 -> t9725), and resets 23 after it (306; t9744). */
  const PAN_START = 4;
  const PAN_END = 23;
  const SCARED = 597; // chatscared2, the player's line at 306
  /**
   * From the way up to the grotto the player is walked in, a tile a tick, and run over the last two (t9714 at 2391,4465 to
   * t9721 at 2387,4471): the tiles they are walked to, from either side of the way.
   */
  const WAY_IN = [[2391, 4466], [2391, 4467], [2390, 4467], [2389, 4467], [2389, 4468], [2388, 4469]];
  const RUN_IN = [[2388, 4470], [2387, 4471]];

  /** Walks the player in; the room's own zone starts the sweep as they step in. */
  function walkIn(player) {
    if (held.has(player)) return;
    const scene = hold(player);
    scene.walking = true;
    const queue = player.getMovementQueue();
    const steps = WAY_IN.map(([x, y], index) => [index + 1, () => {
      const at = player.getLocation();
      queue.stepWhileHeld(Math.sign(x - at.getX()), Math.sign(y - at.getY()));
    }]);
    steps.push([WAY_IN.length + 1, () => {
      // A run is not a held step: the hold is off for it, and the scene still has their clicks.
      queue.setBlockMovement(false).setScriptedRun(true);
      scene.generation = queue.getBlockMovementGeneration();
      for (const [x, y] of RUN_IN) queue.addSteps(new Location(x, y, 0));
    }]);
    // Two ticks on with no step in: something is in the way. Ours: they are let go, and the way in starts it again.
    steps.push([WAY_IN.length + 3, () => cut(player)]);
    timeline(player, scene, steps);
  }

  /** Holds the player on their step into the grotto and sweeps the camera round the wreckage. */
  function startRoomPan(player, onDone) {
    const walking = held.get(player);
    if (walking && !walking.walking) return;
    if (walking) letGo(player, walking, { busy: true });
    // Clicks during the sweep do not move the player (288).
    const sender = player.getPacketSender();
    const scene = hold(player, (logout) => {
      if (!logout) sender.sendCameraReset();
    });
    scene.busyShown = walking?.busyShown;
    const steps = [[PAN_START, () => sender.sendCameraMoveTo(...PAN_CAMERA, PAN_HEIGHT, PAN_RATES)]];
    PAN_LOOKS.forEach(([x, y, height], index) =>
      steps.push([PAN_START + 2 * (index + 1), () => sender.sendCameraLookAt(x, y, height, PAN_RATES)]));
    steps.push([PAN_END, () => {
      letGo(player, scene, { busy: true });
      sender.sendCameraReset();
      onDone(player);
      // Busy until the line closes (t9750). A chat or a window something else has opened meanwhile is left alone.
      if (!talks.idle(player, scene.serial)) return setBusy(player, scene, false);
      talks.showBox(player, new PlayerDialogue(0,
        "Wow! Somebody has trashed this cave! And what's happened to Fairy Nuff and the Fairy Queen?", SCARED),
      () => setBusy(player, scene, false));
    }]);
    timeline(player, scene, steps);
  }

  // ==========================================================================
  // The Godfather's pocket
  // ==========================================================================

  const PICKPOCKET_SEQ = () => seq("human_pickpocket", 881);
  const BEATEN_SEQ = 415; // human_staff_block, for a player whose weapon has no block of its own
  const SYNTH_PICK = 2581;
  const SYNTH_CUDGEL = 1842;
  const STEALING_JINGLE = 204; // "pickpocket fairy godfather" (1603)
  const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
  const FADE_OVERLAY = 174;
  const FADE_SCRIPT = 948;
  /** Where each recorded failure woke the player (1227, 1379, 1499); the Wiki only says outside Zanaris. */
  const WAKE_TILES = [[3186, 3211, 0], [3139, 3260, 0], [3139, 3228, 0]];
  const ROCCO_NPC_IDS = new Set([5839, 5852]); // fairy_henchman2 and its multinpc

  function fade(player, out) {
    player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, {
      postScripts: [{ scriptId: FADE_SCRIPT, args: out ? [0, 255, 0, 0, 50] : [0, 0, 0, 255, 50] }],
    });
  }

  /** The reach: the attempt line, the pickpocket animation and sound (1216, 1603). */
  function reach(player, godfather) {
    player.sendMessage("You attempt to pickpocket the Fairy Godfather.");
    player.performAnimation(new Animation(PICKPOCKET_SEQ()));
    if (godfather) player.setPositionToFace(godfather.getLocation());
    synth(player, SYNTH_PICK);
  }

  /** Success: the secateurs box and the "Stealing from the Godfather" jingle on the same tick (1603). */
  function stealJingle(player) {
    player.getPacketSender().sendJingle(STEALING_JINGLE);
  }

  /** Ticks after the attempt (e4097f31 t4680 and t4839). */
  const LESSON = { turn: 2, shout: 3, firstLook: 5, lookEvery: 2, lastLook: 15 };
  /** Ticks after the blow, which waits for Rocco to come over: t4687 -> t4694 and t4696; t4846 -> t4853 and t4855. */
  const BLOW = { move: 7, wake: 9 };
  /** Rocco stops two tiles away: he was on the Godfather's far side both times. */
  const ROCCO_REACH = 2;

  function nearbyRocco(godfather) {
    const at = godfather?.getLocation?.();
    if (!at) return null;
    for (const npc of api.core.World.getNpcs()) {
      if (!npc || !ROCCO_NPC_IDS.has(npc.getId())) continue;
      if (npc.getLocation().getDistance?.(at) <= 6) return npc;
    }
    return null;
  }

  const near = (npc, player) => npc.getLocation().getDistance(player.getLocation()) <= ROCCO_REACH;

  /**
   * Failure, on the tick of the reach: "You fail to pick the Fairy Godfather's pocket.", then "Rocco, teach-a thees thief a
   * lesson!" over the Godfather, and Rocco walks over. We infer a check every other tick: the blow came seven
   * ticks after both attempts of e4097f31, with Rocco there after two steps and after three, and five after the first of
   * FairyTale2's. The screen fades, the player is moved outside Zanaris and wakes as it fades back; the fade closes with the
   * wake-up box.
   */
  function knockOut(player, godfather) {
    if (held.has(player)) return;
    const sender = player.getPacketSender();
    let faded = false;
    const scene = hold(player, () => {
      if (faded) sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID);
    });
    player.sendMessage("You fail to pick the Fairy Godfather's pocket.");
    const rocco = nearbyRocco(godfather);
    const [x, y, z] = WAKE_TILES[Math.floor(Math.random() * WAKE_TILES.length)];
    const blow = () => {
      rocco?.setPositionToFace(player.getLocation());
      player.sendMessage("You're beaten unconscious.");
      const block = player.getBlockAnim();
      player.performAnimation(new Animation(block >= 0 ? block : BEATEN_SEQ));
      synth(player, SYNTH_CUDGEL);
      fade(player, true);
      faded = true;
      timeline(player, scene, [
        [BLOW.move, () => {
          player.moveTo(new Location(x, y, z));
          scene.serial = player.getTeleportSerial();
        }],
        [BLOW.wake, () => {
          letGo(player, scene, { busy: true });
          fade(player, false);
          // Busy and the fade both go with the box (t4699), however that goes.
          const awake = () => {
            setBusy(player, scene, false);
            sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID);
          };
          if (talks.idle(player, scene.serial)) talks.showBox(player, new StatementDialogue(0, "You slowly wake up in an unknown place."), awake);
          else awake();
        }],
      ]);
    };
    let tick = 0;
    TaskManager.submit(new (class extends Task {
      execute() {
        if (held.get(player) !== scene) return this.stop();
        if (talks.gone(player) || player.getTeleportSerial() !== scene.serial) {
          this.stop();
          return cut(player);
        }
        tick++;
        if (tick === 1) setBusy(player, scene, true);
        if (tick === LESSON.turn) godfather?.setPositionToFace(player.getLocation());
        if (tick === LESSON.shout) godfather?.forceChat("Rocco, teach-a thees thief a lesson!");
        if (tick > LESSON.shout && rocco) {
          const queue = rocco.getMovementQueue();
          if (near(rocco, player)) queue.reset();
          else if (queue.size() === 0) PathFinder.calculateWalkRoute(rocco, player.getLocation().getX(), player.getLocation().getY());
        }
        if (tick < LESSON.firstLook || (tick - LESSON.firstLook) % LESSON.lookEvery !== 0) return;
        // Ours: with no Rocco about, or none who can get there, the blow comes anyway.
        if (rocco && !near(rocco, player) && tick < LESSON.lastLook) return;
        this.stop();
        blow();
      }
    })(1, scene));
  }

  // ==========================================================================
  // Fairy Nuff's spell and the Queen's awakening
  // ==========================================================================

  /** Nuff casts with the secateurs as their box closes (1882): spotanim 568 at height 40, seq 4328, synth 1097. */
  function nuffEnchant(player, nuff) {
    nuff?.performAnimation?.(new Animation(seq("fairy2_secateur_enchant", 4328)));
    nuff?.performGraphic?.(new Graphic(spot("fairy_flower_enchant", 568), 40));
    synth(player, 1097);
  }

  const POUR_SEQ = () => seq("human_fairy2_kneel_and_pour", 4316);
  const QUEEN_WAKE_SEQ = () => seq("fairy2_queenwake", 4317);
  const AWAKENS_JINGLE = 205; // "fairyqueen awakens" (2415)
  /** The Queen stands up four ticks after the potion (2415 -> 2419). */
  const WAKE_TICKS = 4;
  const pours = new Map();

  /** Runs `steps` ([tick, fn] after the start) on one task keyed to `state`. */
  function schedule(state, steps, onDone) {
    let tick = 0;
    const last = Math.max(...steps.map(([at]) => at));
    TaskManager.submit(new (class extends Task {
      execute() {
        tick++;
        for (const [at, fn] of steps) if (at === tick) fn();
        if (tick >= last) {
          this.stop();
          onDone?.();
        }
      }
    })(1, state));
  }

  /** The player kneels and pours; the sleeping Queen's loc plays her waking (2415), then `onAwake`. */
  function pourPotion(player, bed, onAwake) {
    if (pours.has(player)) return;
    const state = { onAwake };
    pours.set(player, state);
    player.performAnimation(new Animation(POUR_SEQ()));
    if (bed) {
      player.setPositionToFace(bed.getLocation());
      player.getPacketSender().sendObjectAnimation(bed, new Animation(QUEEN_WAKE_SEQ()));
    }
    player.getPacketSender().sendJingle(AWAKENS_JINGLE);
    schedule(state, [[WAKE_TICKS, () => {
      pours.delete(player);
      onAwake(player);
    }]]);
  }

  /** A pour cut short (logout, death) still wakes the Queen: the dose is already spent. */
  function endPour(player) {
    const state = pours.get(player);
    if (!state) return;
    pours.delete(player);
    TaskManager.cancelTasks(state);
    state.onAwake(player);
  }

  // ==========================================================================
  // Star flowers
  // ==========================================================================

  const SEED_NPC = () => CacheDefinitions.getNpcId?.("fairy2_starflower_seed") ?? 1856;
  const BLOOM_NPC = () => CacheDefinitions.getNpcId?.("fairy2_starflower_fullgrown") ?? 1857;
  const GROW_SEQ = () => seq("fairy2_starflower_grow", 4312);
  const DIE_SEQ = () => seq("fairy2_starflower_die", 4313);
  const PICK_SEQ = () => seq("human_pickuptable", 832);
  const SYNTH_GROW = 2874; // area, delay 255, range 10
  const SYNTH_DIE = 2873; // area, range 10
  /** A shoot blooms 58 ticks after it sprouts (2012 -> 2070, 2020 -> 2078, 2038 -> 2096). */
  const GROW_TICKS = 58;
  /**
   * The first shoot sprouts this long after arriving. The capture's sprouted 46 ticks in (1966 ->
   * 2012) and bloomed at 104 (62 s); the Wiki says they "start to bloom within a minute of arriving",
   * so the first bloom is at 100 ticks (42 + 58).
   */
  const FIRST_SPROUT_TICKS = 42;
  /** Ours: a new shoot every four ticks (the capture's average: 18 in view over 77 ticks), at most eight. */
  const SPROUT_EVERY = 4;
  const MAX_FLOWERS = 8;
  /** Ours: a bloom nobody picks withers this long after blooming (the capture's lasted 20+ ticks unpicked). */
  const BLOOM_TICKS = 100;
  /** A withering or picked bloom leaves six ticks later (2076 -> 2082). */
  const WITHER_TICKS = 6;
  /** Ours: shoots sprout on a free tile within this many tiles of the player. */
  const SPROUT_RADIUS = 6;
  const fields = new Map();

  /** Starts (or keeps) the player's field; `inField(tile)` bounds where shoots may sprout. */
  function enterField(player, inField) {
    if (fields.has(player)) return;
    const state = { flowers: new Set(), inField, tick: 0 };
    fields.set(player, state);
    // The arrival tick counts as the first (1966 -> 2012 is 46 ticks to the shoot).
    const task = new (class extends Task {
      execute() { growField(player, state); }
    })(1, state, true);
    TaskManager.submit(task);
  }

  function growField(player, state) {
    if (!player.isRegistered?.() || !state.inField(player.getLocation())) {
      leaveField(player);
      return;
    }
    state.tick++;
    for (const flower of [...state.flowers]) ageFlower(player, state, flower);
    if (state.tick < FIRST_SPROUT_TICKS || (state.tick - FIRST_SPROUT_TICKS) % SPROUT_EVERY !== 0) return;
    if (state.flowers.size >= MAX_FLOWERS) return;
    const tile = freeTile(player, state);
    if (tile) sprout(player, state, tile);
  }

  function freeTile(player, state) {
    const at = player.getLocation();
    const taken = new Set([...state.flowers].map((flower) => `${flower.tile.x},${flower.tile.y}`));
    for (let tries = 0; tries < 12; tries++) {
      const x = at.getX() + Math.floor(Math.random() * (2 * SPROUT_RADIUS + 1)) - SPROUT_RADIUS;
      const y = at.getY() + Math.floor(Math.random() * (2 * SPROUT_RADIUS + 1)) - SPROUT_RADIUS;
      const tile = new Location(x, y, at.getZ());
      if (taken.has(`${x},${y}`) || (x === at.getX() && y === at.getY()) || !state.inField(tile)) continue;
      if (api.core.RegionManager?.blocked?.(tile, player.getPrivateArea?.() ?? null)) continue;
      return { x, y, z: at.getZ() };
    }
    return null;
  }

  /** A shoot: the grow animation and its area sound (2012). */
  function sprout(player, state, tile) {
    const npc = api.spawnNpc({ id: SEED_NPC(), x: tile.x, y: tile.y, z: tile.z, wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return;
    npc.getMovementQueue?.()?.setBlockMovement?.(true);
    npc.performAnimation(new Animation(GROW_SEQ()));
    area(player, SYNTH_GROW, tile, 255);
    state.flowers.add({ npc, tile, age: 0, bloomed: false, withering: -1 });
  }

  function ageFlower(player, state, flower) {
    flower.age++;
    if (flower.withering >= 0) {
      if (++flower.withering >= WITHER_TICKS) removeFlower(state, flower);
      return;
    }
    if (!flower.bloomed && flower.age >= GROW_TICKS) {
      // The shoot turns into the bloom in place (2070), now with its Pick option.
      flower.bloomed = true;
      flower.npc.setNpcTransformationId(BLOOM_NPC());
    } else if (flower.bloomed && flower.age >= GROW_TICKS + BLOOM_TICKS) {
      wither(player, flower);
    }
  }

  function wither(player, flower) {
    flower.withering = 0;
    flower.npc.performAnimation(new Animation(DIE_SEQ()));
    area(player, SYNTH_DIE, flower.tile);
  }

  function removeFlower(state, flower) {
    state.flowers.delete(flower);
    api.removeNpc(flower.npc);
  }

  /** The bloom behind `npc`, if it is one of the player's and still pickable. */
  function bloomOf(player, npc) {
    const state = fields.get(player);
    if (!state) return null;
    for (const flower of state.flowers) {
      if (flower.npc === npc) return flower.bloomed && flower.withering < 0 ? flower : null;
    }
    return null;
  }

  /** Picking (2076): the player's pick-up animation and sound, and the bloom withers and goes. */
  function pickFlower(player, npc) {
    const flower = bloomOf(player, npc);
    if (!flower) return false;
    player.performAnimation(new Animation(PICK_SEQ()));
    synth(player, SYNTH_PICK);
    wither(player, flower);
    return true;
  }

  function leaveField(player) {
    const state = fields.get(player);
    if (!state) return;
    fields.delete(player);
    TaskManager.cancelTasks(state);
    for (const flower of state.flowers) api.removeNpc(flower.npc);
    state.flowers.clear();
  }

  /** Logout or death: every scene ends and the player's flowers go. */
  function endAll(player, logout = false) {
    cut(player, logout);
    endPour(player);
    leaveField(player);
  }

  return {
    walkIn, startRoomPan, isHeld: (player) => held.has(player),
    reach, stealJingle, knockOut,
    nuffEnchant, pourPotion, isPouring: (player) => pours.has(player),
    enterField, leaveField, pickFlower, bloomOf, hasField: (player) => fields.has(player),
    endAll,
    constants: { GROW_TICKS, FIRST_SPROUT_TICKS, WITHER_TICKS, WAKE_TICKS, PAN_END, WAKE_TILES },
  };
};
