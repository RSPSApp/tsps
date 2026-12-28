/**
 * The Final Dawn: Metzli breaks through the hall of the Crypt of Tonali once the waves are down (stages 48 to 50), up to
 * the fight with Ennius.
 *
 * From rsprox 232/3128 ticks 2508-2617 (a normal world) and 237/1162 ticks 9679-9791 (Leagues), which agree between the
 * player's own clicks: the stages, the fades, the four camera views, who stands where and the pauses between the lines.
 *
 * Ours: the cast stands where live has it fight, the four who go on through the doors go as the camera pulls back, and the
 * screen goes black, not orange, as Ennius raises his fires. A scene left some other way starts again at the entrance.
 */
"use strict";

const VARIANT = "crypt-assault-upon-clearing-the-waves-of-cultists";
const ACTION_ATTACK = "SuK36x"; // "Multiple cultists begin to enter and attack."
const ACTION_ARRIVE = "mhGoKd"; // "Metzli, the Tullus twins, Prince Itzla, and Teumo arrive."
const ACTION_DOORS = "v3jen4"; // "Teumo casts a spell to open the doors, and the group enters."
const ACTION_ITZLA_LEAVES = "oBCYeV"; // "Prince Itzla is escorted to safety."
const ACTION_TWINS = "U1D75w"; // "Beyond the doors, the Tullus twins are left behind."
const ACTION_CAUGHT_UP = "U-g0Nl"; // "The player, Captain Vibia, and Queen Zyanyi arrive."
const ACTION_BLADE = "TRYXdA"; // "Ennius pulls out a blade."
const ACTION_FIRES = "QwN4C2"; // "The cutscene ends with Ennius casting several fire spells around the area."
const WARNING = "Watch out! More are coming!"; // the player's, which the transcript leaves out

const QUEEN = 14389, VIBIA = 14390, DEFENDER = 14393; // vmq4_crypt_barricade_zyanyi_cs, _vibia_cs, vmq4_crypt_assault_defender_melee_m_cs
const CONJURER = 14409; // vmq4_conjurer_cutscene
const METZLI = 14319, TEUMO = 14343, FURIA = 14325, ITZLA = 14276, ENNIUS = 14333;
const QUEEN_CAUGHT_UP = 14292; // vmq4_queen_crypt_cs
const Z = 2;
const [NORTH, EAST, SOUTH] = [[0, 1], [1, 0], [0, -1]];

const PLAYER_TILE = [1313, 9356, Z];
const DEFENCE = [
  [DEFENDER, 1311, 9354, SOUTH], [QUEEN, 1312, 9355, SOUTH], [VIBIA, 1314, 9355, SOUTH], [CONJURER, 1308, 9348, EAST],
  // vmq4_crypt_attacker_melee_variant_1b_, 2a_ and 1a_fake_combat_cs
  [14464, 1311, 9346, NORTH], [14465, 1311, 9345, NORTH], [14463, 1312, 9346, NORTH],
];
const CHARGE = [[14464, 1312, 9354], [14465, 1311, 9353], [14463, 1314, 9354], [CONJURER, 1317, 9354]];
const ARRIVALS = [
  [METZLI, 1318, 9353, EAST], [TEUMO, 1317, 9352, EAST], [FURIA, 1317, 9353, EAST], [ITZLA, 1318, 9354, EAST], [ENNIUS, 1317, 9355, EAST],
];
const GO_ON = [METZLI, TEUMO, FURIA, ENNIUS];
const ITZLA_AWAY = [1308, 9353, Z];

const BEYOND_THE_DOORS = [1334, 9346, Z];
const TWINS = [[FURIA, 1336, 9357, SOUTH], [ENNIUS, 1337, 9354, NORTH]];
const CATCHING_UP = [1331, 9353, Z];
const PARTY = [[QUEEN_CAUGHT_UP, 1331, 9354, EAST, [1334, 9355]], [VIBIA, 1331, 9355, EAST, [1334, 9357]]];

const HALL_CAMERA = [[1307, 9358, 470], [1313, 9354, 469]];
const ARRIVAL_PULL = { to: [1310, 9354, 520], look: [1316, 9357, 469], cycles: 120 };
const DOORS_PULL = { to: [1309, 9356, 600], look: [1313, 9353, 300], cycles: 90 };
const TWINS_CAMERA = [[1327, 9349, 420], [1336, 9359, 419]];
const TWINS_PULL = { to: [1336, 9348, 420], cycles: 210 };

const ANIMATION = { APPEAR: 12225, TELEPORT_OTHER: 1818, OPEN_DOORS: 725, DRAW_BLADE: 1376, FIRE_WAVE: 1167 };
const GRAPHIC = { APPEAR: 2755, TELEPORT_OTHER: 3295, OPEN_DOORS: 3296, FIRE_WAVE: 155 };
const SOUND = { TELEPORT_OTHER: 199, APPEAR: 10470, OPEN_DOORS: 202, DOORS: 1465, BLADE: 10461, FIRE_WAVE: 162, FIRES: 163 };
const SONG_FADES = { fadeOutDelay: 0, fadeOutSpeed: 60, fadeInDelay: 60, fadeInSpeed: 0 };

/**
 * `talkId`: the NPC the transcript is played by. `stage(player)`, `setStage(player, stage)`, `stages`: { attack, twins, left }.
 * `inHall(player)`, `dismiss(player)`: the waves' defenders go. `fight(player)`: Ennius's fight starts.
 */
module.exports = function attach(api, { Scenes, play, talkId, stage, setStage, stages, inHall, dismiss, fight }) {
  const { Animation, Graphic } = api.core;
  /** Who is in the cutscene: { scene, cast, playing, over }. */
  const watching = new WeakMap();

  const sound = (player, id, delay = 0) => { player.getPacketSender().sendSoundEffect(id, 1, delay); };
  const add = ({ scene, cast }, [id, x, y, [dx, dy]]) => { cast.set(id, Scenes.actor(scene, id, [x, y, Z], [x + dx, y + dy])); };
  function remove({ scene, cast }, ids) {
    for (const id of ids) if (cast.get(id)) Scenes.removeActor(scene, cast.get(id));
    for (const id of ids) cast.delete(id);
  }
  const reach = (player, next) => { if (stage(player) < next) setStage(player, next); };

  function areaSong(player) {
    const track = player.getSession().getCurrentMusicTrack();
    if (track >= 0) player.getPacketSender().sendSong(track, SONG_FADES);
  }

  function pull(player, { to: [x, y, height], look, cycles }) {
    const motion = { cycles, easing: "ease_in_out_sine", ignoreTerrain: true };
    player.getPacketSender().sendCameraMoveTo(x, y, height, motion);
    if (look) player.getPacketSender().sendCameraRotateToCoordinate(look[0], look[1], look[2], cycles, motion.easing);
  }

  /** The hall goes dark as the last cultist falls; from a save at the twins' talk (`stages.left`) it starts there. */
  function begin(player) {
    const scene = Scenes.get(player);
    reach(player, stages.attack);
    if (watching.has(player) || !scene || !inHall(player) || player.getHitpoints() <= 0) return;
    const state = { scene, cast: new Map(), playing: false, over: false };
    watching.set(player, state);
    Object.assign(scene.rules, { process: (mobile) => attend(mobile, player, state), afterEnd: (logout) => ended(player, state, logout) });
    player.getPacketSender().sendInterfaceRemoval();
    player.getMovementQueue().reset().setBlockMovement(true);
    Scenes.fade(player, true);
    Scenes.later(scene, 2, () => {
      if (player.getHitpoints() <= 0) return; // the respawn ends the scene
      dismiss(player);
      Scenes.controls(player, true, true);
      const left = stage(player) >= stages.left;
      if (left) beyondTheDoors(player, state);
      else intoTheHall(player, state);
      const from = (steps) => steps.slice(steps.findIndex((step) => step.id === ACTION_TWINS) + 1);
      const warned = (steps) => steps.flatMap((step) => step.id === ACTION_ATTACK
        ? [step, { type: "line", speaker: "[player name]", text: WARNING }] : [step]);
      if (left) Scenes.later(scene, 6, () => { play(player, talkId, VARIANT, from); state.playing = true; });
      else { play(player, talkId, VARIANT, warned); state.playing = true; }
    });
  }

  function intoTheHall(player, state) {
    areaSong(player);
    Scenes.place(player, PLAYER_TILE);
    for (const actor of DEFENCE) add(state, actor);
    Scenes.later(state.scene, 1, () => Scenes.camera(player, ...HALL_CAMERA));
    Scenes.later(state.scene, 2, () => Scenes.fade(player, false));
  }

  function groupArrives(player, { scene, cast }, resume) {
    pull(player, ARRIVAL_PULL);
    Scenes.later(scene, 4, () => {
      cast.get(CONJURER)?.performAnimation(new Animation(ANIMATION.TELEPORT_OTHER));
      cast.get(CONJURER)?.performGraphic(new Graphic(GRAPHIC.TELEPORT_OTHER));
      sound(player, SOUND.TELEPORT_OTHER);
    });
    Scenes.later(scene, 6, () => {
      for (const actor of ARRIVALS) {
        add({ scene, cast }, actor);
        cast.get(actor[0])?.performAnimation(new Animation(ANIMATION.APPEAR));
        cast.get(actor[0])?.performGraphic(new Graphic(GRAPHIC.APPEAR));
      }
      sound(player, SOUND.APPEAR);
    });
    Scenes.later(scene, 9, resume);
  }

  function doorsOpen(player, state, resume) {
    const { scene, cast } = state;
    cast.get(TEUMO)?.performAnimation(new Animation(ANIMATION.OPEN_DOORS));
    cast.get(TEUMO)?.performGraphic(Graphic.atHeight(GRAPHIC.OPEN_DOORS, 58));
    sound(player, SOUND.OPEN_DOORS, 25);
    Scenes.later(scene, 3, () => sound(player, SOUND.DOORS));
    Scenes.later(scene, 18, () => {
      remove(state, GO_ON);
      pull(player, DOORS_PULL);
    });
    Scenes.later(scene, 25, resume);
  }

  /** The hall is left behind: the twins, seen from beyond the doors. */
  function beyondTheDoors(player, state) {
    reach(player, stages.left);
    remove(state, [...state.cast.keys()]);
    for (const actor of TWINS) add(state, actor);
    Scenes.place(player, BEYOND_THE_DOORS);
    areaSong(player);
    Scenes.later(state.scene, 1, () => Scenes.camera(player, ...TWINS_CAMERA));
    Scenes.later(state.scene, 2, () => {
      pull(player, TWINS_PULL);
      Scenes.fade(player, false);
    });
  }

  function twinsLeftBehind(player, state, resume) {
    reach(player, stages.twins);
    Scenes.fade(player, true);
    Scenes.later(state.scene, 2, () => beyondTheDoors(player, state));
    Scenes.later(state.scene, 8, resume);
  }

  function catchUp(player, state, resume) {
    Scenes.place(player, CATCHING_UP);
    for (const actor of PARTY) add(state, actor);
    Scenes.later(state.scene, 1, () => {
      for (const [id, , , , [x, y]] of PARTY) if (state.cast.get(id)) Scenes.walk(state.cast.get(id), [x, y, Z]);
    });
    for (const step of [1, 2, 3]) Scenes.later(state.scene, step, () => player.getMovementQueue().stepWhileHeld(1, 0));
    Scenes.later(state.scene, 4, resume);
  }

  function drawBlade(player, { scene, cast }, resume) {
    cast.get(ENNIUS)?.performAnimation(new Animation(ANIMATION.DRAW_BLADE));
    sound(player, SOUND.BLADE, 45);
    Scenes.later(scene, 3, resume);
  }

  function raiseFires(player, state) {
    const { scene, cast } = state;
    cast.get(ENNIUS)?.performAnimation(new Animation(ANIMATION.FIRE_WAVE));
    cast.get(ENNIUS)?.performGraphic(Graphic.atHeight(GRAPHIC.FIRE_WAVE, 92));
    sound(player, SOUND.FIRE_WAVE);
    Scenes.later(scene, 1, () => {
      for (const delay of [20, 25, 30]) sound(player, SOUND.FIRES, delay);
      Scenes.fade(player, true);
    });
    Scenes.later(scene, 4, () => toTheFight(player, state));
  }

  /** The controls and the camera are the player's again, and Ennius attacks. */
  function toTheFight(player, state) {
    state.over = true;
    watching.delete(player);
    Object.assign(state.scene.rules, { process: null, afterEnd: null });
    remove(state, [...state.cast.keys()]);
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
    Scenes.controls(player, false);
    player.getPacketSender().sendCameraReset();
    fight(player);
    Scenes.later(player, 2, () => Scenes.fade(player, false));
  }

  /** The clicks are held, so only something else can have closed the talk; the player would stay held for good. */
  function attend(mobile, player, state) {
    if (mobile !== player || !state.playing || state.over || player.getHitpoints() <= 0 || Scenes.chatOpen(player)) return;
    toTheFight(player, state);
  }

  function ended(player, state, logout) {
    if (watching.get(player) === state) watching.delete(player);
    player.getMovementQueue().clearHeldStep?.();
    if (logout) return;
    player.getDialogueManager().reset();
    player.getPacketSender().sendInterfaceRemoval();
    Scenes.closeFade(player);
  }

  function onAction(event) {
    const { player, npcId, stepId } = event;
    const state = npcId === talkId ? watching.get(player) : null;
    if (!state) return;
    const { scene, cast } = state;
    if (stepId === ACTION_ATTACK) event.wait = (resume) => Scenes.later(scene, 4, resume);
    if (stepId === ACTION_ARRIVE) event.wait = (resume) => groupArrives(player, state, resume);
    if (stepId === ACTION_DOORS) event.wait = (resume) => doorsOpen(player, state, resume);
    if (stepId === ACTION_ITZLA_LEAVES && cast.get(ITZLA)) Scenes.walk(cast.get(ITZLA), ITZLA_AWAY);
    if (stepId === ACTION_TWINS) event.wait = (resume) => twinsLeftBehind(player, state, resume);
    if (stepId === ACTION_CAUGHT_UP) event.wait = (resume) => catchUp(player, state, resume);
    if (stepId === ACTION_BLADE) event.wait = (resume) => drawBlade(player, state, resume);
    if (stepId === ACTION_FIRES) event.wait = () => raiseFires(player, state);
  }

  const HEADS = { "Augur Metzli": METZLI, "Prince Itzla Arkan": ITZLA, "Furia Tullus": FURIA, "Ennius Tullus": ENNIUS };
  function onLine(event) {
    const { player, npcId, step } = event;
    const state = npcId === talkId ? watching.get(player) : null;
    if (!state) return;
    if (step.speaker === "Queen Zyanyi Arkan") event.speakerId = stage(player) >= stages.left ? QUEEN_CAUGHT_UP : QUEEN;
    else if (HEADS[step.speaker]) event.speakerId = HEADS[step.speaker];
    if (step.text !== WARNING) return;
    event.pauseTicks = 5;
    event.after = () => {
      for (const [id, x, y] of CHARGE) if (state.cast.get(id)) Scenes.walk(state.cast.get(id), [x, y, Z]);
    };
  }

  api.onCustomEvent("npc-dialogue:action", onAction);
  api.onCustomEvent("npc-dialogue:line", onLine);
  /** `holds(player)`: the player's clicks are the cutscene's. */
  return { begin, holds: (player) => watching.has(player) };
};