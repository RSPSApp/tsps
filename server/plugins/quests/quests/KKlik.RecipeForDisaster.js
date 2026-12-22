/**
 * Recipe for Disaster, Freeing Sir Amik Varze: rubbing the dragon token in Lumbridge or Zanaris summons K'klik.
 *
 * From the user's rsprox recording RFD-SirAmikVarze (rev 243.1, 2026-12-16; ticks below are its own). The token is
 * rubbed twice in the Lumbridge Castle kitchen: once to keep it (ticks 2940-3032), once to flambe the brulee
 * (3040-3103). Both play the same scene:
 * - The rub: a "The world begins to fade..." box without a continue, "The Fairy Dragon" (574) is unlocked and plays,
 *   the screen fades out (2940).
 * - Three ticks later the player stands in an instance copied from 1888,4960, facing 1892,4967, with NPC, loc and
 *   ground item menus hidden (2943). The camera looks at 1888,4960 (height 300) from 1892,4967 (600) (2944), the
 *   screen fades in with 100_fairy_appear (1009) (2945), and the player's first line shows three ticks later (2948).
 * - Continuing it: K'klik (1873) appears on 1888,4962 facing the player, with fairy_appear (3251) and
 *   100_fairy_dragon_appear (1007); the chat stays empty and the camera turns to 1888,4961 (575, rate 1); K'klik
 *   speaks five ticks after the continue (2952-2957).
 * - Leaving (keeping the token, 3021-3032): a tick after the last continue, smokepuff (86) on K'klik with
 *   100_fairy_dissappear (1011) and a fade out; three ticks later the player is back on the tile they rubbed it on,
 *   four after that the menus, camera and screen come back.
 * - The flambe (3083-3103): on the continue after "Sure, that's easy." K'klik moves to 1888,4963, the music stops for
 *   fairy dragon suspense (102) and the camera moves to 1890,4967 (500, rate 11) looking at 1888,4961 (100). Two ticks
 *   later the player plays brulee_cooking (3348) under chickenquest_dragonfire_spot (579), K'klik breathes
 *   (fairy_dragon_flame, 3346), the fire lands on 1888,4961 and 100_flambe (1012) plays. Five ticks after that the token
 *   goes and the brulee becomes the brulee supreme in its slot, with "The dragon's token has vanished from your
 *   backpack."; the music comes back a tick later and K'klik leaves as above three ticks after that.
 * The fire lands as a 0 hitsplat on the player at +2 (3085, damage type) and a 0 block at +8 (3091), as recorded with ice
 * gloves. Without them the +2 hit is the Wiki's dragonfire, up to 50, or up to 5 behind an anti-dragonfire shield (any of
 * them, as the dragons count it); the recording has gloves, so that amount and the +8 block without gloves are ours.
 *
 * The rub tile is saved as `recipe-for-disaster:kklik-scene-exit` from the rub until the player is back on it, and the
 * quest's own login handler calls `recover`, so a logout or a crash anywhere in the scene comes back on that tile.
 */
const { createQuestScenes } = require("../QuestScenes");

const SCENE_EXIT_ATTRIBUTE = "recipe-for-disaster:kklik-scene-exit";
const PAGE = "Recipe for Disaster/Freeing Sir Amik Varze";
const VARIANT = "finding-the-lair-rubbing-dragon-token-while-in-zanaris-or-lumbridge";
const FADE_TEXT = "The world begins to fade...";
const KKLIK = 1873; // chickenquest_fairy_dragon
const ARENA = { sourceChunk: [1888 >> 3, 4960 >> 3], size: [1, 1] };
const ARENA_BOUNDS = [[1880, 1903, 4952, 4975, 0]];
const PLAYER_TILE = [1888, 4960, 0];
const DRAGON_TILE = [1888, 4962, 0];
const FLAME_TILE = [1888, 4963, 0];
const FIRE_TILE = [1888, 4961, 0];
const MUSIC = 574; // fairy dragon cutscene
const SILENCE = 147;
const SUSPENSE = 102; // fairy dragon suspense
const FAST = { rate: 100, rate2: 100, heightRelative: false };
const SLOW = { rate: 1, rate2: 1, heightRelative: false };
const DRIFT = { rate: 11, rate2: 11, heightRelative: false };
const FIRST_LINE = "What happened? I rubbed that coin and everything went black!";
const FLAMBE_LINES = new Set(["Sure, that's easy.", "Okay, if you're sure."]);
/** Wiki, Freeing Sir Amik Varze: "You can take up to 50 damage"; the shield "will mitigate most of the damage down to 5 or less". */
const FLAMBE_MAX_HIT = 50;
const FLAMBE_SHIELDED_MAX_HIT = 5;

module.exports = function createKKlik(api, { wearsIceGloves, wearsAntiDragonShield, flambe, random = Math.random }) {
  const { ActionDialogue, Animation, DialogueChainBuilder, Graphic, HitDamage, HitMask, StatementDialogue } = api.core;
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded });
  /** player -> { origin, dragon, talking, flambing, leaving } */
  const states = new WeakMap();

  function sound(player, id) { player.getPacketSender().sendSoundEffect(id, 1, 0, 255); }
  function graphicAt(player, scene, id, tile) {
    player.getPacketSender().sendGraphic(new Graphic(id), Scenes.tileFor(scene, tile));
  }
  function camera(player, scene, [x, y, h], rates, look) {
    const tile = Scenes.tileFor(scene, [x, y, 0]);
    const sender = player.getPacketSender();
    if (look) sender.sendCameraLookAt(tile.getX(), tile.getY(), h, rates);
    else sender.sendCameraMoveTo(tile.getX(), tile.getY(), h, rates);
  }
  function later(player, ticks, run) {
    const scene = Scenes.get(player);
    Scenes.later(scene, ticks, () => { if (Scenes.get(player) === scene) run(scene); });
  }

  /** Rubbing the token where it works (capture tick 2940). */
  function summon(player) {
    if (states.has(player)) return;
    const here = player.getLocation();
    const origin = [here.getX(), here.getY(), here.getZ()];
    states.set(player, { origin, dragon: null, talking: false, flambing: false, leaving: false });
    // Saved before anything moves, so a save landing anywhere in the scene has the real tile to come back to.
    player.setAttribute(SCENE_EXIT_ATTRIBUTE, origin);
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => StatementDialogue.send(player, FADE_TEXT, false) }, true)));
    api.emitCustomEvent("music:unlock-track", { player, trackId: MUSIC });
    player.getPacketSender().sendSong(MUSIC);
    Scenes.controls(player, true, true);
    Scenes.fade(player, true);
    Scenes.later(player, 3, () => arrive(player));
  }

  function arrive(player) {
    const state = states.get(player);
    if (!state) return;
    // Moved, teleported or died during the fade: no scene, the screen and controls come back where they are.
    const here = player.getLocation();
    if (player.getHitpoints() <= 0 || here.getX() !== state.origin[0] || here.getY() !== state.origin[1] || here.getZ() !== state.origin[2]) {
      cancel(player);
      return;
    }
    const scene = Scenes.open(player, "Recipe for Disaster: K'klik", ARENA_BOUNDS,
      { canTeleport: () => false, npcAggression: () => false },
      { instance: ARENA, at: PLAYER_TILE, exit: state.origin });
    Scenes.controls(player, true, true);
    player.getPacketSender().sendCameraReset();
    Scenes.face(player, [1892, 4967]);
    later(player, 1, () => {
      camera(player, scene, [1888, 4960, 300], FAST, true);
      camera(player, scene, [1892, 4967, 600], FAST);
    });
    later(player, 2, () => {
      Scenes.fade(player, false);
      sound(player, 1009); // 100_fairy_appear
    });
    later(player, 5, () => {
      state.talking = true;
      // The transcript opens with the fade box, already shown on the rub.
      require("../QuestRuntime").startTranscript(api, player, KKLIK, PAGE, VARIANT,
        (steps) => steps.filter((step) => !(step.type === "message" && step.text === FADE_TEXT)));
      watch(player);
    });
  }

  /** The conversation closing any way but the flambe sends K'klik off (capture tick 3022, a tick after the continue). */
  function watch(player) {
    later(player, 1, () => {
      const state = states.get(player);
      if (!state || state.flambing || state.leaving) return;
      if (Scenes.chatOpen(player)) return watch(player);
      leave(player, DRAGON_TILE);
    });
  }

  function appear(player) {
    const scene = Scenes.get(player);
    const state = states.get(player);
    if (!scene || !state || state.dragon) return;
    state.dragon = Scenes.actor(scene, KKLIK, DRAGON_TILE);
    state.dragon?.setPositionToFace(player.getLocation());
    state.dragon?.performAnimation(new Animation(3251)); // fairy_appear
    sound(player, 1007); // 100_fairy_dragon_appear
    later(player, 1, () => {
      Scenes.face(player, [DRAGON_TILE[0], DRAGON_TILE[1]]);
      camera(player, scene, [1888, 4961, 575], SLOW, true);
    });
  }

  /** "npc-dialogue:line" inside the scene: K'klik's entrance and the flambe. */
  function handleKKlikLine(request) {
    const state = states.get(request.player);
    if (!state?.talking || !Scenes.get(request.player)) return;
    if (request.text === FIRST_LINE && !state.dragon) {
      request.after = () => appear(request.player);
      request.pauseTicks = 5;
      return;
    }
    if (request.npcId !== KKLIK || !FLAMBE_LINES.has(request.text)) return;
    // With ice gloves the conversation ends on "Sure, that's easy."; without, on "Okay, if you're sure."
    if (request.text === "Sure, that's easy." && !wearsIceGloves(request.player)) return;
    request.after = () => startFlambe(request.player);
  }

  /** The transcript's own flambe messages are the scene's here (capture tick 3090). */
  function handleKKlikAction(event) {
    if (!states.get(event.player)?.flambing) return;
    if (event.stepId === "AprD5B" || event.stepId === "IRpgsV") event.handled = true;
  }

  function startFlambe(player) {
    const scene = Scenes.get(player);
    const state = states.get(player);
    if (!scene || !state || state.flambing) return;
    state.flambing = true;
    const dragon = state.dragon;
    if (dragon) {
      dragon.moveTo(Scenes.tileFor(scene, FLAME_TILE));
      dragon.setPositionToFace(player.getLocation());
    }
    const sender = player.getPacketSender();
    sender.sendSong(SILENCE);
    sender.sendJingle(SUSPENSE);
    camera(player, scene, [1890, 4967, 500], DRIFT);
    camera(player, scene, [1888, 4961, 100], FAST, true);
    later(player, 2, () => {
      player.performGraphic(new Graphic(579)); // chickenquest_dragonfire_spot
      player.performAnimation(new Animation(3348)); // brulee_cooking
      Scenes.face(player, [FLAME_TILE[0], FLAME_TILE[1]]);
      if (dragon) {
        Scenes.face(dragon, player.getLocation());
        dragon.performAnimation(new Animation(3346)); // fairy_dragon_flame
      }
      graphicAt(player, scene, 579, FIRE_TILE);
      sound(player, 1012); // 100_flambe
      sound(player, 1012);
      burn(player);
    });
    later(player, 7, () => {
      player.performAnimation(new Animation(-1));
      flambe(player);
    });
    later(player, 8, () => {
      player.getPacketSender().sendSong(MUSIC);
      hit(player, 0, HitMask.BLUE);
    });
    later(player, 10, () => leave(player, FLAME_TILE));
  }

  /** The flambe's fire on the player (capture tick 3085): nothing through ice gloves, else the Wiki's dragonfire. */
  function burn(player) {
    if (wearsIceGloves(player)) return hit(player, 0, HitMask.RED);
    const shielded = wearsAntiDragonShield(player);
    if (shielded) player.sendMessage("Your shield absorbs most of the dragon fire!");
    const max = shielded ? FLAMBE_SHIELDED_MAX_HIT : FLAMBE_MAX_HIT;
    const damage = Math.floor(random() * (max + 1));
    hit(player, damage, damage > 0 ? HitMask.RED : HitMask.BLUE);
  }

  function hit(player, damage, mask) {
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, mask)]);
  }

  function leave(player, dragonTile) {
    const scene = Scenes.get(player);
    const state = states.get(player);
    if (!scene || !state || state.leaving) return;
    state.leaving = true;
    graphicAt(player, scene, 86, dragonTile); // smokepuff
    sound(player, 1011); // 100_fairy_dissappear
    Scenes.fade(player, true);
    later(player, 3, () => {
      Scenes.end(player, false, { release: false });
      player.moveTo(new api.core.Location(...state.origin));
      Scenes.controls(player, true, true);
      Scenes.later(player, 4, () => {
        Scenes.controls(player, false);
        player.getPacketSender().sendCameraReset();
        Scenes.fade(player, false);
      });
    });
  }

  function cancel(player) {
    states.delete(player);
    player.setAttribute(SCENE_EXIT_ATTRIBUTE, null);
    player.getPacketSender().sendInterfaceRemoval();
    Scenes.controls(player, false);
    Scenes.fade(player, false);
  }

  function sceneEnded(player, _scene, logout) {
    const state = states.get(player);
    // A logout is saved on the scene's exit (the rub tile) by Scenes.end itself; otherwise the move back is leave()'s.
    player.setAttribute(SCENE_EXIT_ATTRIBUTE, null);
    if (logout || !state?.leaving) states.delete(player);
    else Scenes.later(player, 4, () => states.delete(player));
  }

  function playing(player) {
    return states.has(player);
  }

  /** The quest's logout handler: a logout during the fade, before the instance, keeps the player where they rubbed. */
  function logout(player) {
    if (!states.has(player) || Scenes.get(player)) return;
    states.delete(player);
    player.setAttribute(SCENE_EXIT_ATTRIBUTE, null);
    Scenes.controls(player, false);
  }

  /** The quest's login handler: a player saved inside the copy (the server stopped there) comes back on the rub tile. */
  function recover(player) {
    const exit = player?.getAttribute?.(SCENE_EXIT_ATTRIBUTE);
    if (!Array.isArray(exit) || states.has(player)) return;
    player.setAttribute(SCENE_EXIT_ATTRIBUTE, null);
    player.moveTo(new api.core.Location(...exit));
  }

  /** "gravestones:grave-location": a death in the copy (the flambe's fire) leaves the grave on the rub tile. */
  function graveAtRubTile(request) {
    const state = states.get(request?.player);
    if (!state || !Scenes.get(request.player)) return;
    const [x, y, z = 0] = state.origin;
    request.tile = { x, y, z };
  }

  api.persistAttribute(SCENE_EXIT_ATTRIBUTE, null, { boundToPlace: true });

  return { summon, handleLine: handleKKlikLine, handleAction: handleKKlikAction, playing, logout, recover, graveAtRubTile };
};
