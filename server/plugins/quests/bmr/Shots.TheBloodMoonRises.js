/**
 * The Blood Moon Rises: the captured camera shots for the quest's dialogue beats (RSProx
 * Blood_moon_rises_p1-p5 and unlabelled/rsprox-4288-rev239). Each beat here is the exact
 * packet sequence the capture sends around one transcript scene: script 948 fades
 * (overlay 174), cutscene_status (542) with the minimap and side tabs, cam_moveto/lookat at
 * rate 232/100, timed moves, arcs and rotateby/rotateto, skyboxes, and the camera reset.
 * Tick offsets are relative to the line or step that opens the beat in the capture; the
 * actors and dialogue are the quest's own (followers, castle actors, transcripts), staged
 * here only where the capture teleports the player and spawns cutscene-only actors
 * (the Efaritay portal talk and the roof monologue). The capture also teleports the
 * player for the distant cuts the camera cannot see from where the player stands —
 * the Safalaan cells, the blood stockpile's foyer and Sangvesti cuts, the bridge
 * crossing, the First Blood escape to the camp and the theatre plan — so those beats
 * stage the player at the captured tile, follow the capture's later teleports, and
 * put the player back where the beat found them when it ends or is stopped (a death
 * leaves them to the wake logic instead).
 *
 * Every fade-out is paired with a fade-in, and releasing a shot closes the fade
 * overlay if it is still mounted, so no beat can leave the screen black.
 *
 * A shot is keyed to its own token, not the player, so another reset cancelling the
 * player's tasks cannot strand the camera: every callback first checks the shot is still
 * the player's live one. Logout stops a shot (releasing controls, camera and any staging
 * actors, and putting a teleported player back where the shot found them); death stops it
 * without the move back, leaving the player to the wake logic. The quest also stops a
 * shot at the step that hands its dialogue over to gameplay.
 */
module.exports = function createBloodMoonShots({ api, Scenes }) {
  const { Location } = api.core;
  /** Players with a live shot: player -> { token, actors, returnTile, cutscene, skybox } */
  const live = new Map();

  function senderOf(player) { return player.getPacketSender(); }

  /** A rate move/look pair, exactly as captured (rate 232, rate2 100). */
  function shot(player, move, look) {
    Scenes.camera(player, move, look);
  }

  /** A timed move to `cycles` (cam_moveto_cycles), optionally with a height-relative look. */
  function shotCycles(player, [x, y, height], cycles, { easing = "linear", ignoreTerrain = true, heightRelative = false, look = null, lookCycles = null } = {}) {
    const sender = senderOf(player);
    sender.sendCameraMoveTo(x, y, height, { cycles: Math.max(1, cycles), easing, ignoreTerrain, heightRelative });
    if (look) sender.sendCameraLookAt(look[0], look[1], look[2],
      lookCycles ? { cycles: Math.max(1, lookCycles), easing, ignoreTerrain, heightRelative: !!lookCycles.heightRelative }
        : { cycles: Math.max(1, cycles), easing, ignoreTerrain, heightRelative });
  }

  function arc(player, { centre, destination, height, cycles, easing = "ease_out_sine", rotateBy = null, rotateTo = null }) {
    const sender = senderOf(player);
    // The arc encoder has no height-relative flag; every captured arc ignores terrain.
    sender.sendCameraMoveArc(centre[0], centre[1], destination[0], destination[1], height, Math.max(1, cycles), easing, true);
    if (rotateBy) sender.sendCameraRotateBy(rotateBy[0], rotateBy[1], Math.max(1, cycles), rotateBy[2] ?? easing);
    if (rotateTo) sender.sendCameraRotateToCoordinate(rotateTo[0], rotateTo[1], rotateTo[2], Math.max(1, cycles), easing);
  }

  function runEvent(player, event) {
    const sender = senderOf(player);
    if (event.cam) shot(player, event.cam[0], event.cam[1]);
    if (event.camCycles) shotCycles(player, event.camCycles[0], event.camCycles[1], event.camCycles[2] ?? {});
    if (event.arc) arc(player, event.arc);
    if (event.rotateByEvent) sender.sendCameraRotateBy(event.rotateByEvent[0], event.rotateByEvent[1], Math.max(1, event.rotateByEvent[2]), event.rotateByEvent[3] ?? "linear");
    if (event.skybox !== undefined) sender.sendCameraSkybox(event.skybox);
    if (event.unlock !== undefined) sender.sendCameraUnlock(event.unlock);
    if (event.fadeOut !== undefined) Scenes.fade(player, true, event.fadeOut[0] ?? 50, event.fadeOut[1] ?? 255);
    if (event.fadeIn !== undefined) Scenes.fade(player, false, event.fadeIn[0] ?? 50, event.fadeIn[1] ?? 255);
    if (event.teleportTo) player.moveTo(new Location(event.teleportTo[0], event.teleportTo[1], event.teleportTo[2] ?? player.getLocation().getZ()));
    if (event.shakeClear) for (let axis = 0; axis < 5; axis++) sender.sendCameraShake(axis, 0);
  }

  /** Releases a shot early (death, logout, or the step that takes over): no fade-out tail. */
  function release(player, state, { moveBack = true } = {}) {
    if (live.get(player) !== state) return;
    live.delete(player);
    for (const npc of state.actors) if (npc?.isRegistered?.()) api.removeNpc(npc);
    if (state.skybox) senderOf(player).sendCameraSkybox(-1);
    // A fade-out still mounted would leave the screen black: close it on every way out.
    if (state.fadeOpen) { state.fadeOpen = false; Scenes.closeFade(player); }
    if (state.cutscene) Scenes.controls(player, false);
    senderOf(player).sendCameraReset();
    if (moveBack && state.returnTile) {
      const at = player.getLocation?.();
      // Only take the player back while they still stand where the shot staged them;
      // one another system has since moved (a fight area, the forest copy) stays there.
      const staged = state.stagedTile;
      const stillStaged = !staged || (at && at.getX() === staged.x && at.getY() === staged.y && at.getZ() === staged.z);
      if (stillStaged && at && (at.getX() !== state.returnTile.x || at.getY() !== state.returnTile.y || at.getZ() !== state.returnTile.z)) {
        player.moveTo(new Location(state.returnTile.x, state.returnTile.y, state.returnTile.z));
      }
    }
  }

  function stop(player, options = {}) {
    const state = player && live.get(player);
    if (state) release(player, state, options);
  }

  /**
   * Plays one captured beat. `spec.events` are { at, ... } tick offsets; `spec.duration`
   * is the capture's reset tick. Options: `cutscene` (hold controls and cutscene_status),
   * `fadeOutFirst` (the capture fades out before the camera moves), `teleport` [x,y,z]
   * staging with `actors` [[npcId, x, y, z, faceAngle?]] spawned there, `events` that may
   * carry `teleportTo` [x,y,z] for the capture's later teleports, and `keep`
   * (camera only: no controls, no reset at the end — the caller releases the shot itself).
   */
  function play(player, key, spec) {
    // A stand-in player without a movement queue (unit tests) cannot be held or filmed.
    if (!player?.getPacketSender || !player?.getLocation || typeof player.getMovementQueue !== "function") return null;
    stop(player);
    const state = { key, token: {}, actors: [], cutscene: spec.cutscene === true,
      skybox: false, fadeOpen: false, returnTile: null, stagedTile: null };
    live.set(player, state);
    if (spec.teleport) {
      const at = player.getLocation();
      state.returnTile = { x: at.getX(), y: at.getY(), z: at.getZ() };
      state.stagedTile = { x: spec.teleport[0], y: spec.teleport[1], z: spec.teleport[2] ?? at.getZ() };
      player.moveTo(new Location(spec.teleport[0], spec.teleport[1], spec.teleport[2] ?? at.getZ()));
      for (const [id, x, y, z = 0] of spec.actors ?? []) {
        const npc = api.spawnNpc({ id, x, y, z, wanderRadius: 0, owner: player, ownerOnly: true });
        if (npc) { npc.setScriptedMovement?.(true); state.actors.push(npc); }
      }
    }
    if (spec.fadeOutFirst) Scenes.fade(player, true, spec.fadeCycles ?? 50, spec.fadeAlpha ?? 255);
    if (spec.fadeOutFirst) state.fadeOpen = true;
    if (state.cutscene) Scenes.controls(player, true, true);
    const alive = () => live.get(player) === state && player.isRegistered?.() !== false;
    for (const event of spec.events ?? []) {
      if (event.skybox !== undefined) state.skybox = event.skybox !== -1;
      Scenes.later(state.token, event.at, () => {
        if (!alive()) return;
        if (event.fadeOut !== undefined) state.fadeOpen = true;
        if (event.fadeIn !== undefined) state.fadeOpen = false;
        if (event.teleportTo) state.stagedTile = { x: event.teleportTo[0], y: event.teleportTo[1], z: event.teleportTo[2] ?? player.getLocation().getZ() };
        runEvent(player, event);
      });
    }
    if (!spec.keep && Number.isFinite(spec.duration)) {
      Scenes.later(state.token, spec.duration, () => { if (alive()) release(player, state); });
    }
    return state;
  }

  api.onPlayerLogout(({ player } = {}) => stop(player));
  api.onPlayerDeath(({ player } = {}) => stop(player, { moveBack: false }));
  api.onCustomEvent("teleport:landed", ({ player } = {}) => { if (player) stop(player, { moveBack: false }); });

  const R = { rate: 232, rate2: 100 };
  /** The captured beats, keyed by the quest's staging name. Offsets from the opening line/step. */
  const BEATS = {
    // p1:6712 (ticks 255-302): the empty hideout, then Ivan found by the shrine.
    hideout: {
      cutscene: true, fadeOutFirst: true, duration: 49,
      events: [
        { at: 2, cam: [[3597, 9617, 370], [3602, 9610, 369]] },
        { at: 4, fadeIn: [50] },
        { at: 45, fadeOut: [50] },
        { at: 47, fadeIn: [50] },
        { at: 47, unlock: false },
      ],
    },
    // p1:20514 (ticks 1152-1154): Roy's pub greeting, a two-tick camera dip, no cutscene state.
    royPub: {
      duration: 2,
      events: [{ at: 0, cam: [[3749, 3299, 460], [3746, 3299, 80]] }],
    },
    // p1:71063 (ticks 4867-4913): finding Safalaan and Vanescula in the north cells.
    safalaanCells: {
      // p1 tick 4867 teleports the player into the cells (2566,7395); back at the door at the end.
      cutscene: true, fadeOutFirst: true, teleport: [2566, 7395, 0], duration: 48,
      events: [
        { at: 1, cam: [[2577, 7396, 550], [2560, 7397, 150]] },
        { at: 2, fadeIn: [50] },
        { at: 44, fadeOut: [50] },
        { at: 46, fadeIn: [50] },
        { at: 46, unlock: false },
      ],
    },
    // p1:87581 (ticks 6169-6396): the blood stockpile, the foyer, the cells ("What's it to be
    // then, brother?", 4288:160764) and the cut to Sangvesti — one continuous cutscene.
    stockpile: {
      // The capture teleports the player with each cut: into the stockpile room (2534,7378,
      // tick 6169), to the foyer (2318,7374, tick 6213), then Sangvesti (2576,7838, tick 6318;
      // 2611,7837, tick 6336). Release puts them back at the stockpile for the way out.
      cutscene: true, fadeOutFirst: true, teleport: [2534, 7378, 0], duration: 229,
      events: [
        { at: 1, cam: [[2535, 7377, 460], [2535, 7384, 459]] },
        { at: 2, fadeIn: [50] },
        { at: 17, arc: { centre: [2539, 7382], destination: [2537, 7388], height: 460, cycles: 150, easing: "linear", rotateBy: [0, 928, "linear"] } },
        { at: 42, fadeOut: [50] },
        { at: 44, teleportTo: [2318, 7374, 0] },
        { at: 46, cam: [[2327, 7364, 620], [2326, 7374, 35]] },
        { at: 47, fadeIn: [50] },
        { at: 67, arc: { centre: [2330, 7367], destination: [2331, 7371], height: 505, cycles: 450, rotateTo: [2317, 7364, 305] } },
        { at: 106, cam: [[2321, 7371, 280], [2332, 7371, 140]] },
        { at: 114, cam: [[2325, 7364, 280], [2323, 7375, 100]] },
        { at: 128, arc: { centre: [2321, 7367], destination: [2320, 7371], height: 310, cycles: 450, rotateTo: [2335, 7364, 90] } },
        { at: 146, fadeOut: [80] },
        { at: 149, teleportTo: [2576, 7838, 0] },
        { at: 155, cam: [[2617, 7817, 910], [2611, 7821, 790]] },
        { at: 156, fadeIn: [110] },
        { at: 167, camCycles: [[2617, 7817, 760], 360, { easing: "ease_out_sine" }] },
        { at: 167, teleportTo: [2611, 7837, 0] },
        { at: 167, arc: null, rotateByEvent: [90, -116, 360, "ease_out_sine"] },
        { at: 188, fadeOut: [50] },
        { at: 191, cam: [[2629, 7821, 650], [2633, 7822, 400]] },
        { at: 193, fadeIn: [50] },
        { at: 198, rotateByEvent: [56, 216, 210, "linear"] },
        { at: 225, fadeOut: [50] },
        { at: 227, fadeIn: [50] },
        { at: 227, unlock: false },
      ],
    },
    // p1:100182 (ticks 6971-6979): the blacksmith door in Sangvesti, a brief camera dip.
    blacksmith: {
      duration: 8,
      events: [
        { at: 0, cam: [[2575, 7807, 450], [2581, 7812, 380]] },
        { at: 3, arc: { centre: [2574, 7808], destination: [2573, 7810], height: 100, cycles: 120, rotateTo: [2587, 7807, 0], heightRelative: true } },
      ],
    },
    // p1:103132 (ticks 7165-7273): "We shouldn't waste any more time here" — the bridge
    // crossing and the ruined village parley.
    bridge: {
      // p1 teleports the player to the bridge head (2635,7825, tick 7165), across to the
      // far side (2696,7818, tick 7178) and to the village end (2710,7839, tick 7273).
      cutscene: true, fadeOutFirst: true, teleport: [2635, 7825, 0], duration: 110,
      events: [
        { at: 1, cam: [[2626, 7824, 550], [2641, 7824, 50]] },
        { at: 2, fadeIn: [50] },
        { at: 11, fadeOut: [50] },
        { at: 13, teleportTo: [2696, 7818, 0] },
        { at: 14, cam: [[2708, 7835, 200], [2697, 7825, 100]] },
        { at: 16, fadeIn: [80] },
        { at: 36, fadeOut: [50] },
        { at: 39, cam: [[2708, 7845, 200], [2708, 7838, 100]] },
        { at: 41, fadeIn: [50] },
        { at: 44, arc: { centre: [2704, 7840], destination: [2706, 7832], height: 460, cycles: 450, easing: "ease_in_out_sine", rotateBy: [59, 904, "ease_in_out_sine"] } },
        { at: 106, fadeOut: [50] },
        { at: 107, teleportTo: [2710, 7839, 0] },
        { at: 108, fadeIn: [50] },
        { at: 108, unlock: false },
      ],
    },
    // 4288:226309 (ticks 19445-19510): the First Blood escape into the forest and the camp.
    // Tick 19445 unlocks pitch before the opening move/look, the +12 arc and the -48 tilt.
    firstBloodEscape: {
      // 4288 teleports the player out of the arena (2718,7852, tick 19446) and to the
      // camp clearing (2960,7814, tick 19486; 2960,7820, tick 19510) for the second cut.
      cutscene: true, fadeOutFirst: true, teleport: [2718, 7852, 0], duration: 67,
      events: [
        { at: 0, unlock: true },
        { at: 1, cam: [[2723, 7848, 310], [2715, 7855, 20]] },
        { at: 2, fadeIn: [50] },
        { at: 12, arc: { centre: [2718, 7849], destination: [2716, 7852], height: 600, cycles: 300, rotateTo: [2731, 7848, 200] } },
        { at: 23, rotateByEvent: [-48, 0, 390, "ease_out_sine"] },
        { at: 37, fadeOut: [110] },
        { at: 41, teleportTo: [2960, 7814, 0] },
        { at: 42, cam: [[2966, 7824, 390], [2958, 7817, 90]] },
        { at: 44, fadeIn: [50] },
        { at: 63, fadeOut: [50] },
        { at: 65, teleportTo: [2960, 7820, 0] },
        { at: 65, fadeIn: [50] },
        { at: 65, unlock: false },
      ],
    },
    // p3:12758 (ticks 381-392): the hall shield door as Lowerniel breaks through.
    shieldDoor: {
      cutscene: true, duration: 11,
      events: [{ at: 0, cam: [[3168, 7854, 290], [3168, 7858, 190]] }],
    },
    // p3:51507 first half (ticks 1668-1732): "The portal is ready, my lady!" in the hall.
    portalReady: {
      cutscene: true, fadeOutFirst: true, duration: 66,
      events: [
        { at: 1, cam: [[3170, 7844, 320], [3168, 7851, 120]] },
        { at: 2, fadeIn: [50] },
        { at: 5, arc: { centre: [3173, 7851], destination: [3169, 7855], height: 500, cycles: 210, easing: "ease_in_out_sine", rotateBy: [74, 896, "ease_in_out_sine"] } },
        { at: 23, cam: [[3176, 7836, 290], [3159, 7830, 15]] },
        { at: 41, cam: [[3168, 7828, 350], [3168, 7837, 100]] },
        { at: 53, cam: [[3169, 7835, 315], [3168, 7830, 215]] },
        { at: 64, fadeOut: [0] },
        { at: 66, fadeIn: [50] },
      ],
    },
    // p3:51507 second half / 4288:345387 (ticks 1740-1840): the Haunted Woods overlook.
    hauntedWoods: {
      cutscene: true, duration: 104,
      events: [
        { at: 0, skybox: 61354 },
        { at: 0, cam: [[3603, 3408, 600], [3603, 3418, 30]] },
        { at: 1, fadeIn: [110] },
        { at: 34, arc: { centre: [3597, 3411], destination: [3593, 3417], height: 270, cycles: 360, rotateTo: [3613, 3408, 600] } },
        { at: 56, cam: [[3610, 3419, 600], [3614, 3425, 150]] },
        { at: 75, cam: [[3601, 3409, 700], [3603, 3415, 250]] },
        { at: 96, fadeOut: [50] },
        { at: 98, fadeIn: [50] },
        { at: 100, unlock: false },
      ],
    },
    // p3:74280 (ticks 2856-2878): Sugadinti's plan inside the Theatre entrance.
    theatrePlan: {
      // p3 tick 2856 teleports the player from Burgh de Rott (3669,3219) to the Theatre
      // entrance (3166,7972; 3167,7977 at tick 2878), where the camera films.
      cutscene: true, fadeOutFirst: true, fadeAlpha: 200, teleport: [3166, 7972, 0], duration: 24,
      events: [
        { at: 1, cam: [[3167, 7967, 610], [3167, 7983, 80]] },
        { at: 2, fadeIn: [50] },
        { at: 20, fadeOut: [50] },
        { at: 22, teleportTo: [3167, 7977, 0] },
        { at: 22, fadeIn: [50] },
        { at: 22, unlock: false },
      ],
    },
    // p4:24860 (ticks 970-1030): "Excellent work, my child" after the Theatre.
    excellentWork: {
      cutscene: true, fadeOutFirst: true, duration: 62,
      events: [
        { at: 1, cam: [[3157, 7968, 660], [3167, 7968, 659]] },
        { at: 2, fadeIn: [50] },
        { at: 58, fadeOut: [50] },
        { at: 60, fadeIn: [50] },
        { at: 60, unlock: false },
      ],
    },
    // p4:35878 + p4:36677 (ticks 1424-1500): Veliaf outside the old lab, then the lab reveal.
    labReveal: {
      cutscene: true, fadeOutFirst: true, duration: 78,
      events: [
        { at: 0, skybox: 61349 },
        { at: 1, cam: [[2963, 7456, 460], [2975, 7456, 40]] },
        { at: 2, fadeIn: [50] },
        { at: 52, cam: [[2969, 7462, 320], [2974, 7452, 15]] },
        { at: 74, fadeOut: [50] },
        { at: 76, fadeIn: [50] },
        { at: 76, unlock: false },
      ],
    },
    // p5:66141 (ticks 2429-2488): the Wyrd at 10% — "Please... I can't control it!"
    wyrdTenPercent: {
      // Camera only: startWyrdEnding holds the player for its mandatory talk, and this
      // shot's end must not hand the controls back underneath it.
      fadeOutFirst: true, duration: 63,
      events: [
        { at: 3, cam: [[2967, 7461, 340], [2974, 7451, 40]] },
        { at: 4, fadeIn: [50] },
        { at: 20, fadeOut: [50] },
        { at: 24, cam: [[2966, 7461, 240], [2968, 7455, 60]] },
        { at: 26, fadeIn: [50] },
        { at: 59, fadeOut: [50] },
        { at: 61, fadeIn: [50] },
        { at: 61, unlock: false },
      ],
    },
    // p5:67322 (ticks 2540-2546): the broken fence, a brief camera dip when it is inspected.
    brokenFence: {
      duration: 6,
      events: [
        { at: 0, cam: [[3558, 3309, 440], [3561, 3323, 440]] },
        { at: 2, fadeOut: [50] },
        { at: 4, fadeIn: [50] },
      ],
    },
    // p5:71511 (ticks 2775-2840): Razvan in the Burgh pub — "Is it... true?"
    razvan: {
      cutscene: true, fadeOutFirst: true, duration: 67,
      events: [
        { at: 1, cam: [[3484, 3234, 500], [3497, 3238, 300]] },
        { at: 2, fadeIn: [50] },
        { at: 62, fadeOut: [50] },
        { at: 64, fadeIn: [50] },
        { at: 65, unlock: false },
      ],
    },
    // 4288:429164 (ticks 29926-29966): "No matter, Sugadinti" — the gathering arc before the
    // fight release. Camera only: the gathering scene owns the controls and releases them.
    gatheringArc: {
      keep: true,
      events: [
        { at: 0, arc: { centre: [3563, 3356], destination: [3562, 3358], height: 580, cycles: 300 } },
        { at: 23, cam: [[3570, 3350, 340], [3568, 3359, 90]] },
        { at: 38, fadeOut: [50] },
        { at: 40, fadeIn: [50] },
        { at: 40, unlock: false },
      ],
    },
    // p5:98541 (ticks 3736-3771): "You... Are you sure?" — Efaritay and the injured Wyrd are
    // staged in the castle room (player teleports there as captured, and back at the end).
    efaritaySure: {
      cutscene: true, teleport: [2506, 7367, 0],
      actors: [[15948, 2508, 7367, 0], [16000, 2507, 7375, 0]],
      duration: 37,
      events: [
        { at: 0, skybox: 61349 },
        { at: 4, cam: [[2505, 7366, 560], [2508, 7380, 120]] },
        { at: 5, fadeIn: [80] },
        { at: 32, fadeOut: [50] },
        { at: 34, fadeIn: [50] },
        { at: 35, unlock: false },
      ],
    },
    // p5:100945 (ticks 4080-4187): the roof monologue — Lowerniel against the blood moon.
    roofMonologue: {
      cutscene: true, fadeOutFirst: true, teleport: [2502, 7838, 3],
      actors: [[15924, 2512, 7838, 3]],
      duration: 111,
      events: [
        { at: 2, skybox: 61350 },
        { at: 8, cam: [[2497, 7838, 250], [2512, 7838, 100]] },
        { at: 9, fadeIn: [200] },
        { at: 25, cam: [[2517, 7838, 520], [2482, 7838, 120]] },
        { at: 28, camCycles: [[2517, 7837, 0], 600, { easing: "linear", heightRelative: true }] },
        { at: 56, cam: [[2510, 7828, 250], [2508, 7839, 100]] },
        { at: 69, arc: { centre: [2501, 7832], destination: [2497, 7838], height: 250, cycles: 1020, rotateTo: [2526, 7828, 100] } },
        { at: 104, fadeOut: [80] },
        { at: 106, fadeIn: [80] },
        { at: 107, unlock: false },
      ],
    },
  };

  function playBeat(player, beat) {
    const spec = BEATS[beat];
    if (!spec) return null;
    return play(player, beat, spec);
  }

  return { playBeat, play, stop, get: (player) => live.get(player) ?? null, beats: Object.keys(BEATS) };
};
