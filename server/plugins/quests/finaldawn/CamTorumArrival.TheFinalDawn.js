/**
 * The Final Dawn: the Queen's group arrives in Cam Torum and meets Highlord Katlo (stages 26 to 28).
 *
 * From rsprox 232/3128 ticks 1226-1294 and 237/1162 ticks 8820-8874, which agree tick for tick: the fades, the copy of the
 * city, who stands where, both camera views, the walks, the music and when the controls come back. Everything between the
 * three transcript actions below is the player's own clicking.
 *
 * Ours: a meeting whose chat is closed ends at the gate, where the Queen's group waits to start it again.
 */
"use strict";

const KATLO_TALK_ID = 14347; // vmq4_highlord_katlo_cs
const VARIANT = "dwarven-traitor";
const ACTION_ARRIVE = "y7-djk"; // "a cutscene begins in which the group arrives at Cam Torum."
const ACTION_DWARVES_LEAVE = "TUTBNm"; // "The dwarven group take their leave,"
const ACTION_ENDS = "_IdqnD"; // "The cutscene ends."

const SCENE = "cam-torum-arrival";
const INSTANCE = { sourceChunk: [174, 1184] }; // live's rebuild_region: 13 x 13 chunks from 1392,9472
const BOUNDS = [[1428, 1452, 9508, 9548, 1]];
const PLAYER_TILE = [1440, 9519, 1];
const MET_TILE = [1440, 9525, 1];
const [NORTH, EAST, SOUTH, WEST] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const QUEEN = 14288, SERVIUS = 14307, KATLO = 14348, ATTALA = 14336, HASTA = 14371, BATTLEAXE = 14372;
const CAST = [
  [HASTA, 1440, 9517, NORTH],
  [BATTLEAXE, 1439, 9517, NORTH],
  [14367, 1442, 9520, NORTH], // vmq4_kualti_warhammer
  [14368, 1437, 9520, NORTH], // vmq4_kualti_scimitar
  [QUEEN, 1439, 9520, NORTH],
  [SERVIUS, 1439, 9519, NORTH],
  [ATTALA, 1440, 9531, SOUTH], // before Katlo, who is two tiles wide and finds Attala in the way otherwise: they step off together
  [KATLO, 1439, 9529, SOUTH],
  // cam_torum_guard_1_cs to _3_cs
  [14530, 1441, 9516, SOUTH],
  [14531, 1438, 9516, SOUTH],
  [14532, 1441, 9521, WEST],
  [14530, 1438, 9521, EAST],
  [14530, 1441, 9534, SOUTH],
  [14531, 1438, 9534, SOUTH],
  [14532, 1442, 9544, WEST],
  [14530, 1437, 9544, EAST],
];
const WALK_IN = 6; // tiles north, by these four and the player
const WALKS_IN = [HASTA, BATTLEAXE, QUEEN, SERVIUS];
const WALK_OFF = 10; // tiles north, by the two dwarves
const ARRIVAL_CAMERA = [[1428, 9528, 660], [1433, 9528, 659]];
const FAREWELL_CAMERA = [[1436, 9532, 500], [1438, 9528, 499]];
const MUSIC_HOLD_ATTRIBUTE = "music:hold"; // the core's: the city's track starts five ticks after the copy is built
const SONG_FADES = { fadeOutDelay: 0, fadeOutSpeed: 60, fadeInDelay: 60, fadeInSpeed: 0 };

module.exports = function attach(api, { Scenes, play, setStage, stages }) {
  const { Location } = api.core;
  /** Who is on the way in or in the meeting: { scene, cast, playing, ending, out }. */
  const arriving = new WeakMap();

  /** The screen goes dark where the player stands, and two ticks later they are in Cam Torum. */
  function begin(player) {
    if (arriving.has(player)) return;
    const state = { scene: null, cast: new Map(), playing: false, ending: false, out: false };
    arriving.set(player, state);
    const from = player.getLocation().clone();
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.fade(player, true);
    Scenes.later(player, 2, () => {
      if (arriving.get(player) !== state) return;
      // Dead, or taken somewhere else, while the screen went dark: the group still waits.
      if (player.getHitpoints() <= 0 || !player.getLocation().equals(from)) {
        arriving.delete(player);
        player.getMovementQueue().setBlockMovement(false);
        Scenes.fade(player, false);
        return;
      }
      open(player, state);
    });
  }

  function open(player, state) {
    const rules = {
      barsFollowers: true,
      hideRoofs: 1,
      process: (mobile) => attend(mobile, player, state),
      afterEnd: (logout) => ended(player, state, logout),
    };
    state.scene = Scenes.open(player, SCENE, BOUNDS, rules, { instance: INSTANCE, at: PLAYER_TILE, exit: PLAYER_TILE });
    player.setAttribute(MUSIC_HOLD_ATTRIBUTE, true);
    Scenes.controls(player, true, true);
    Scenes.hideTabs(player);
    setStage(player, stages.arrived);
    for (const [id, x, y, [dx, dy]] of CAST) state.cast.set(id, Scenes.actor(state.scene, id, [x, y, 1], [x + dx, y + dy]));
    play(player, KATLO_TALK_ID, VARIANT);
    state.playing = true;
  }

  function walkNorth(mobile, tiles) {
    if (!mobile) return;
    const at = mobile.getLocation();
    Scenes.walk(mobile, new Location(at.getX(), at.getY() + tiles, at.getZ()));
  }

  function walkIn(player, { scene, cast }, resume) {
    Scenes.later(scene, 5, () => player.setAttribute(MUSIC_HOLD_ATTRIBUTE, null));
    Scenes.later(scene, 6, () => Scenes.camera(player, ...ARRIVAL_CAMERA));
    Scenes.later(scene, 7, () => {
      Scenes.fade(player, false);
      for (const id of WALKS_IN) walkNorth(cast.get(id), WALK_IN);
    });
    // The player is held throughout, so a click on the way in moves nobody.
    for (let step = 0; step < WALK_IN; step++) {
      Scenes.later(scene, 7 + step, () => player.getMovementQueue().stepWhileHeld(0, 1));
    }
    Scenes.later(scene, 7 + WALK_IN, () => goOn(player, resume));
  }

  /** The talk goes on after a held moment, unless its chat was closed meanwhile (`attend` ends the scene then). */
  function goOn(player, resume) {
    if (Scenes.chatOpen(player)) resume();
  }

  function dwarvesLeave(player, { scene, cast }, resume) {
    walkNorth(cast.get(ATTALA), WALK_OFF);
    walkNorth(cast.get(KATLO), WALK_OFF);
    Scenes.later(scene, 8, () => Scenes.camera(player, ...FAREWELL_CAMERA));
    Scenes.later(scene, 9, () => Scenes.face(cast.get(QUEEN), cast.get(SERVIUS).getLocation()));
    Scenes.later(scene, 10, () => goOn(player, resume));
  }

  /** The city's track once more as the picture comes back (3128 tick 1294, 1162 tick 8874), though it never stopped. */
  function songAgain(player) {
    const track = player.getSession().getCurrentMusicTrack();
    if (track >= 0) player.getPacketSender().sendSong(track, SONG_FADES);
  }

  /** Stage 28 as the screen goes dark, the real city two ticks later, and the picture two ticks after that. */
  function finish(player, state, resume) {
    state.ending = true;
    state.scene.exit = MET_TILE;
    setStage(player, stages.met);
    Scenes.fade(player, true);
    Scenes.later(state.scene, 2, () => {
      state.out = true;
      Scenes.end(player, false);
      player.moveTo(new Location(...MET_TILE));
      player.getMovementQueue().setBlockMovement(true);
      Scenes.later(player, 2, () => {
        player.getMovementQueue().setBlockMovement(false);
        Scenes.fade(player, false);
        songAgain(player);
        resume();
      });
    });
  }

  /** Each tick of the meeting: a chat that was closed sends the player back to the gate. */
  function attend(mobile, player, state) {
    if (mobile !== player || !state.playing || state.ending || arriving.get(player) !== state) return;
    if (player.getHitpoints() <= 0 || Scenes.chatOpen(player)) return;
    Scenes.end(player, false);
    player.moveTo(new Location(...PLAYER_TILE));
  }

  /** However the copy ends (the last line, a closed chat, a death, a logout), nothing of the scene stays behind. */
  function ended(player, state, logout) {
    if (arriving.get(player) === state) arriving.delete(player);
    player.getMovementQueue().clearHeldStep?.();
    player.setAttribute(MUSIC_HOLD_ATTRIBUTE, null);
    if (logout) return;
    Scenes.restoreTabs(player);
    if (!state.out) Scenes.fade(player, false);
  }

  function onAction(event) {
    const { player, npcId, stepId } = event;
    if (npcId !== KATLO_TALK_ID) return;
    const state = arriving.get(player);
    if (!state?.scene || state.ending) return;
    if (stepId === ACTION_ARRIVE) event.wait = (resume) => walkIn(player, state, resume);
    if (stepId === ACTION_DWARVES_LEAVE) event.wait = (resume) => dwarvesLeave(player, state, resume);
    if (stepId === ACTION_ENDS) event.wait = (resume) => finish(player, state, resume);
  }

  /** The copy goes with whatever lies on its floor, so a drop clicked as the tabs close stays in the pack. */
  function keepInScene(event) {
    if (Scenes.get(event.player)?.name === SCENE) event.handled = true;
  }

  /** A second click on the Queen, handled as the copy opens, would close the chat that has just opened. */
  function refuseClicks(input) {
    if (arriving.has(input.player)) input.handled = true;
  }

  api.onCustomEvent("npc-dialogue:action", onAction);
  api.onCustomEvent("player:world-input", refuseClicks);
  api.onItemDropPolicy(keepInScene);
  return { begin };
};
