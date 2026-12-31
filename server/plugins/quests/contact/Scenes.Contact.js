/**
 * Contact!'s three cut scenes and the Giant Scarab fight, as RSProx capture 106029 (rev 242, ticks 936-2946)
 * plays them. Each plays in a copy of the map (rebuild_region), with its actors and locs in source
 * coordinates; the words are the transcript's, and each part starts on the line live starts it on.
 *
 * 1. The bridge (951-1004): continuing "Indeed. Earlier today..." fades out; two ticks later the copy of
 *    chunk 402,342 opens with the Menaphite archers, Coenus, the High Priest and two priests, the barricade,
 *    and The Gates of Menaphos. "Fire!" starts four volleys two ticks apart; eight ticks after it contact is
 *    20 and the screen fades out, two ticks later the player is back where they stood, the fade in three
 *    after that and the High Priest's "after the cutscene" talk two after that.
 * 2. Osman sneaks in (2085-2131): continuing "Fair enough." fades out, the copy of chunk 408,344 opens with
 *    Jex and Osman. Continuing Jex's "Huh?" sends Jex north and east to Osman, who knocks him out and slips
 *    down the trapdoor; contact is 90 nineteen ticks after the continue, the player stands outside the
 *    gates seven ticks later, yawns and says "Osman's been gone for hours...".
 * 3. Beneath Sophanem (2400-2456): climbing down the chasm ladder at contact 90 dims the screen; the copy
 *    of chunk 280,536 opens with Osman and Maisa. "Hang on..." and "Get out of here..." shake the camera;
 *    continuing the latter starts the collapse: Maisa runs, swarms gather into the scarab, Osman strikes
 *    it and fades away, and the player, moved east, says "Osman!" and "Uh oh...". Continuing that sets
 *    contact 100 and the scarab (798) becomes the Giant Scarab (797); the cut scene ends the next tick.
 *
 * The fight stays in that copy: a Scarab Mage (799) thirty ticks after the cut scene, a Locust rider
 * archer (801) thirty after that, then the Wiki's lancer (800), each setting its got_ varbit. The boss's
 * death takes its summons with it; its Keris drops at its centre tile, swarms scatter, and Osman fades in
 * beside the player and talks. "Osman leaves the cavern." dims the screen and he is gone three ticks later.
 *
 * Ours (no capture): the lancer's tile and the summon cycle after the third (the Wiki: they keep coming),
 * and coming back down at contact 100 straight into the fight copy without the cut scene.
 */
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const { gone } = require("../../world/ScopedTalks");
const { sceneLayers } = require("../../world/AtmosphereOverlay");
const CameraShake = require("../../interface/CameraShake.plugin");

const EXIT_ATTRIBUTE = "contact:scene-exit";
const AREA_SOUND_VOLUME_VARP = 872; // option_areasounds

const BRIDGE = {
  name: "contact-bridge",
  instance: { sourceChunk: [402, 342], size: 13 },
  bounds: [[3216, 3319, 2736, 2839, 0]],
  at: [3266, 2784, 0],
  music: 727, // The Gates of Menaphos
  camera: { move: [3278, 2786, 480], look: [3261, 2783, 320] },
  fireCamera: { move: [3276, 2785, 480], look: [3261, 2784, 320], rates: { rate: 2, rate2: 10 }, lookRates: { rate: 1, rate2: 10 } },
  archers: [
    [11639, 3264, 2784], [11640, 3264, 2785], [11639, 3267, 2784],
    [11640, 3267, 2785], [11641, 3267, 2786], [11640, 3267, 2783],
  ],
  volley: [[3267, 2784], [3267, 2785], [3267, 2786], [3267, 2783]],
  coenus: [11576, 3269, 2784],
  priest: [11604, 3279, 2784],
  priests: [[11606, 3281, 2784], [11606, 3281, 2785]],
  barricade: { id: 44049, x: 3265, y: 2784, type: 10, face: 3 },
  markers: [[3279, 2786], [3280, 2782], [3280, 2787]],
};

const SPY = {
  name: "contact-spy",
  instance: { sourceChunk: [408, 344], size: [12, 13] },
  bounds: [[3264, 3359, 2752, 2855, 0]],
  at: [3308, 2802, 0],
  exit: [3288, 2818, 0],
  music: 728, // The Spymaster
  camera: { move: [3297, 2799, 500], look: [3314, 2799, 340] },
  osman: [11565, 3310, 2804],
  jex: [11562, 3312, 2799],
  locs: [
    { id: 44032, x: 3308, y: 2803, type: 10, face: 1 },
    { id: 44044, x: 3315, y: 2797, type: 10, face: 0 },
    { id: 44064, x: 3321, y: 2796, type: 0, face: 0 },
  ],
};

const CAVERN = {
  name: "contact-cavern",
  instance: { sourceChunk: [280, 536], size: 8 },
  bounds: [[2240, 2303, 4288, 4351, 0]],
  at: [2257, 4316, 0],
  landing: [2297, 4298, 0],
  music: 606, // The Depths
  battleMusic: 615, // Beetle Juice
  camera: { move: [2263, 4327, 610], look: [2260, 4313, 410] },
  osman: [11566, 2264, 4317],
  maisa: [11564, 2258, 4317],
  cracks: [[2270, 4321], [2269, 4313], [2275, 4317]],
  gather: [[2270, 4317], [2269, 4317], [2271, 4317]],
  boss: [2269, 4316],
  bossCentre: [2270, 4317],
  minions: [
    { key: "mage", id: 799, at: [2275, 4318], anim: 12216, varbit: 3281 },
    { key: "bow", id: 801, at: [2277, 4319], anim: 5445, varbit: 3283 },
    { key: "lance", id: 800, at: [2277, 4314], anim: 5445, varbit: 3282 }, // ours: no capture summons it
  ],
};

const NPC = { DUMMY_BOSS: 798, BOSS: 797, SWARM: 11569, CAVE_OSMAN: 11568 };
const ANIM = {
  CLIMB: 827, ANGRY: 859, BOW: 426, POUND: 401, KNOCKED_OUT: 838, SPIRAL: 1949, BOSS_SPAWN: 5452,
  SLASH: 390, BOSS_DEFEND: 5458, BOSS_ATTACK: 5457, BLOCK: 388, FADE_OUT: 12214, FADE_IN: 12216, YAWN: 2111,
  SWARM_SCATTER: 5464, MAGE_DEATH: 836, LOCUST_DEATH: 5449,
};
const GFX = { ARROW_LAUNCH: 22, STUNNED: 245, CRACKS: 356, SWARM_CENTRE: 988, SWARM_FRONT: 990, SWARM_CENTRE_REV: 991, SWARM_REAR: 992 };
const SOUND = {
  ARCHERS: 1461, CUDGEL: 1842, RUMBLE: 1464, RUMBLE_LONG: 1465, SUMMON: 1467, SWARM: 1582, SLASH: 2500,
  BOSS_HIT: 743, BOSS_ATTACK: 741, HUMAN_HIT: 513, SCATTER: 1466, MAGE_DEATH: 618, LOCUST_DEATH: 620,
};
const SILENCE = 147;
const INTRO_JINGLE = 88;
const INTRO_LENGTH_MS = 13500;
const CHATBOX_TARGET = (162 << 16) | 568;
const ARROW = 13;
const SUMMON_TICKS = 30;
const BUSY = 12393;
const VARBIT = { GOT_SCARABS: 3277, OSMAN_VIS: 3280 };

function createContactScenes(api, ctx) {
  const { Animation, Graphic, Location, PrayerHandler, Projectile, CacheDefinitions } = api.core;
  const { startTranscript } = require("../QuestRuntime");
  const Scenes = createQuestScenes(api, { ownHold: true, onEnd: sceneEnded, recoveryAttribute: EXIT_ATTRIBUTE });
  /** player -> the scene state playing: { kind, scene, cast, fight, ... }. */
  const playing = new Map();

  // ==========================================================================
  // Helpers
  // ==========================================================================

  function varbit(name) {
    return CacheDefinitions?.getVarbitId?.(name);
  }

  function varp(name) {
    return CacheDefinitions?.getVarpId?.(name);
  }

  /** The cut scene state live sets two ticks after the fade out and clears as it ends. */
  function cinematic(player, on) {
    const sender = player.getPacketSender();
    Scenes.controls(player, on, true);
    const fov = varbit("fov_clamp");
    if (fov != null) sender.sendVarbit(fov, on ? 3 : 0);
    for (const name of ["draw_distance_max_override", "option_hide_rooftops_override"]) {
      const id = varbit(name);
      if (id != null) sender.sendVarbit(id, on ? 1 : 0);
    }
    const volume = Number(sender.getVarp?.(AREA_SOUND_VOLUME_VARP)) || 0;
    const override = varp("option_areasounds_override"), active = varp("areasounds_override");
    if (override != null) sender.sendConfig(override, on ? volume : 0);
    if (active != null) sender.sendConfig(active, on ? 1 : 0);
    if (on) {
      Scenes.hideTabs(player);
      for (let axis = 0; axis < 5; axis++) CameraShake.send(sender, "atmospheric", axis, 0, 0, 0);
    } else {
      Scenes.restoreTabs(player);
    }
  }

  function shake(player, amplitude) {
    CameraShake.send(player.getPacketSender(), "atmospheric", 0, amplitude, 0, 0);
  }

  function sound(player, id, delay = 0) {
    player.getPacketSender().sendSoundEffect(id, 1, delay, 255);
  }

  function unlockMusic(player, trackId) {
    api.emitCustomEvent("music:unlock-track", { player, trackId });
  }

  function mapAnim(player, id, [x, y]) {
    player.getPacketSender().sendGraphic(new Graphic(id), Scenes.tileFor(player, [x, y, 0]));
  }

  function areaSound(player, id, [x, y]) {
    const at = Scenes.tileFor(player, [x, y, 0]);
    player.getPacketSender().sendAreaSound(id, at.getX(), at.getY(), at.getZ(), 1, 0, 10);
  }

  /** The screen dims to `alpha` (fade out) or comes back from it. */
  function fade(player, out, alpha = 255) {
    const state = playing.get(player);
    const open = () => Scenes.fade(player, out, 50, alpha);
    if (out) state.screen.darken(open);
    else state.screen.lift(open);
  }

  function closeChat(player) {
    const sender = player.getPacketSender();
    const open = sender.getChatboxGroupId?.() ?? -1;
    if (open >= 0) sender.closeInterface(open);
    player.getDialogueManager().reset();
  }

  /** Runs `callback` `ticks` from now while `state` still plays (on its scene's clock once it has one). */
  function at(player, state, ticks, callback) {
    const run = () => {
      if (playing.get(player) !== state) return;
      if (state.kind === "bridge" && !checkBridge(player, state)) return;
      if (state.guarded && !checkScene(player, state)) return;
      callback();
    };
    if (ticks <= 0) run();
    else Scenes.later(state.scene ?? player, ticks, run);
  }

  function actor(state, key, [id, x, y], face) {
    const npc = Scenes.actor(state.scene, id, [x, y, 0], face);
    npc?.setFlag?.("movement:walk-through-entities");
    if (key) state.cast[key] = npc;
    return npc;
  }

  function remove(state, key) {
    const npc = state.cast[key];
    delete state.cast[key];
    if (npc) Scenes.removeActor(state.scene, npc);
  }

  function anim(mobile, id, delay = 0) {
    mobile?.performAnimation?.(new Animation(id, delay));
  }

  function open(player, state, data, exit, rules = {}) {
    state.scene = Scenes.open(player, data.name, data.bounds, { musicTrack: data.music, ...rules }, {
      instance: data.instance, at: data.at, exit,
    });
    return state.scene;
  }

  function begin(player, kind, extra = {}) {
    const state = { kind, screen: sceneLayers(player), scene: null, cast: {}, done: false, ...extra };
    playing.set(player, state);
    return state;
  }

  /** The transcript lines of `variant` from step `from` on, spoken by `npcId`'s head. */
  function talk(player, npcId, variant, from = 0, npc = null) {
    const state = playing.get(player);
    const started = startTranscript(api, player, npcId, ctx.PAGE, variant, from ? (steps) => steps.slice(from) : undefined, npc, { scoped: true });
    if (started && state.guarded) {
      state.speaking = true;
      bridgeBox(player, state);
      ctx.trackBoxes(player, state.owner);
    }
    return started;
  }

  // ==========================================================================
  // 1. The bridge
  // ==========================================================================

  function checkpoint(player, state) {
    state.serial = player.getTeleportSerial();
    state.tile = player.getLocation().clone();
    state.hold = player.getMovementQueue().getBlockMovementGeneration?.();
  }

  function bridgeBox(player, state) {
    const sender = player.getPacketSender();
    state.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    state.owner = sender.getChatboxOwner();
  }

  function boxReplaced(player, state) {
    const sender = player.getPacketSender();
    const mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    return player.getInterfaceId() > 0 || sender.hasInputPrompt()
      || (mount && (sender.getChatboxOwner() !== state.owner || mount.groupId !== sender.getChatboxGroupId()
        || (!state.speaking && mount !== state.mount)))
      || sender.getOpenSubInterfaces().some(({ targetUid, type }) => targetUid !== CHATBOX_TARGET && (type === 0 || type === 3));
  }

  function closeBridgeBox(player, state) {
    const sender = player.getPacketSender();
    if (state.owner) {
      sender.closeChatboxFor(state.owner, state.mount);
      if (player.getDialogueManager().getOwner() === state.owner) player.getDialogueManager().reset();
    } else if (state.mount && sender.getSubInterfaceAt(CHATBOX_TARGET) === state.mount) {
      closeChat(player);
    }
  }

  function clearBridge(player, state) {
    playing.delete(player);
    Scenes.cancel(player);
    closeBridgeBox(player, state);
    state.screen.close();
    ctx.releaseBusy(player, state.writes);
  }

  function interruptBridge({ player }) {
    const state = playing.get(player);
    if (state?.kind !== "bridge") return;
    if (state.scene) {
      const inside = state.scene.area?.contains(player.getLocation());
      Scenes.end(player, false, { release: false });
      if (inside) player.moveTo(new Location(...state.home));
      return;
    }
    if (!state.done && player.getMovementQueue().getBlockMovementGeneration() === state.hold) {
      player.getMovementQueue().setBlockMovement(false);
    }
    clearBridge(player, state);
  }

  function settleContactBridges() {
    for (const player of playing.keys()) interruptBridge({ player });
  }

  function checkBridge(player, state) {
    if (gone(player) || player.isQueuedToLeave() || player.getTeleportSerial() !== state.serial
      || !state.tile.equals(player.getLocation()) || state.hold !== player.getMovementQueue().getBlockMovementGeneration()) {
      interruptBridge({ player });
      return false;
    }
    const sender = player.getPacketSender();
    if (state.done) {
      if (state.displaced || boxReplaced(player, state) || state.main !== player.getInterfaceOpens()
        || state.opens !== sender.getInterruptibleInterfaceOpens() || state.busy !== sender.getBusyWrites()) {
        interruptBridge({ player });
        return false;
      }
    } else if (state.speaking && !state.fired) {
      if (boxReplaced(player, state) || sender.getChatboxGroupId() < 0) {
        interruptBridge({ player });
        return false;
      }
      state.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    }
    return true;
  }

  function watchBridge(player, state) {
    if (playing.get(player) !== state || !checkBridge(player, state)) return;
    Scenes.later(player, 1, () => watchBridge(player, state));
  }

  function playBridge(player) {
    if (playing.has(player)) return false;
    const location = player.getLocation();
    const state = begin(player, "bridge", { home: [location.getX(), location.getY(), location.getZ()] });
    state.writes = ctx.takeBusy(player);
    Scenes.hold(player);
    bridgeBox(player, state);
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.adopt(player);
    checkpoint(player, state);
    fade(player, true);
    watchBridge(player, state);
    at(player, state, 2, () => {
      open(player, state, BRIDGE, state.home);
      cinematic(player, true);
      checkpoint(player, state);
      unlockMusic(player, BRIDGE.music);
      Scenes.face(player, [3267, 2784]);
      BRIDGE.archers.forEach(([id, x, y], index) => actor(state, `archer${index}`, [id, x, y], [x + 10, y]));
      actor(state, "coenus", BRIDGE.coenus, [3289, 2784]);
      actor(state, "priest", BRIDGE.priest, [3259, 2784]);
      BRIDGE.priests.forEach(([id, x, y], index) => actor(state, `priest${index}`, [id, x, y], [x - 20, y]));
      Scenes.loc(state.scene, BRIDGE.barricade, 0);
      for (const [x, y] of BRIDGE.markers) Scenes.loc(state.scene, { id: 29733, x, y, type: 10, face: 0 }, 0);
      at(player, state, 1, () => {
        Scenes.camera(player, BRIDGE.camera.move, BRIDGE.camera.look);
        Scenes.walk(state.cast.priest, [3272, 2784, 0]);
        Scenes.walk(state.cast.priest0, [3274, 2784, 0]);
        Scenes.walk(state.cast.priest1, [3274, 2785, 0]);
      });
      at(player, state, 2, () => fade(player, false));
      at(player, state, 8, () => {
        if (boxReplaced(player, state)) return interruptBridge({ player });
        const spoken = startTranscript(api, player, ctx.COENUS_NPC_ID, ctx.PAGE, ctx.VARIANTS.BRIDGE,
          (steps) => steps.map((step) => step.text === "Step back or we will open fire."
            ? { ...step, text: "Step back or we will open fire!" } : step), null, { scoped: true });
        if (!spoken) return interruptBridge({ player });
        state.speaking = true;
        bridgeBox(player, state);
      });
    });
    return true;
  }

  /** "Fire!" is up: the volleys, the jingle and the end of the scene, on the line's own clock. */
  function fire(player, state) {
    if (state.fired) return;
    state.fired = true;
    anim(state.cast.coenus, ANIM.ANGRY);
    Scenes.walk(state.cast.priest, [3279, 2784, 0]);
    Scenes.walk(state.cast.priest0, [3281, 2784, 0]);
    Scenes.walk(state.cast.priest1, [3281, 2785, 0]);
    Scenes.song(player, SILENCE);
    player.getPacketSender().sendJingle(INTRO_JINGLE, INTRO_LENGTH_MS);
    const { move, look, rates, lookRates } = BRIDGE.fireCamera;
    Scenes.camera(player, move, look, rates, lookRates);
    for (let volley = 1; volley <= 4; volley++) at(player, state, volley * 2, () => shoot(player, state));
    at(player, state, 8, () => {
      ctx.bridgeFinished(player);
      if (!boxReplaced(player, state)) {
        Scenes.hold(player);
        state.speaking = false;
        bridgeBox(player, state);
      }
      fade(player, true);
    });
    at(player, state, 10, () => finishBridge(player, state));
  }

  function shoot(player, state) {
    for (let index = 2; index < 6; index++) {
      const archer = state.cast[`archer${index}`];
      if (!archer) continue;
      archer.performGraphic(Graphic.atHeight(GFX.ARROW_LAUNCH, 96));
      anim(archer, ANIM.BOW);
    }
    for (const [x, y] of BRIDGE.volley) {
      const from = Scenes.tileFor(player, [x, y, 0]);
      const to = Scenes.tileFor(player, [x + 10, y, 0]);
      player.getPacketSender().sendProjectile(from, to, 0, 90, ARROW, 41, 37, 0, 41, 15, 11, null);
    }
    sound(player, SOUND.ARCHERS);
  }

  function finishBridge(player, state) {
    // Placement itself closes questions. Remember a replacement before
    // moving so it cannot be mistaken for permission to start another talk.
    state.displaced = boxReplaced(player, state);
    state.done = true;
    Scenes.end(player, false, { release: false });
    player.moveTo(new Location(...state.home));
    state.scene = null;
    closeBridgeBox(player, state);
    cinematic(player, false);
    const sender = player.getPacketSender();
    sender.sendCameraReset();
    checkpoint(player, state);
    state.mount = null;
    state.owner = null;
    state.busy = sender.getBusyWrites();
    state.main = player.getInterfaceOpens();
    state.opens = sender.getInterruptibleInterfaceOpens();
    at(player, state, 3, () => fade(player, false));
    at(player, state, 5, () => {
      playing.delete(player);
      ctx.afterBridge(player, state.writes);
    });
  }

  // ==========================================================================
  // 2. Osman sneaks into Sophanem
  // ==========================================================================

  function claimBusy(player, state) {
    const sender = player.getPacketSender();
    if (state.writes == null && !sender.getVarbit(BUSY)) {
      sender.sendVarbit(BUSY, 1);
      state.writes = sender.getBusyWrites();
    }
    state.busy = sender.getBusyWrites();
  }

  function releaseScene(player, state) {
    state.guarded = false;
    ctx.releaseBusy(player, state.writes);
    state.writes = undefined;
  }

  function holdScene(player, state) {
    Scenes.hold(player);
    state.speaking = false;
    bridgeBox(player, state);
    checkpoint(player, state);
  }

  function guardScene(player, state) {
    state.guarded = true;
    state.forced = player.getForceMovementGeneration();
    state.teleports = player.getTeleportStarts();
    state.main = player.getInterfaceOpens();
    claimBusy(player, state);
    holdScene(player, state);
    watchScene(player, state);
  }

  function checkScene(player, state) {
    const sender = player.getPacketSender();
    if (gone(player) || player.isLeavingWorld() || player.isQueuedToLeave()
      || player.getTeleportSerial() !== state.serial || player.getTeleportStarts() !== state.teleports
      || player.getForceMovementGeneration() !== state.forced || player.getInterfaceOpens() !== state.main
      || player.getMovementQueue().getBlockMovementGeneration() !== state.hold
      || (!state.running && !state.tile.equals(player.getLocation()))
      || sender.getBusyWrites() !== state.busy || boxReplaced(player, state)
      || (state.speaking && sender.getChatboxGroupId() < 0)) {
      interruptScene({ player });
      return false;
    }
    if (state.speaking) state.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    return true;
  }

  function watchScene(player, state) {
    if (playing.get(player) !== state || !state.guarded || !checkScene(player, state)) return;
    Scenes.later(player, 1, () => watchScene(player, state));
  }

  function interruptScene({ player }) {
    const state = playing.get(player);
    if (!state?.guarded) return;
    if (state.scene) {
      const inside = state.scene.area.contains(player.getLocation());
      Scenes.end(player, false);
      if (inside && !gone(player) && !player.isLeavingWorld()) player.moveTo(new Location(...state.exit));
    } else {
      if (!state.done && player.getMovementQueue().getBlockMovementGeneration() === state.hold) {
        player.getMovementQueue().setBlockMovement(false);
      }
      clearBridge(player, state);
    }
  }

  function settleScenes() {
    for (const [player, state] of playing) {
      if (state.fight) Scenes.end(player, false);
      else interruptScene({ player });
    }
  }

  function playSpy(player) {
    if (playing.has(player)) return false;
    const state = begin(player, "spy", { exit: SPY.exit, writes: ctx.takeBusy(player) });
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.adopt(player);
    guardScene(player, state);
    if (!playing.has(player)) return false;
    fade(player, true);
    at(player, state, 2, () => {
      open(player, state, SPY, SPY.exit);
      cinematic(player, true);
      checkpoint(player, state);
      unlockMusic(player, SPY.music);
      actor(state, "osman", SPY.osman, [3290, 2804]);
      actor(state, "jex", SPY.jex, [3292, 2799]);
      for (const loc of SPY.locs) Scenes.loc(state.scene, loc, 0);
      at(player, state, 1, () => {
        Scenes.camera(player, SPY.camera.move, SPY.camera.look);
        Scenes.walk(state.cast.jex, [3306, 2799, 0]);
      });
      at(player, state, 2, () => fade(player, false));
      at(player, state, 8, () => talk(player, ctx.OSMAN_NPC_ID, ctx.VARIANTS.SPY));
    });
    return true;
  }

  /** Jex's "Huh?" was continued: Jex walks into Osman's cudgel and Osman goes down the trapdoor. */
  function knockOut(player, state) {
    holdScene(player, state);
    const { jex, osman } = state.cast;
    Scenes.walk(jex, [3306, 2804, 0]);
    Scenes.walk(jex, [3309, 2804, 0]);
    at(player, state, 8, () => {
      anim(osman, ANIM.POUND);
      anim(jex, ANIM.KNOCKED_OUT, 30);
      sound(player, SOUND.CUDGEL, 20);
    });
    at(player, state, 9, () => jex?.performGraphic(Graphic.atHeight(GFX.STUNNED, 124)));
    at(player, state, 10, () => {
      Scenes.walk(osman, [3306, 2804, 0]);
      Scenes.walk(osman, [3306, 2800, 0]);
      Scenes.walk(osman, [3312, 2800, 0]);
    });
    at(player, state, 19, () => {
      ctx.spyFinished(player);
      fade(player, true);
    });
    at(player, state, 26, () => {
      state.done = true;
      Scenes.end(player, false, { release: false });
      player.moveTo(new Location(...SPY.exit));
      state.scene = null;
      Scenes.face(player, [SPY.exit[0], SPY.exit[1] - 1]);
      cinematic(player, false);
      player.getPacketSender().sendCameraReset();
      checkpoint(player, state);
      at(player, state, 3, () => fade(player, false));
      at(player, state, 4, () => anim(player, ANIM.YAWN));
      at(player, state, 5, () => {
        playing.delete(player);
        closeBridgeBox(player, state);
        ctx.afterSpy(player, state.writes);
      });
    });
  }

  // ==========================================================================
  // 3. Beneath Sophanem, and the fight
  // ==========================================================================

  function fightRules() {
    return { musicTrack: CAVERN.music, multi: true, canTeleport: () => null, npcAggression: () => null };
  }

  /** Down the chasm ladder at contact 90: the screen dims and the cut scene opens two ticks later. */
  function playCavern(player) {
    if (playing.has(player)) return false;
    const state = begin(player, "cavern", { exit: CAVERN.landing });
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.adopt(player);
    guardScene(player, state);
    if (!playing.has(player)) return false;
    fade(player, true, 200);
    at(player, state, 2, () => {
      PrayerHandler?.deactivatePrayers?.(player);
      open(player, state, CAVERN, CAVERN.landing, fightRules());
      cinematic(player, true);
      checkpoint(player, state);
      Scenes.face(player, [2247, 4316]);
      actor(state, "osman", CAVERN.osman, [2254, 4317]);
      actor(state, "maisa", CAVERN.maisa, [2268, 4317]);
      at(player, state, 1, () => Scenes.camera(player, CAVERN.camera.move, CAVERN.camera.look));
      at(player, state, 2, () => fade(player, false, 200));
      at(player, state, 4, () => talk(player, ctx.OSMAN_NPC_ID, ctx.VARIANTS.CAVERN));
    });
    return true;
  }

  /** "Get out of here quick!" was continued: the cave starts to give way. */
  function collapse(player, state) {
    holdScene(player, state);
    const { osman, maisa } = state.cast;
    unlockMusic(player, CAVERN.battleMusic);
    Scenes.song(player, CAVERN.battleMusic);
    Scenes.walk(osman, [2267, 4317, 0]);
    Scenes.walk(maisa, [2254, 4317, 0]);
    shake(player, 7);
    sound(player, SOUND.RUMBLE_LONG);
    Scenes.camera(player, [2263, 4327, 610], [2271, 4315, 410], { rate: 2, rate2: 0 });
    at(player, state, 4, () => {
      remove(state, "maisa");
      for (const tile of CAVERN.cracks) mapAnim(player, GFX.CRACKS, tile);
      shake(player, 10);
      sound(player, SOUND.SUMMON);
    });
    at(player, state, 8, () => {
      CAVERN.cracks.forEach(([x, y], index) => {
        const swarm = actor(state, `swarm${index}`, [NPC.SWARM, x, y]);
        anim(swarm, ANIM.SPIRAL);
        Scenes.walk(swarm, [...CAVERN.gather[index], 0]);
      });
      sound(player, SOUND.SWARM);
    });
    at(player, state, 13, () => {
      Scenes.camera(player, [2261, 4319, 620], [2268, 4317, 120]);
      shake(player, 6);
    });
    at(player, state, 15, () => {
      for (let index = 0; index < 3; index++) remove(state, `swarm${index}`);
      const boss = actor(state, "boss", [NPC.DUMMY_BOSS, ...CAVERN.boss], [2249, 4317]);
      anim(boss, ANIM.BOSS_SPAWN);
      for (const x of [2269, 2270, 2271]) mapAnim(player, GFX.SWARM_CENTRE, [x, 4317]);
      shake(player, 5);
    });
    at(player, state, 18, () => shake(player, 3));
    at(player, state, 19, () => {
      Scenes.walk(osman, [2268, 4317, 0]);
      anim(osman, ANIM.SLASH);
      sound(player, SOUND.SLASH);
    });
    at(player, state, 20, () => {
      anim(state.cast.boss, ANIM.BOSS_DEFEND);
      sound(player, SOUND.BOSS_HIT);
    });
    at(player, state, 22, () => {
      anim(state.cast.boss, ANIM.BOSS_ATTACK);
      sound(player, SOUND.BOSS_ATTACK);
    });
    at(player, state, 23, () => {
      // The run east is the scene's own (2445-2448): the cut scene's hold on movement lifts for it.
      Scenes.place(player, [2284, 4314, 0]);
      const queue = player.getMovementQueue();
      state.wasRunning = player.isRunningReturn?.() === true;
      player.setRunning?.(true);
      queue.setBlockMovement(false);
      state.running = true;
      checkpoint(player, state);
      Scenes.walk(player, [2276, 4316, 0]);
      at(player, state, 4, () => {
        queue.reset().setBlockMovement(true);
        Scenes.adopt(player);
        state.running = false;
        checkpoint(player, state);
        if (!state.wasRunning) player.setRunning?.(false);
      });
      anim(osman, ANIM.BLOCK);
      sound(player, SOUND.HUMAN_HIT);
    });
    at(player, state, 25, () => anim(osman, ANIM.FADE_OUT));
    at(player, state, 27, () => {
      remove(state, "osman");
      player.getPacketSender().sendCameraReset();
      Scenes.camera(player, [2271, 4327, 540], [2273, 4310, 440]);
    });
    at(player, state, 28, () => {
      Scenes.face(player, CAVERN.bossCentre);
      talk(player, ctx.OSMAN_NPC_ID, ctx.VARIANTS.CAVERN, 4);
    });
  }

  /** "Uh oh..." was continued (the transcript's _dkntA): contact 100, the scarab turns on the player. */
  function startFight(player) {
    const state = playing.get(player);
    if (state?.kind !== "cavern" || state.fight) return false;
    if (!checkScene(player, state)) return false;
    holdScene(player, state);
    ctx.fightStarted(player);
    const dummy = state.cast.boss;
    remove(state, "boss");
    const boss = actor(state, "boss", [NPC.BOSS, ...CAVERN.boss]);
    if (dummy && boss) boss.setPositionToFace(dummy.getLocation().transform(-20, 1));
    at(player, state, 1, () => {
      releaseScene(player, state);
      closeBridgeBox(player, state);
      cinematic(player, false);
      player.getPacketSender().sendCameraReset();
      fight(player, state);
    });
    return true;
  }

  /** Back down the ladder while the scarab still lives: the fight copy, without the cut scene. */
  function enterFight(player) {
    if (playing.has(player)) return false;
    const state = begin(player, "cavern");
    open(player, state, { ...CAVERN, at: CAVERN.landing }, CAVERN.landing, { ...fightRules(), musicTrack: CAVERN.battleMusic });
    actor(state, "boss", [NPC.BOSS, ...CAVERN.boss], [2249, 4317]);
    fight(player, state);
    return true;
  }

  // NPCDeathTask skips the credited kill event when nobody earned the kill.
  // Retire only this copy. A fresh descent at 100 retries the encounter.
  function retryFight(player, state) {
    const inside = state.scene.area.contains(player.getLocation());
    Scenes.end(player, false);
    if (inside && !gone(player) && !player.isLeavingWorld()) ctx.returnToChasm(player);
  }

  function scarabRemoved({ npc }) {
    if (npc?.getId() !== NPC.BOSS) return;
    const player = npc.getOwner();
    const state = playing.get(player);
    if (state?.fight && state.cast.boss === npc) retryFight(player, state);
  }

  function fight(player, state) {
    state.fight = { summoned: 0, dying: false };
    state.cast.boss?.getCombat?.().attack(player);
    const tick = (count) => {
      at(player, state, 1, () => {
        const boss = state.cast.boss;
        if (state.fight.deadBoss) return;
        if (!boss?.isRegistered()) return retryFight(player, state);
        if (!state.fight.dying && (boss.getHitpoints?.() ?? 1) <= 0) {
          bossFalls(player, state);
        }
        if (!state.fight.dying && count > 0 && count % SUMMON_TICKS === 0) summon(player, state);
        tick(count + 1);
      });
    };
    tick(1);
  }

  function summon(player, state) {
    const next = CAVERN.minions[state.fight.summoned % CAVERN.minions.length];
    state.fight.summoned++;
    if (state.cast[next.key]?.isRegistered?.()) return;
    const npc = actor(state, next.key, [next.id, ...next.at], [2276, 4316]);
    if (!npc) return;
    npc.__skipDefaultRespawn = true;
    anim(npc, next.anim);
    player.getPacketSender().sendVarbit(VARBIT.GOT_SCARABS, 1).sendVarbit(next.varbit, 1);
    at(player, state, 1, () => {
      if (!state.fight.dying && state.cast.boss?.getHitpoints() > 0 && npc.isRegistered()) npc.getCombat().attack(player);
    });
  }

  /** The killing blow: its summons die with it and the swarm it was made of comes apart. */
  function bossFalls(player, state) {
    state.fight.dying = true;
    for (const minion of CAVERN.minions) {
      const npc = state.cast[minion.key];
      if (!npc?.isRegistered?.()) continue;
      npc.getCombat?.().reset?.();
      npc.getMovementQueue?.().reset?.().setBlockMovement?.(true);
      anim(npc, minion.key === "mage" ? ANIM.MAGE_DEATH : ANIM.LOCUST_DEATH);
      const tile = Scenes.toSource(npc);
      areaSound(player, minion.key === "mage" ? SOUND.MAGE_DEATH : SOUND.LOCUST_DEATH, [tile.getX(), tile.getY()]);
    }
    mapAnim(player, GFX.SWARM_FRONT, [2270, 4316]);
    mapAnim(player, GFX.SWARM_CENTRE_REV, [2270, 4318]);
    mapAnim(player, GFX.SWARM_REAR, [2270, 4318]);
    at(player, state, 2, () => { for (const minion of CAVERN.minions) remove(state, minion.key); });
  }

  /**
   * The Giant Scarab's death (the engine's death event, a tick after its death animation): the Keris
   * at its centre tile, the swarms, contact 110 and Osman. False when it is not this player's scarab.
   */
  function bossDied(player, npc) {
    const state = playing.get(player);
    if (state?.kind !== "cavern" || !state.fight || state.cast.boss !== npc) return false;
    delete state.cast.boss;
    state.fight.deadBoss = npc;
    if (!state.fight.dying) bossFalls(player, state);
    const spread = [[2270, 4319, 2270, 4321], [2269, 4318, 2266, 4319], [2271, 4317, 2275, 4317]];
    spread.forEach(([x, y, toX, toY], index) => {
      const swarm = actor(state, `swarm${index}`, [NPC.SWARM, x, y]);
      anim(swarm, ANIM.SPIRAL);
      at(player, state, 1, () => Scenes.walk(swarm, [toX, toY, 0]));
    });
    sound(player, SOUND.SWARM);
    at(player, state, 1, () => {
      ctx.bossKilled(player);
      claimBusy(player, state);
      checkpoint(player, state);
      state.forced = player.getForceMovementGeneration?.();
      state.lastMove = player.getMovementQueue().getLastMoveCycle();
      state.opens = player.getPacketSender().getInterruptibleInterfaceOpens();
      Scenes.song(player, CAVERN.music);
    });
    at(player, state, 5, () => {
      const osman = actor(state, "osman", [NPC.CAVE_OSMAN, 2278, 4314]);
      if (osman) osman.setPositionToFace(player.getLocation());
      anim(osman, ANIM.FADE_IN);
      player.setPositionToFace(osman?.getLocation?.() ?? player.getLocation());
    });
    at(player, state, 6, () => {
      for (let index = 0; index < 3; index++) {
        const swarm = state.cast[`swarm${index}`];
        if (!swarm) continue;
        anim(swarm, ANIM.SWARM_SCATTER, 6);
        const tile = Scenes.toSource(swarm);
        mapAnim(player, GFX.CRACKS, [tile.getX(), tile.getY()]);
      }
      sound(player, SOUND.SCATTER);
      const sender = player.getPacketSender();
      const interrupted = player.getForceMovementGeneration?.() !== state.forced
        || player.getMovementQueue().getLastMoveCycle() !== state.lastMove || !state.tile.equals(player.getLocation())
        || sender.getInterruptibleInterfaceOpens() !== state.opens
        || player.getMovementQueue().getBlockMovementGeneration?.() !== state.hold
        || player.getTeleportSerial() !== state.serial || sender.getBusyWrites() !== state.busy;
      releaseScene(player, state);
      if (interrupted || gone(player) || player.isLeavingWorld() || boxReplaced(player, state) || sender.getChatboxGroupId() >= 0) return;
      talk(player, ctx.OSMAN_NPC_ID, ctx.VARIANTS.OSMAN_AFTER, 0, state.cast.osman);
    });
    at(player, state, 7, () => { for (let index = 0; index < 3; index++) remove(state, `swarm${index}`); });
    return true;
  }

  /** "Osman leaves the cavern.": the box holds four ticks behind a dimmed screen while he goes. */
  function osmanLeaves(player, message) {
    const state = playing.get(player);
    if (state?.kind !== "cavern" || !state.cast.osman) return false;
    if (state.departing) {
      message.handled = true;
      message.end = true;
      return true;
    }
    state.departing = true;
    message.handled = true;
    message.box = { statement: true, holdTicks: 4 };
    fade(player, true, 200);
    at(player, state, 3, () => {
      remove(state, "osman");
      ctx.osmanLeft(player);
    });
    at(player, state, 4, () => {
      fade(player, false, 200);
    });
    return true;
  }

  // ==========================================================================
  // Transcript hooks
  // ==========================================================================

  /** The scene lines that start a part: "Fire!", "Huh?", the cave's rumbles, "Osman!". */
  function handleLine(request) {
    const state = playing.get(request.player);
    if (!state) return;
    const { player, step } = request;
    const words = step?.text ?? step?.player ?? "";
    if (state.kind === "bridge" && words === "Fire!") {
      request.before = () => fire(player, state);
      return;
    }
    if (state.kind === "spy" && words === "Huh?") {
      request.before = () => Scenes.face(state.cast.jex, [3306, 2809]);
      request.after = () => knockOut(player, state);
      return;
    }
    if (state.kind !== "cavern" || state.fight) return;
    if (words.startsWith("Hang on...")) {
      request.before = () => {
        shake(player, 2);
        sound(player, SOUND.RUMBLE);
      };
    } else if (words.startsWith("Get out of here quick!")) {
      request.before = () => {
        shake(player, 5);
        sound(player, SOUND.RUMBLE);
      };
      request.after = () => collapse(player, state);
    } else if (words === "Osman!") {
      request.after = () => {
        state.cast.boss?.setPositionToFace(player.getLocation());
        sound(player, SOUND.BOSS_ATTACK);
      };
    }
  }

  /** A click that dropped a scene's line would leave the scene stuck. */
  holdSceneClicks(api, (player) => {
    const state = playing.get(player);
    return !!state && !state.fight && !(state.kind === "bridge" && state.done);
  });

  /** The scene went some other way (teleport, logout, death): none of it may keep running. */
  function sceneEnded(player, scene, logout) {
    const state = playing.get(player);
    if (!state || state.scene !== scene) return;
    if (state.kind === "bridge") {
      if (state.done) return;
      clearBridge(player, state);
      if (!logout) {
        cinematic(player, false);
        player.getPacketSender().sendCameraReset();
      }
      return;
    }
    if (state.done) return;
    if (state.running && !state.wasRunning) player.setRunning(false);
    if (state.guarded) closeBridgeBox(player, state);
    releaseScene(player, state);
    playing.delete(player);
    Scenes.cancel(player);
    // Out of the fight copy (the ladder, a teleport) while "Osman leaves the cavern." holds the screen
    // dimmed: its fade in went with the scene's tasks, so the overlay is closed here instead.
    if (!logout) state.screen.close();
    if (state.fight) return;
    if (!logout) {
      cinematic(player, false);
      player.getPacketSender().sendCameraReset();
    }
  }

  /** A logout before the copy opened (the fade out): nothing else ends it. */
  function loggedOut({ player }) {
    const state = playing.get(player);
    if (state?.kind === "bridge") return interruptBridge({ player });
    if (state?.scene) return Scenes.end(player, true);
    if (state?.guarded) return interruptScene({ player });
    if (!state) return;
    playing.delete(player);
    Scenes.cancel(player);
  }

  /**
   * The cavern's Climb-up ladder (20286) inside the fight copy: the copy goes (and the fight with it)
   * so its caller can climb to the real landing. LocTeleports keys the ladder by its real tile, so the
   * copy's ladder is the quest's to handle. False when the player is not in the fight copy.
   */
  function leaveCavern(player) {
    const state = playing.get(player);
    if (state?.kind !== "cavern" || !state.fight || !state.scene) return false;
    Scenes.end(player, false);
    return true;
  }

  /** Where `mobile` stands in source coordinates (a copy's tile stands for its real one). */
  function sourceOf(mobile) {
    return mobile?.getLocation ? Scenes.toSource(mobile) : null;
  }

  /**
   * Where the scarab's Keris lands: its centre tile in the copy (capture tick 2537), not the tile it died
   * on. The Keris is the drop table's "Always" row (npc-drops.json giant_scarab), so this only moves it.
   */
  function kerisTile(player, npc) {
    const fight = playing.get(player)?.fight;
    if (!fight || !npc || (fight.deadBoss !== npc && playing.get(player).cast.boss !== npc)) return null;
    return Scenes.tileFor(player, [...CAVERN.bossCentre, 0]);
  }

  return {
    interruptScene, settleScenes, interruptBridge, settleContactBridges, playBridge, playSpy, playCavern, startFight, enterFight, bossDied, scarabRemoved, kerisTile, leaveCavern, osmanLeaves, handleLine, loggedOut, sourceOf,
    isPlaying: (player) => playing.has(player),
    inFight: (player) => !!playing.get(player)?.fight,
    VARBIT, CAVERN,
  };
}

module.exports = { createContactScenes, BRIDGE, SPY, CAVERN, NPC, EXIT_ATTRIBUTE };
