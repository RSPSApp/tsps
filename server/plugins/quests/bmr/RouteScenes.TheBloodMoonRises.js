/**
 * The Blood Moon Rises: the route cutscenes RSProx captures stage but the quest only narrated —
 * the castle portal arrival (66->72, p1 ticks 3366-3445), the Sotfa Forest ambush and Efaritay
 * reveal (94->98, p2 ticks 835-1027), the aranei lineup and incineration at the bridge
 * (114->116, p2 ticks 1902-2095) and the bridge fall-back (116->120, p2 ticks 2296-2451).
 * Dialogue stays with the transcripts in TheBloodMoonRises.Quest.js; this module owns camera,
 * actors, sounds and holds, dispatched by transcript action step from `step()` (wired by the
 * quest file) and by explicit entry calls. Every way out (finish, dialogue step replayed,
 * logout, death, login) removes its actors and gives controls/camera back; quest state changes
 * stay with the quest file's existing handlers and the `castleArrived`/`siegeStart` callbacks.
 *
 * These scenes wait on transcript steps, so the talk closing underneath one (Escape, a
 * world click) ends it through the watchdog in `begin`: no dialogue or menu open for 3
 * ticks releases controls, camera and actors, and the portal/lineup callbacks still run.
 * Scene locs are owner-only (the portal replaces the map's return portal for this
 * player alone, which comes back when it goes). The lineup teleports the player to the
 * bridge as captured (p2 ticks 1902-1903); it ends there, where the siege begins.
 */

const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping"; // a captured walk steps as captured, whatever the map clips
const RATES = { rate: 232, rate2: 100 };
// Portal swirl overlay (Portal.TheBloodMoonRises.js; same ids, rsprox 239/4269 and p1 tick 3366).
const SWIRL = Object.freeze({ interface: 634, open: 2893, model: 35737, colour: 4194304, sound: 3952 });
const OVERLAY_UID = (161 << 16) | 1;
const ARRIVAL_GRAPHIC = 3808; // blood_teleport_spawn
const SOUND_TELEPORT = 198;

const IVAN_CUTSCENE = 15858, VELIAF_CUTSCENE = 15881, VELIAF_ILL = 15883;
const VENATOR_5 = 16222, VENATOR_2 = 16219;
const PORTAL_LOC = 61222, SICK_PUDDLE = 61276;
const VELIAF_THROW_START = 14152, VELIAF_THROW = 14146, VELIAF_THROW_END = 14153, SICK_ANIM = 14242;
const LOWERNIEL_NOSPEAR = 15932, LOWERNIEL_BRIDGE = 15933;
const SAREI_CUTSCENE = 16007, SAREI_WEAPON = 16008, EFARITAY_WEAPON = 15948;
const LINEUP = Object.freeze([
  [16076, 2975, 7703], [16075, 2974, 7702], [16067, 2974, 7700], [16071, 2973, 7699],
  [16074, 2975, 7699], [16076, 2974, 7697], [16064, 2975, 7698], [16066, 2975, 7696],
  [16080, 2976, 7702], [16078, 2976, 7697], [16070, 2976, 7706], [16068, 2976, 7704],
  [16064, 2974, 7706], [16077, 2975, 7706], [16081, 2974, 7704], [16072, 2974, 7695],
  [16081, 2974, 7693], [16070, 2975, 7694], [16068, 2974, 7691], [16072, 2975, 7692],
  [16077, 2976, 7695], [16075, 2976, 7693], [16076, 2976, 7691], [16078, 2974, 7685],
  [16066, 2975, 7684], [16072, 2975, 7683], [16066, 2968, 7681], [16078, 2970, 7683],
  [16068, 2972, 7684], [16081, 2973, 7681], [16077, 2976, 7685], [16066, 2981, 7682],
  [16078, 2978, 7682], [16008, 2978, 7680], [16080, 2978, 7684], [16076, 2982, 7683],
]);

module.exports = function registerRouteScenes({ api, Scenes, castleArrived = () => {}, siegeStart = () => {} }) {
  const { Animation, Graphic, GameObject, Location } = api.core;
  const active = new WeakMap();

  const sender = (player) => player.getPacketSender();
  const sound = (player, id, delay = 0) => sender(player).sendSoundEffect?.(id, 1, delay);
  const song = (player, id) => sender(player).sendSong?.(id);
  const anim = (mobile, id) => mobile?.performAnimation?.(new Animation(id));
  const gfx = (mobile, id, delay = 0) => mobile?.performGraphic?.(new Graphic(id, delay));

  function camTo(player, x, y, h) { sender(player).sendCameraMoveTo(x, y, h, RATES); }
  function camLook(player, x, y, h) { sender(player).sendCameraLookAt(x, y, h, RATES); }
  function camCycles(player, x, y, h, cycles, easing = "linear", heightRelative = false) {
    sender(player).sendCameraMoveTo(x, y, h, { cycles, easing, ignoreTerrain: true, heightRelative });
  }
  function camLookCycles(player, x, y, h, cycles, easing = "ease_out_sine") {
    sender(player).sendCameraLookAt(x, y, h, { cycles, easing, ignoreTerrain: true });
  }
  function camArc(player, cx, cy, x, y, h, cycles, easing = "linear") {
    sender(player).sendCameraMoveArc(cx, cy, x, y, h, cycles, easing, true);
  }
  function camRotateTo(player, x, y, h, cycles, easing = "linear") {
    sender(player).sendCameraRotateToCoordinate(x, y, h, cycles, easing);
  }
  function camRotateBy(player, pitch, yaw, cycles, easing = "linear") {
    sender(player).sendCameraRotateBy(pitch, yaw, cycles, easing);
  }
  function camShakes(player, random) {
    for (let axis = 0; axis < 5; axis++) sender(player).sendCameraShake?.(axis, random, 0, 0);
  }

  function spawn(player, state, id, x, y, z = 0, faceTile = null) {
    const npc = api.spawnNpc({ id, x, y, z, wanderRadius: 0, owner: player, ownerOnly: true });
    if (!npc) return null;
    npc.__skipDefaultRespawn = true;
    npc.setScriptedMovement?.(true);
    if (faceTile) npc.setPositionToFace?.(new Location(faceTile[0], faceTile[1], faceTile[2] ?? z));
    state.actors.push(npc);
    return npc;
  }

  function removeActor(state, npc) {
    const i = state.actors.indexOf(npc);
    if (i >= 0) state.actors.splice(i, 1);
    if (npc?.isRegistered?.()) api.removeNpc(npc);
  }

  // The map's return portal on the arrival tile; the cutscene portal (61222) replaces
  // it for the owner alone, and it comes back for them when the cutscene portal goes.
  const MAP_RETURN_PORTAL = 61221;

  function spawnLoc(player, state, id, x, y, z, rotation) {
    const { ObjectManager, OperationType } = api.core;
    const object = new GameObject(id, new Location(x, y, z), 10, rotation, null).setOwner(player);
    if (id === PORTAL_LOC) ObjectManager.suppressShared(player, new GameObject(MAP_RETURN_PORTAL, new Location(x, y, z), 10, 0, null), true);
    ObjectManager.perform(object, OperationType.SPAWN);
    state.locs.push(object);
    return object;
  }

  function removeLoc(player, object) {
    const { MapObjects, ObjectManager, OperationType } = api.core;
    const online = player?.isRegistered?.() !== false;
    try {
      if (online) ObjectManager.perform(object, OperationType.DESPAWN);
      else MapObjects.remove(object);
    } catch { /* already gone */ }
    if (object.getId?.() === PORTAL_LOC) {
      ObjectManager.suppressShared(player, new GameObject(MAP_RETURN_PORTAL, object.getLocation(), 10, 0, null), false, online);
    }
  }

  function steps(player, state, npc, tiles, run = false) {
    if (!npc) return;
    const queue = npc.getMovementQueue?.();
    if (!queue) return;
    if (run && npc.setRunning) npc.setRunning(true);
    for (const [x, y, z = 0] of tiles) queue.addCheckpoint(new Location(x, y, z));
  }

  function walkPlayer(player, state, tiles, run = false) {
    const queue = player.getMovementQueue?.();
    const wasRunning = player.isRunningReturn?.() === true;
    if (run) player.setRunning?.(true);
    const finish = () => { player.removeFlag?.(IGNORE_CLIPPING_FLAG); if (!run && wasRunning) player.setRunning?.(true); if (run) player.setRunning?.(wasRunning); };
    if (!queue || !queue.isMovementBlocked()) {
      steps(player, state, player, tiles, run);
      at(player, state, Math.max(1, tiles.length), finish);
      return;
    }
    // Held by the scene: addCheckpoint would drop these steps, so drive one held step
    // per tick toward the queued tiles (the hold stays on, so no click intervenes).
    if (state.heldWalk) { state.heldWalk.tiles.push(...tiles); return; }
    const held = state.heldWalk = { tiles: [...tiles] };
    player.setFlag?.(IGNORE_CLIPPING_FLAG);
    const stepHeld = () => {
      if (active.get(player) !== state) return;
      const atLoc = player.getLocation();
      while (held.tiles.length && held.tiles[0][0] === atLoc.getX() && held.tiles[0][1] === atLoc.getY()) held.tiles.shift();
      const target = held.tiles[0];
      if (!target) { state.heldWalk = null; finish(); return; }
      const dx = Math.sign(target[0] - atLoc.getX()), dy = Math.sign(target[1] - atLoc.getY());
      if (dx || dy) queue.stepWhileHeld?.(dx, dy);
      at(player, state, 1, stepHeld);
    };
    at(player, state, 1, stepHeld);
  }

  function face(mobile, x, y, z = 0) { mobile?.setPositionToFace?.(new Location(x, y, z)); }

  function at(player, state, ticks, fn) {
    Scenes.later(player, ticks, () => { if (active.get(player) === state && player.isRegistered?.() !== false) fn(); });
  }

  /**
   * Every scene here waits on a transcript step: if the talk is closed underneath it
   * (Escape, a world click) and no dialogue or menu has been open for 3 ticks, the
   * scene ends itself — controls, camera and actors go back, and the portal/lineup
   * callbacks still run. A scene already playing its own finish (`finishing`) is left
   * to end itself. A reopened talk begins a fresh scene, whose watchdog replaces this one.
   * A scene with its own timed finish (the lineup's 191-tick incineration, the portal
   * growl's poll) sets `timedFinish`/`finishing` and is left to that finish.
   */
  function watch(player, state) {
    const poll = () => {
      if (active.get(player) !== state) return;
      const open = Scenes.chatOpen?.(player) ?? player.getDialogueManager?.()?.isActive?.() === true;
      if (state.finishing || state.timedFinish || open) state.closedTicks = 0;
      else if (++state.closedTicks >= 3) { end(player, "finish"); return; }
      Scenes.later(player, 1, poll);
    };
    Scenes.later(player, 1, poll);
  }

  function begin(player, name) {
    end(player, "interrupt");
    const state = { name, actors: [], locs: [], callbacksDone: false, closedTicks: 0, finishing: false, heldWalk: null };
    active.set(player, state);
    // A stand-in player without a movement queue (unit tests) has no controls to hold.
    if (typeof player.getMovementQueue === "function") Scenes.controls(player, true, true);
    watch(player, state);
    return state;
  }

  function end(player, reason = "interrupt") {
    const state = player && active.get(player);
    if (!state) return;
    active.delete(player);
    state.heldWalk = null;
    for (const npc of state.actors.splice(0)) if (npc?.isRegistered?.()) api.removeNpc(npc);
    for (const object of state.locs.splice(0)) removeLoc(player, object);
    player.getMovementQueue?.()?.clearHeldStep?.();
    if (player.isRegistered?.() === false) return;
    player.removeFlag?.(IGNORE_CLIPPING_FLAG);
    try {
      if (state.name === "portal") sender(player).closeSubInterface?.(OVERLAY_UID);
      Scenes.controls(player, false);
      sender(player).sendCameraReset?.();
    } catch { /* offline player: login defaults restore the client */ }
    if (state.name === "portal" && reason !== "logout" && reason !== "teleport" && !state.callbacksDone) { state.callbacksDone = true; castleArrived(player); }
    if (state.name === "lineup" && reason !== "logout" && reason !== "teleport" && !state.callbacksDone) { state.callbacksDone = true; siegeStart(player); }
  }

  const inScene = (player) => !!player && active.has(player);
  function reset(player) { if (player) end(player, "interrupt"); }

  // No click hold: these scenes play around dialogue talks that live closes by Escape, a world
  // click or a step and reopens (the closed-talks contract); the movement hold alone is the
  // capture's, and the watchdog above ends the scene when the talk stays closed.
  api.onPlayerLogout?.(({ player }) => { if (player) end(player, "logout"); });
  api.onPlayerDeath?.(({ player }) => { if (player) end(player, "death"); });
  api.onPlayerLogin?.(({ player }) => { if (player) end(player, "logout"); });
  api.onCustomEvent?.("teleport:landed", ({ player } = {}) => { if (player) end(player, "teleport"); });

  // ---------------------------------------------------------- 66 -> 72: portal arrival
  function portalThrough(player) {
    if (!player || active.get(player)?.name === "portal") return;
    const part = (c) => (SWIRL.interface << 16) | c;
    const st = begin(player, "portal");
    sender(player).sendSubInterface(OVERLAY_UID, SWIRL.interface, 1);
    sender(player).sendClientScript(SWIRL.open, part(1), part(2), SWIRL.model, SWIRL.colour, -1, -1);
    sound(player, SWIRL.sound);
    at(player, st, 2, () => sender(player).sendClientScript?.(7057, SWIRL.colour, 0, 0, 0, 50, part(3)));
    at(player, st, 4, () => {
      player.moveTo(new Location(2324, 7371, 0));
      face(player, 2323, 7370);
      spawnLoc(player, st, PORTAL_LOC, 2323, 7370, 0, 3);
      song(player, 147);
      sender(player).sendCameraUnlock?.(true);
    });
    at(player, st, 6, () => { camTo(player, 2331, 7365, 230); camLook(player, 2324, 7373, 120); });
    at(player, st, 7, () => { Scenes.fade(player, false, 80); song(player, 866); });
    at(player, st, 14, () => { gfx(player, ARRIVAL_GRAPHIC); sound(player, SOUND_TELEPORT); walkPlayer(player, st, [[2325, 7371], [2326, 7371], [2327, 7371]]); });
    at(player, st, 17, () => {
      const ivan = spawn(player, st, IVAN_CUTSCENE, 2324, 7372, 0, [2323, 7371, 0]);
      gfx(ivan, ARRIVAL_GRAPHIC); sound(player, SOUND_TELEPORT);
      steps(player, st, ivan, [[2325, 7372], [2326, 7373], [2327, 7374]]);
      st.ivan = ivan;
    });
    at(player, st, 18, () => {
      const veliaf = spawn(player, st, VELIAF_CUTSCENE, 2324, 7370, 0, [2323, 7371, 0]);
      gfx(veliaf, ARRIVAL_GRAPHIC); sound(player, SOUND_TELEPORT);
      steps(player, st, veliaf, [[2325, 7370]]);
      st.veliaf = veliaf;
    });
    at(player, st, 21, () => {
      anim(st.veliaf, VELIAF_THROW_START);
      st.veliaf?.setNpcTransformationId?.(VELIAF_ILL);
    });
    return st;
  }

  function portalVomit(player) {
    const st = active.get(player);
    if (!st || st.name !== "portal") return;
    anim(st.veliaf, VELIAF_THROW);
    const puddle = spawnLoc(player, st, SICK_PUDDLE, 2325, 7370, 0, 3);
    puddle?.performAnimation?.(new Animation(SICK_ANIM));
    at(player, st, 1, () => { face(player, 2325, 7370); face(st.ivan, 2325, 7370); });
    at(player, st, 13, () => {
      anim(st.veliaf, VELIAF_THROW_END);
      st.veliaf?.setNpcTransformationId?.(VELIAF_CUTSCENE);
    });
    at(player, st, 16, () => face(st.veliaf, 2327, 7372));
  }

  function portalGrowl(player) {
    const st = active.get(player);
    if (!st || st.name !== "portal") return;
    st.growledAt = api.core.World.getProcessCycle();
    sound(player, 11930);
    face(player, 2321, 7364); face(st.ivan, 2321, 7364); face(st.veliaf, 2321, 7364);
    const v5 = spawn(player, st, VENATOR_5, 2313, 7364, 0, [2313, 7363, 0]);
    st.venator5 = v5;
    st.finishing = true;
    camRotateTo(player, 2312, 7366, 40, 120, "linear");
    steps(player, st, v5, [[2315, 7364], [2317, 7364], [2319, 7364], [2321, 7364]], true);
    walkPlayer(player, st, [[2327, 7369], [2326, 7367], [2326, 7366]], true);
    at(player, st, 5, () => face(player, 2321, 7364));
    at(player, st, 4, () => {
      const v2 = spawn(player, st, VENATOR_2, 2320, 7377, 0, [2320, 7376, 0]);
      st.venator2 = v2;
      steps(player, st, v2, [[2320, 7375], [2320, 7373], [2320, 7371], [2320, 7369]], true);
    });
    at(player, st, 10, () => { face(st.venator2, 2326, 7366); sound(player, 11931); });
    const poll = () => {
      if (active.get(player) !== st) return;
      const now = api.core.World.getProcessCycle();
      const dialogueOpen = player.getDialogueManager?.()?.isActive?.();
      if (now - st.growledAt >= 16 && !dialogueOpen) { portalFinish(player, st); return; }
      Scenes.later(player, 1, poll);
    };
    Scenes.later(player, 1, poll);
  }

  function portalFinish(player, st) {
    if (active.get(player) !== st) return;
    st.finishing = true;
    walkPlayer(player, st, [[2327, 7364], [2327, 7362], [2327, 7361]], true);
    steps(player, st, st.venator5, [[2323, 7364], [2325, 7364], [2327, 7363], [2327, 7361]], true);
    steps(player, st, st.venator2, [[2321, 7367], [2321, 7365], [2323, 7363], [2324, 7361], [2325, 7361]], true);
    camArc(player, 2330, 7368, 2329, 7369, 320, 120, "linear");
    camRotateTo(player, 2330, 7360, 120, 120, "linear");
    at(player, st, 2, () => sound(player, 56, 25));
    at(player, st, 5, () => Scenes.fade(player, true, 50));
    at(player, st, 7, () => {
      sender(player).closeSubInterface?.(OVERLAY_UID);
      const was = active.get(player);
      if (was === st) {
        active.delete(player);
        for (const npc of st.actors.splice(0)) if (npc?.isRegistered?.()) api.removeNpc(npc);
        for (const object of st.locs.splice(0)) removeLoc(player, object);
        if (typeof player.getMovementQueue === "function") Scenes.controls(player, false);
        sender(player).sendCameraReset?.();
        player.moveTo(new Location(2341, 7372, 0));
        face(player, 2341, 7373);
        if (!st.callbacksDone) { st.callbacksDone = true; castleArrived(player); }
      }
    });
  }

  // ---------------------------------------------------------- 94 -> 98: forest ambush
  function forestAmbush(player) {
    if (!player) return;
    const st = begin(player, "ambush");
    camShakes(player, 0);
    song(player, 147);
    player.moveTo(new Location(2991, 7828, 0));
    face(player, 2991, 7820);
    const lowerniel = spawn(player, st, LOWERNIEL_NOSPEAR, 2990, 7813, 0, [2990, 7814, 0]);
    st.lowerniel = lowerniel;
    at(player, st, 1, () => { camTo(player, 2996, 7818, 400); camLook(player, 2990, 7825, 100); });
    at(player, st, 2, () => {
      Scenes.fade(player, false, 50);
      walkPlayer(player, st, [[2991, 7826], [2991, 7825], [2991, 7824], [2991, 7823], [2991, 7822]]);
    });
    at(player, st, 6, () => {
      camArc(player, 2996, 7823, 2992, 7827, 360, 300, "ease_in_out_sine");
      camRotateTo(player, 2995, 7809, -20, 300, "ease_in_out_sine");
    });
    at(player, st, 12, () => { steps(player, st, lowerniel, [[2990, 7814]]); song(player, 871); });
    at(player, st, 14, () => steps(player, st, lowerniel, [[2990, 7815]]));
    at(player, st, 16, () => steps(player, st, lowerniel, [[2990, 7816]]));
    at(player, st, 18, () => { steps(player, st, lowerniel, [[2990, 7817]]); face(lowerniel, 2991, 7822); });
    return st;
  }

  function ambushAttack(player) {
    const st = active.get(player);
    if (!st || st.name !== "ambush") return;
    anim(st.lowerniel, 14362);
    st.lowerniel?.setNpcTransformationId?.(LOWERNIEL_BRIDGE);
    st.aranei = [
      spawn(player, st, 16065, 2990, 7828, 0, [2990, 7820, 0]),
      spawn(player, st, 16079, 2993, 7828, 0, [2993, 7820, 0]),
      spawn(player, st, 16069, 2992, 7828, 0, [2992, 7820, 0]),
    ].filter(Boolean);
    for (const npc of st.aranei) steps(player, st, npc, [[npc.getLocation().getX(), 7826], [npc.getLocation().getX(), 7824], [npc.getLocation().getX(), 7822], [npc.getLocation().getX(), 7820]], true);
    anim(st.aranei[2], 14096);
    song(player, 668);
    camArc(player, 2995, 7822, 2992, 7817, 500, 240, "ease_out_sine");
    camRotateBy(player, 40, -944, 240, "ease_out_sine");
    const dodge = [3885, 3887, 3886];
    for (let i = 0; i < 15; i++) at(player, st, i * 2, () => gfx(st.lowerniel, dodge[i % 3], 20));
  }

  function ambushEnd(player) {
    const st = active.get(player);
    if (!st || st.name !== "ambush") return;
    st.finishing = true;
    Scenes.fade(player, true, 50);
    at(player, st, 2, () => {
      for (const npc of [...(st.aranei ?? [])]) removeActor(st, npc);
      if (st.lowerniel) removeActor(st, st.lowerniel);
      // The reveal scene (hallowed preparations) opens on the palace steps.
      const reveal = { name: "reveal", actors: [], locs: [], callbacksDone: true, closedTicks: 0, finishing: false, heldWalk: null };
      active.set(player, reveal);
      watch(player, reveal);
      player.moveTo(new Location(2975, 7713, 0));
      face(player, 2975, 7720);
      camTo(player, 2970, 7698, 1230); camLook(player, 2978, 7709, 410);
      Scenes.fade(player, false, 80);
    });
  }

  function revealPan(player) {
    const st = active.get(player);
    if (!st || st.name !== "reveal") return;
    camArc(player, 2971, 7720, 2975, 7725, 860, 570, "ease_out_sine");
    camRotateBy(player, 4, 1024, 570, "ease_out_sine");
    at(player, st, 6, () => song(player, 883));
    at(player, st, 8, () => walkPlayer(player, st, [[2975, 7716], [2975, 7719], [2975, 7722]]));
  }

  // ---------------------------------------------------------- 114 -> 116: bridge lineup
  function bridgeLineup(player) {
    if (!player || active.get(player)?.name === "lineup") return;
    const st = begin(player, "lineup");
    // p2 ticks 1902-1903 teleport the player to the bridge (2975,7680) for the lineup;
    // the scene ends there, where the siege starts.
    player.moveTo(new Location(2975, 7680, 0));
    // Timed finish: the incineration plays out whether or not its narration talk is open.
    st.timedFinish = true;
    song(player, 877);
    camTo(player, 2963, 7692, 1000); camLook(player, 2975, 7678, 200);
    at(player, st, 1, () => {
      camArc(player, 2963, 7703, 2964, 7709, -300, 600, "ease_out_sine");
      camRotateBy(player, 64, 128, 600, "ease_out_sine");
      Scenes.fade(player, false, 50);
    });
    st.line = LINEUP.map(([id, x, y], i) => {
      const npc = spawn(player, st, id, x, Math.min(y + 2, 7710), 0, [x, y + 8, 0]);
      anim(npc, i % 6 === 5 ? 14093 : 14094);
      return npc;
    }).filter(Boolean);
    const burst = (atTick, list) => at(player, st, atTick, () => { for (const [id, d] of list) sound(player, id, d); });
    burst(102, [[11709, 20], [11685, 44], [11686, 54], [11687, 62]]);
    at(player, st, 100, () => {
      st.lowerniel = spawn(player, st, LOWERNIEL_NOSPEAR, 2974, 7718, 0, [2974, 7712, 0]);
      anim(st.lowerniel, 14361);
      steps(player, st, st.lowerniel, [[2974, 7717], [2974, 7716], [2974, 7715], [2974, 7714], [2974, 7713], [2974, 7712]]);
    });
    at(player, st, 117, () => {
      camArc(player, 2979, 7698, 2989, 7705, 300, 390, "linear");
      camRotateBy(player, 62, 1176, 1350, "ease_out_sine");
    });
    at(player, st, 108, () => {
      if (st.lowerniel) removeActor(st, st.lowerniel);
      st.lowerniel = spawn(player, st, LOWERNIEL_BRIDGE, 2974, 7712, 0, [2974, 7700, 0]);
      gfx(st.lowerniel, 3946); anim(st.lowerniel, 14355);
      camCycles(player, 2975, 7698, 80, 360, "linear", true);
      burst(0, [[11746, 54], [11746, 67], [11746, 79], [11696, 86], [11693, 88], [11681, 158]]);
    });
    const kill = (idxs, seq, spot) => {
      for (const i of idxs) {
        const npc = st.line[i];
        if (!npc) continue;
        if (spot) gfx(npc, spot);
        anim(npc, seq);
        at(player, st, 3, () => removeActor(st, npc));
      }
    };
    at(player, st, 110, () => kill([0, 1, 2], 14087));
    at(player, st, 115, () => kill([10, 12], 8644, 1813));
    at(player, st, 116, () => kill([13], 14087));
    at(player, st, 120, () => kill([14, 15, 16, 17, 18], 14088, 3881));
    at(player, st, 122, () => kill([19, 20], 14088, 3881));
    at(player, st, 124, () => kill([21], 14088, 3881));
    at(player, st, 125, () => camArc(player, 2989, 7705, 2967, 7708, 400, 1350, "ease_out_sine"));
    at(player, st, 126, () => { kill([22], 14088); kill([23], 14087); });
    at(player, st, 128, () => kill([24], 14088));
    at(player, st, 131, () => {
      if (st.lowerniel) removeActor(st, st.lowerniel);
      st.lowerniel = spawn(player, st, LOWERNIEL_BRIDGE, 2974, 7697, 0, [2974, 7700, 0]);
      gfx(st.lowerniel, 3947); gfx(st.lowerniel, 3948); gfx(st.lowerniel, 3949);
      burst(0, [[11670, 35], [11692, 89], [11666, 135], [11665, 146], [11662, 193], [11663, 245], [11671, 341], [11693, 390], [11671, 456], [11751, 516], [11752, 525], [11750, 531], [11692, 576], [11664, 610], [11661, 619], [11693, 661], [11680, 727], [11683, 767], [11684, 820], [11662, 857], [11679, 890], [11668, 895]]);
    });
    at(player, st, 142, () => kill([25, 26], 14088));
    at(player, st, 144, () => kill([27], 14088));
    at(player, st, 146, () => kill([28], 14088));
    at(player, st, 148, () => kill([29], 14088));
    at(player, st, 150, () => kill([30], 14088));
    at(player, st, 152, () => kill([31], 14088));
    at(player, st, 154, () => kill([32], 14088));
    at(player, st, 163, () => {
      if (st.lowerniel) removeActor(st, st.lowerniel);
      st.lowerniel = spawn(player, st, LOWERNIEL_BRIDGE, 2974, 7698, 0, [2974, 7700, 0]);
      camTo(player, 2968, 7700, 1290); camLook(player, 2976, 7697, 90);
    });
    at(player, st, 191, () => end(player, "finish"));
    return st;
  }

  // ---------------------------------------------------------- 116 -> 120: bridge fall-back
  function bridgeFallback(player) {
    if (!player) return;
    // Already playing (a reopened talk): re-assert the hold, in case something released
    // the controls under the live scene (the gathering reset on login used to).
    if (active.get(player)?.name === "fallback") {
      if (typeof player.getMovementQueue === "function") Scenes.controls(player, true, true);
      return;
    }
    const st = begin(player, "fallback");
    camShakes(player, 0);
    sender(player).sendCameraUnlock?.(true);
    song(player, 872);
    st.lowerniel = spawn(player, st, LOWERNIEL_BRIDGE, 2974, 7698, 0, [2975, 7683, 0]);
    st.sarei = spawn(player, st, SAREI_CUTSCENE, 2978, 7683, 0, [2975, 7690, 0]);
    gfx(st.lowerniel, 3952);
    camTo(player, 2969, 7678, 550); camLook(player, 2975, 7681, 150);
    at(player, st, 1, () => Scenes.fade(player, false, 50));
    at(player, st, 4, () => anim(st.sarei, 14092));
    return st;
  }

  function fallbackBarrier(player) {
    const st = active.get(player);
    if (!st || st.name !== "fallback") return;
    anim(st.lowerniel, 14367);
    camTo(player, 2968, 7695, 1290); camLook(player, 2976, 7698, 90);
    at(player, st, 3, () => {
      anim(st.sarei, 14103);
      camTo(player, 2969, 7678, 550); camLook(player, 2975, 7681, 150);
    });
    at(player, st, 5, () => camCycles(player, 2975, 7677, 210, 210, "ease_in_out_sine"));
  }

  function fallbackInside(player) {
    const st = active.get(player);
    if (!st || st.name !== "fallback") return;
    Scenes.fade(player, true, 50);
    at(player, st, 3, () => {
      camTo(player, 3160, 7850, 320); camLook(player, 3174, 7857, 20);
      sender(player).sendCameraSkybox?.(61349);
    });
    at(player, st, 4, () => Scenes.fade(player, false, 50));
    at(player, st, 6, () => {
      camArc(player, 3167, 7851, 3168, 7853, 320, 300, "ease_out_sine");
      camLookCycles(player, 3168, 7860, 140, 300, "ease_out_sine");
    });
    at(player, st, 10, () => song(player, 147));
  }

  function fallbackRubble(player) {
    const st = active.get(player);
    if (!st || st.name !== "fallback") return;
    const burstSounds = [[11629, 0], [11629, 20], [11767, 32], [11768, 38], [11765, 39], [11766, 41], [2813, 50], [11629, 65], [11631, 80], [11767, 92], [11768, 98], [11765, 99], [11766, 101], [2813, 110], [11631, 140], [11767, 122], [11768, 128], [11765, 129], [11766, 131], [2813, 140], [11631, 170]];
    for (const [id, d] of burstSounds) sound(player, id, d);
    at(player, st, 11, () => song(player, 873));
    for (let i = 0; i < 4; i++) {
      at(player, st, 11 + i * 3, () => {
        for (let axis = 0; axis < 3; axis++) sender(player).sendCameraShake?.(axis, 2, 0, 0);
        sound(player, 1678);
      });
      at(player, st, 12 + i * 3, () => { for (let axis = 0; axis < 3; axis++) sender(player).sendCameraShake?.(axis, 0, 0, 0); });
    }
    at(player, st, 16, () => camCycles(player, 3168, 7844, 450, 630, "ease_out_sine"));
  }

  function fallbackEfaritay(player) {
    const st = active.get(player);
    if (!st || st.name !== "fallback") return;
    const efaritay = spawn(player, st, EFARITAY_WEAPON, 3168, 7855, 1, [3168, 7859, 1]);
    steps(player, st, efaritay, [[3168, 7857, 1], [3168, 7859, 1]]);
    st.efaritay = efaritay;
  }

  function fallbackBarrierDone(player) {
    const st = active.get(player);
    if (!st || st.name !== "fallback") return;
    st.finishing = true;
    at(player, st, 5, () => end(player, "finish"));
  }

  /** "drakan-s-siege-going-outside" cuts: to Veliaf in the hall, then the throne room (p2 ticks 1869-1899). */
  function outsideVeliaf(player) {
    let st = active.get(player);
    if (!st || st.name !== "outside") st = begin(player, "outside");
    Scenes.fade(player, true, 80);
    at(player, st, 3, () => { sender(player).sendCameraSkybox?.(61349); camTo(player, 3168, 7836, 250); camLook(player, 3168, 7846, 80); });
    at(player, st, 4, () => Scenes.fade(player, false, 50));
  }

  function outsideThrone(player) {
    const st = active.get(player);
    if (!st || st.name !== "outside") return;
    Scenes.fade(player, true, 80);
    at(player, st, 4, () => { camTo(player, 3166, 7840, 440); camLook(player, 3167, 7836, 220); });
    at(player, st, 5, () => Scenes.fade(player, false, 50));
  }

  /** Transcript action dispatch (wired by the quest file at the top of its action handler). */
  function step(player, stepId) {
    if (!player || !stepId) return false;
    switch (stepId) {
      case "ikSyAR": portalThrough(player); return true;
      case "-ULTml": portalVomit(player); return true;
      case "TZEpEo": portalGrowl(player); return true;
      case "iPqujl": forestAmbush(player); return true;
      case "kfvYPl": ambushAttack(player); return true;
      case "0I1l4O": ambushEnd(player); return true;
      case "_JIwUi": revealPan(player); return true;
      case "P8i6Tl": end(player, "finish"); return true;
      case "uGa_sw": outsideVeliaf(player); return true;
      case "IW2ej3": outsideThrone(player); return true;
      case "27gLke": bridgeLineup(player); return true;
      case "4RPoGA": if (!active.get(player) || active.get(player).name !== "lineup") siegeStart(player); return true;
      case "vqg4qO": fallbackBarrier(player); return true;
      case "N8FHxy": fallbackInside(player); return true;
      case "SwY6SP": fallbackRubble(player); return true;
      case "MHmzhp": fallbackEfaritay(player); return true;
      case "zJ8TVn": fallbackBarrierDone(player); return true;
      default: return false;
    }
  }

  return { step, reset, inScene, portalThrough, forestAmbush, bridgeLineup, bridgeFallback, active };
};
