/**
 * The Final Dawn: Forebearer Janus comes home and walks into the trap (stage 22 to 23).
 *
 * From rsprox 232/3128 ticks 1111-1147 (a normal world) and 237/1162 ticks 8714-8748 (Leagues), which agree tick for tick
 * between the player's own clicks: the fades, the copy of the house, who stands where, every step, both camera views, the
 * front doors, the animations and sounds, the blackjack that goes, and when the player is back in the house.
 *
 * Ours: a trap that is left some other way (a forced move, a death, a logout) is not sprung, and Vibia starts it again.
 */
"use strict";

const VIBIA = 14303; // vmq4_captain_vibia_inside_house
const JANUS = 14241; // vmq4_janus_house_janus
const JANUS_SACK = 14242; // vmq4_janus_house_janus_sack
const DOG = 14235; // vmq4_janus_guard_dog_visible, the one outside
const VARIANT = "home-invasion-talking-to-captain-vibia-2";
const ACTION_RETURNS = "m7JZ2E"; // "A cutscene begins. Forebearer Janus, in wealthy citizen clothing, returns"
const ACTION_ENTERS = "D8Crf_"; // "Forebearer Janus enters the safe house."
const ACTION_SACK = "FSIs0g"; // "Captain Vibia places the sack over Janus' head."
const ACTION_WHACK = "XR0VTA"; // "The player whacks him. The cutscene ends."

const SCENE = "safehouse-trap";
const INSTANCE = { sourceChunk: [199, 380] }; // live's rebuild_region: 13 x 13 chunks from 1592,3040
const BOUNDS = [[1643, 1652, 3091, 3106, 0]];
const PLAYER_TILE = [1646, 3093, 0];
const VIBIA_TILE = [1649, 3092, 0], VIBIA_BEHIND_JANUS = [1649, 3093, 0];
const JANUS_TILE = [1648, 3104, 0], JANUS_CAUGHT = [1648, 3093];
const ARRIVAL_CAMERA = [[1648, 3104, 500], [1648, 3103, 499]];
const HALL_CAMERA = [[1652, 3093, 330], [1651, 3093, 329]];
const FLOOR = [[946, 1646, 3095], [1925, 1644, 3093], [1985, 1646, 3094]]; // the knife, a bucket and cheese

/** Janus's steps, by the tick after the copy opens. Those through the doors are placed, as live has them; he walks the rest. */
const JANUS_WALKS = { 3: [1648, 3103], 4: [1648, 3102], 5: [1649, 3101], 6: [1650, 3101], 7: [1650, 3100], 8: [1650, 3099], 9: [1650, 3098], 12: [1648, 3097] };
const JANUS_PLACED = { 10: [1649, 3098], 13: [1648, 3096], 14: [1648, 3095], 15: [1648, 3094], 16: [1648, 3093] };
const GREETS_DOG = 10, OPENS_DOORS = 14, IN_THE_HALL = 16, SEES_PLAYER = 17;
/** The dog outside goes from one end to the other in five steps and stands a tick at each. */
const DOG_ENDS = [[1650, 3097, 0], [1645, 3097, 0]];
const DOG_LEG = 6, DOG_LEGS = 40; // more than the lines can last unless they are left open; it stands still after that

// [closed leaf, its tile, open leaf, its tile, its rotation]; the closed leaves face 3.
const FRONT_DOORS = [
  [56507, [1647, 3096], 56508, [1647, 3095], 0], // vmq4_janus_house_front_door_right
  [56509, [1648, 3096], 56510, [1648, 3095], 2], // vmq4_janus_house_front_door_left
];
const DOORWAY = 44066; // invisable_nonblocking_wall_noshadow, where a closed leaf was
const INNER_DOOR = [56513, [1649, 3093], 56514, [1648, 3093], 3]; // vmq4_janus_house_puzzle_door, open since the player unlocked it

const SOUND = { WOOF: 3717, DOORS: 62, SACK: 59, WHACK: 2512, FALL: 2727 };
const ANIMATION = { SACK: 832, WHACK: 12300, FALL: 836 }; // human_pickuptable, vmq4_slap_anim, human_death
const STUNNED = 2373, STUNNED_HEIGHT = 92; // stunned_5cycle
const CHATSHOCK1 = 571, CHATNEU1 = 588;
const SONG_FADES = { fadeOutDelay: 0, fadeOutSpeed: 60, fadeInDelay: 60, fadeInSpeed: 0 };

/**
 * `vibiaIds`: the ids she is talked to by. `ready(player)`: at the stage, in the house, with the sack given and the blackjack held. `caught(player)`: Janus is down.
 * `back(player)`: the player is in the house again.
 */
module.exports = function attach(api, { Scenes, vibiaIds, ready, caught, back }) {
  const { Animation, GameObject, Graphic, Item, Location, ObjectManager, RegionManager, StatementDialogue } = api.core;
  /** Whose trap is being sprung: { scene, vibia, janus, dog, goOn, struck, out }. The screen is still going dark while it has no scene. */
  const springing = new WeakMap();

  const sound = (player, id, delay = 0) => { player.getPacketSender().sendSoundEffect(id, 1, delay); };
  /** The empty chatbox live keeps up between the lines, with nothing to continue. */
  const emptyBox = (player) => StatementDialogue.send(player, "", false);

  /** The area's track again, as live sends it with each map: into the copy, and back in the house. */
  function areaSong(player) {
    const track = player.getSession().getCurrentMusicTrack();
    if (track >= 0) player.getPacketSender().sendSong(track, SONG_FADES);
  }

  /** Taken out of the copy on this very tick, before the scene has noticed: it ends here, and they stay where they are. */
  function taken(player, { scene }) {
    if (scene.area?.contains(player.getLocation())) return false;
    Scenes.end(player, false);
    return true;
  }

  function dropLines(player) {
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
  }

  /** The screen goes dark in the house, and two ticks later the player waits in the hall of its copy. The map and the tabs go with the house. */
  function begin(player, resume) {
    if (springing.has(player)) return;
    if (!ready(player)) { dropLines(player); return; }
    const state = { scene: null, vibia: null, janus: null, dog: null, goOn: null, struck: false, out: false };
    springing.set(player, state);
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.adopt(player);
    Scenes.fade(player, true);
    emptyBox(player);
    Scenes.later(player, 2, () => {
      if (springing.get(player) !== state) return;
      // Dead, or taken somewhere else, while the screen went dark.
      if (player.getHitpoints() <= 0 || !ready(player)) {
        springing.delete(player);
        Scenes.controls(player, false);
        dropLines(player);
        Scenes.fade(player, false);
        return;
      }
      open(player, state, resume);
    });
  }

  function open(player, state, resume) {
    const rules = {
      barsFollowers: true,
      process: (mobile) => attend(mobile, player, state),
      afterEnd: (logout) => ended(player, state, logout),
    };
    const scene = state.scene = Scenes.open(player, SCENE, BOUNDS, rules, { instance: INSTANCE, at: PLAYER_TILE, exit: PLAYER_TILE });
    Scenes.controls(player, true, true);
    areaSong(player);
    Scenes.face(player, VIBIA_BEHIND_JANUS);
    state.vibia = Scenes.actor(scene, VIBIA, VIBIA_TILE, VIBIA_BEHIND_JANUS);
    state.dog = Scenes.actor(scene, DOG, DOG_ENDS[1], [1645, 3096]);
    state.janus = Scenes.actor(scene, JANUS, JANUS_TILE, JANUS_CAUGHT);
    for (const [id, x, y] of FLOOR) {
      Scenes.prop(api.getItemOnGroundManager().registerLocation(player, new Item(id, 1), Scenes.tileFor(scene, [x, y, 0]), scene.area, { goesGlobal: false }));
    }
    openLeaf(player, scene, INNER_DOOR, 0);

    Scenes.later(scene, 1, () => Scenes.camera(player, ...ARRIVAL_CAMERA));
    Scenes.later(scene, 2, () => Scenes.fade(player, false));
    for (let leg = 0; leg < DOG_LEGS; leg++) Scenes.later(scene, 1 + leg * DOG_LEG, () => Scenes.walk(state.dog, DOG_ENDS[leg % 2]));
    for (const [tick, tile] of Object.entries(JANUS_WALKS)) Scenes.later(scene, Number(tick), () => Scenes.walk(state.janus, [...tile, 0]));
    for (const [tick, tile] of Object.entries(JANUS_PLACED)) {
      Scenes.later(scene, Number(tick), () => state.janus?.teleportInView(Scenes.tileFor(scene, [...tile, 0])));
    }
    let shut;
    Scenes.later(scene, GREETS_DOG, resume);
    Scenes.later(scene, OPENS_DOORS, () => {
      shut = FRONT_DOORS.map((door) => openLeaf(player, scene, door, 3));
      sound(player, SOUND.DOORS);
    });
    Scenes.later(scene, IN_THE_HALL, () => Scenes.camera(player, ...HALL_CAMERA));
    Scenes.later(scene, SEES_PLAYER, () => {
      for (const close of shut) close();
      if (state.janus) Scenes.face(state.janus, player.getLocation());
      state.goOn?.();
    });
  }

  /** Swaps a closed leaf of the copy for its open one; the returned function puts the closed one back. */
  function openLeaf(player, scene, [closedId, [x, y], openId, openTile, openRotation], closedRotation) {
    const closed = new GameObject(closedId, Scenes.tileFor(scene, [x, y, 0]), 0, closedRotation, scene.area);
    ObjectManager.deregister(closed, false);
    RegionManager.removeObjectClipping(closed);
    player.getPacketSender().sendObjectRemoval(closed);
    const added = [Scenes.loc(scene, { id: openId, x: openTile[0], y: openTile[1], type: 0, face: openRotation })];
    if (openId !== INNER_DOOR[2]) added.push(Scenes.loc(scene, { id: DOORWAY, x, y, type: 0, face: closedRotation }));
    return () => {
      for (const object of added) {
        ObjectManager.deregister(object, true);
        scene.locs.splice(scene.locs.indexOf(object), 1);
      }
      Scenes.loc(scene, { id: closedId, x, y, type: 0, face: closedRotation });
    };
  }

  /** "What the..." is continued: Vibia steps behind him, and two ticks later he has the sack over his head. */
  function putSackOn(player, { scene, vibia, janus }, resume) {
    emptyBox(player);
    vibia?.teleportInView(Scenes.tileFor(scene, VIBIA_BEHIND_JANUS));
    Scenes.later(scene, 1, () => {
      vibia?.performAnimation(new Animation(ANIMATION.SACK));
      if (vibia) Scenes.face(vibia, JANUS_CAUGHT);
      sound(player, SOUND.SACK, 20);
    });
    Scenes.later(scene, 2, () => {
      janus?.setNpcTransformationId(JANUS_SACK);
      resume();
    });
  }

  /** "Whack him!" is continued: a step up to him, the blow, his fall, and out as the screen goes dark. */
  function whack(player, state) {
    const { scene, janus } = state;
    state.struck = true;
    emptyBox(player);
    player.getMovementQueue().stepWhileHeld(1, 0);
    Scenes.later(scene, 1, () => {
      player.performAnimation(new Animation(ANIMATION.WHACK, 10));
      sound(player, SOUND.WHACK, 10);
    });
    Scenes.later(scene, 2, () => {
      janus?.performAnimation(new Animation(ANIMATION.FALL));
      janus?.performGraphic(Graphic.atHeight(STUNNED, STUNNED_HEIGHT));
      sound(player, SOUND.FALL);
    });
    Scenes.later(scene, 3, () => {
      if (taken(player, state)) return;
      caught(player);
      Scenes.fade(player, true);
    });
    Scenes.later(scene, 5, () => {
      if (taken(player, state)) return;
      state.out = true;
      Scenes.place(player, PLAYER_TILE);
      Scenes.end(player, false);
      areaSong(player);
      back(player);
      const talk = player.getDialogueManager().getCurrent();
      Scenes.later(player, 2, () => {
        Scenes.fade(player, false);
        // The empty box goes with the lines, and nothing else: the player may have opened a window or another talk by now.
        if (talk && player.getDialogueManager().getCurrent() === talk) player.getPacketSender().closeChatForPlayerAction();
      });
    });
  }

  /** A chat that is gone (a line nobody was there to say) would leave the player held for good: back to the house and Vibia. */
  function attend(mobile, player, state) {
    if (mobile !== player || state.struck || springing.get(player) !== state || Scenes.chatOpen(player)) return;
    Scenes.end(player, false);
    back(player);
  }

  /** However the copy ends, nothing of it stays behind; left before Janus is out cold, its lines go too. */
  function ended(player, state, logout) {
    if (springing.get(player) === state) springing.delete(player);
    player.getMovementQueue().clearHeldStep?.();
    if (logout || state.out) return;
    dropLines(player);
    Scenes.closeFade(player);
  }

  function onAction(event) {
    const { player, npcId, stepId } = event;
    if (!vibiaIds.has(npcId)) return;
    if (stepId === ACTION_RETURNS) { event.wait = (resume) => begin(player, resume); return; }
    if (![ACTION_ENTERS, ACTION_SACK, ACTION_WHACK].includes(stepId)) return;
    const state = springing.get(player);
    // Without the scene its end can't be reached, so the stage can't be given outside it.
    if (!state?.scene) { event.wait = () => dropLines(player); return; }
    if (stepId === ACTION_ENTERS) event.wait = (resume) => { state.goOn = resume; emptyBox(player); };
    if (stepId === ACTION_SACK) event.wait = (resume) => putSackOn(player, state, resume);
    if (stepId === ACTION_WHACK) event.wait = () => whack(player, state);
  }

  /** The words are the transcript's; who says them, and how, is the scene's. */
  function onLine(event) {
    const { player, npcId, step } = event;
    const state = vibiaIds.has(npcId) ? springing.get(player) : null;
    if (!state?.scene || !event.pages?.some((page) => page.variants?.includes(VARIANT))) return;
    const overhead = step.presentation === "overhead";
    if (step.speaker === "Guard Dog") {
      event.actors = state.dog ? [state.dog] : [];
      event.overheadTicks = 1;
      event.before = () => sound(player, SOUND.WOOF);
    } else if (step.speaker === "Forebearer Janus" && overhead) {
      event.actors = state.janus ? [state.janus] : [];
      event.overheadTicks = 1;
    } else if (step.speaker === "Forebearer Janus") {
      event.speakerId = state.janus?.getNpcTransformationId?.() === JANUS_SACK ? JANUS_SACK : JANUS;
      event.expression = CHATSHOCK1;
    } else if (!overhead) {
      event.expression = CHATNEU1;
    }
  }

  api.onCustomEvent("npc-dialogue:action", onAction);
  api.onCustomEvent("npc-dialogue:line", onLine);
  /** `holds(player)`: the player's clicks are the scene's, from the moment the screen starts to go dark. */
  return { holds: (player) => springing.has(player) };
};
