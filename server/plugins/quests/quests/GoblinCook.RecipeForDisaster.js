/**
 * Recipe for Disaster, Freeing the Goblin generals: Mudknuckles's kitchens and his explosion.
 *
 * From the user's rsprox recording RFD-GoblinGenerals (rev 243.1, 2026-12-16; ticks below are its own):
 * - The Goblin Village ladder (12389, 2960,3507) leads to the intact kitchen (2981,9915; Goblin Cook 4850) until the
 *   explosion, and to the burnt kitchen (2981,9875; charred cook 4851) after it (ticks 633, 724, 1610). Its ladders up are
 *   12390 (2981,9916) and 12391 (2981,9876), both to 2960,3506. Live puts each visit in an instance; here the two kitchens
 *   are the real map squares.
 * - Handing in the charcoal (ticks 864-959): the conversation ends on "Must be moving. Follow me.", the charcoal goes and
 *   100goblin (1867) becomes 15. The rest is a scene with overhead lines, not chat boxes: the cauldron shakes and blows up,
 *   a white fade shows the goblins on the surface as it flies through the roof (100goblin_explosion, 1868, becomes 2), and
 *   a second fade shows the burnt kitchen with Mudknuckles peeling off the wall. The words are Transcript:Recipe for
 *   Disaster/Freeing the Goblin generals; the speakers are the capture's (the green goblin says "Ah. That'd be
 *   Mudknuckles again then.", tick 921).
 */
const { createQuestScenes } = require("../QuestScenes");
const CameraShake = require("../../interface/CameraShake.plugin");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const SCENE_EXIT_ATTRIBUTE = "recipe-for-disaster:goblin-cook-scene-exit";
const VILLAGE_LADDER = { id: 12389, x: 2960, y: 3507 };
const KITCHEN_LADDER_UP = { id: 12390, x: 2981, y: 9916 };
const BURNT_LADDER_UP = { id: 12391, x: 2981, y: 9876 };
const VILLAGE_LANDING = [2960, 3506, 0];
const KITCHEN_LANDING = [2981, 9915, 0];
const BURNT_LANDING = [2981, 9875, 0];
/** The three copies the scene plays in: chunk of the south-west corner, chunks wide and high. */
const KITCHEN = { sourceChunk: [2968 >> 3, 9904 >> 3], size: [3, 2] };
const SURFACE = { sourceChunk: [2936 >> 3, 3488 >> 3], size: [5, 5] };
const BURNT = { sourceChunk: [2968 >> 3, 9864 >> 3], size: [3, 2] };
const KITCHEN_BOUNDS = [[2968, 2991, 9904, 9919, 0]];
/** Where the player stands as the conversation ends (RFD-GoblinGenerals tick 864). */
const SCENE_START = [2981, 9908, 0];
/** The player's walk round to the cauldron's east side (ticks 864-866). */
const WALK = [[2982, 9909], [2983, 9909], [2983, 9910]];
const SURFACE_BOUNDS = [[2936, 2975, 3488, 3527, 0]];
const BURNT_BOUNDS = [[2968, 2991, 9864, 9879, 0]];
/** cam_moveto_v3 / cam_lookat_v3 rate 0, rate2 100, as captured. */
const CUT = { rate: 0, rate2: 100, heightRelative: false };
const WHITE = 0xffffff;
const SOUND_VOLUME = 255;
const SHAKE_AXES = 5;

const COOK = 4850; // goblin_cook
const COOK_ON_WALL = 4852; // goblin_cook_on_wall
const COOK_CHARRED = 4851; // goblin_cook_charred
const RED_GOBLIN = 660; // goblin_red_soldier_7
const GREEN_GOBLIN = 663; // goblin_green_soldier_3
const CAULDRON_SHAKE = 12401; // 100_goblin_cauldren_shake
const CAULDRON_BLAST = 12402; // 100_goblin_cauldren_blast
const CAULDRON_TILE = [2980, 9910, 0];

module.exports = function createGoblinCook(api, { exploded, onCharcoal, onExplosion }) {
  const { Animation, Graphic, Location } = api.core;
  // The scene's exit is saved while it plays and restored by the quest's own login handler (`recover`),
  // so the quest keeps one login hook.
  const Scenes = createQuestScenes(api, { onEnd: sceneEnded });
  api.persistAttribute(SCENE_EXIT_ATTRIBUTE, null, { boundToPlace: true });
  const playing = new WeakSet();

  function at(scene, [x, y, z = 0]) { return Scenes.tileFor(scene, [x, y, z]); }
  function sound(player, id) { player.getPacketSender().sendSoundEffect(id, 1, 0, SOUND_VOLUME); }
  function shake(player, axis, random) { CameraShake.send(player.getPacketSender(), "atmospheric", axis, random, 0, 0); }
  function stopShakes(player) { for (let axis = 0; axis < SHAKE_AXES; axis++) shake(player, axis, 0); }
  function anim(mobile, id, delay = 0) { mobile?.performAnimation?.(new Animation(id, delay)); }
  function say(mobile, text) { mobile?.forceChat?.(text); }
  function camera(player, scene, [mx, my, mh], look, rates = CUT) {
    const move = at(scene, [mx, my]);
    const sender = player.getPacketSender();
    sender.sendCameraMoveTo(move.getX(), move.getY(), mh, rates);
    if (look) {
      const [lx, ly, lh] = look;
      const tile = at(scene, [lx, ly]);
      sender.sendCameraLookAt(tile.getX(), tile.getY(), lh, CUT);
    }
  }
  function walkPlayer(player, scene, tiles, tilesPerTick = 1) {
    const path = tiles.map((tile) => at(scene, tile)).map((tile) => [tile.getX(), tile.getY()]);
    player.getMovementQueue().reset();
    ObstacleRunner.run({ player }, [{ walk: path, tilesPerTick }], {});
  }

  /** The scene's timeline, keyed by ticks after the last continue (capture tick 864 = 0). */
  function play(player) {
    if (playing.has(player)) return;
    playing.add(player);
    onCharcoal(player);
    // From where the player stands beside the walk's first tile. Mudknuckles wanders, so the player can be further off,
    // or in the burnt kitchen (an old save whose cook is the charred one). Ours: the scene then starts on the capture's
    // tile (864), so the walk is over before the player turns to the cauldron and never crosses it.
    const here = Scenes.toSource(player);
    const beside = here.getZ() === 0 && Math.abs(here.getX() - WALK[0][0]) <= 1 && Math.abs(here.getY() - WALK[0][1]) <= 1;
    const start = beside ? [here.getX(), here.getY(), 0] : SCENE_START;
    const scene = Scenes.open(player, "Recipe for Disaster: Mudknuckles's explosion", KITCHEN_BOUNDS,
      { canTeleport: () => false, npcAggression: () => false },
      { instance: KITCHEN, at: start, exit: BURNT_LANDING });
    player.setAttribute(SCENE_EXIT_ATTRIBUTE, BURNT_LANDING);
    const cook = Scenes.actor(scene, COOK, [2982, 9908, 0]);
    const later = (ticks, run) => Scenes.later(scene, ticks, () => { if (Scenes.get(player) === scene) run(); });

    // Round the cauldron (864-866).
    walkPlayer(player, scene, WALK);
    Scenes.walk(cook, [2982, 9909, 0]);
    later(1, () => Scenes.walk(cook, [2981, 9909, 0]));
    later(3, () => {
      // He arrives on tick 2 here (865 live), and a turn sent with a step is lost to the step's own facing.
      Scenes.face(cook, [2981, 9910]);
      player.getMovementQueue().reset().setBlockMovement(true);
      Scenes.face(player, [2982, 9910]);
      camera(player, scene, [2979, 9914, 325], [2981, 9911, 325]);
    });
    later(4, () => say(player, "Are you sure this is a good idea?"));
    later(9, () => say(cook, "Absolutely, best idea Mudknuckles ever had."));
    later(13, () => say(player, "I'm really not convinced that..."));
    later(17, () => {
      Scenes.loc(scene, { id: CAULDRON_SHAKE, x: CAULDRON_TILE[0], y: CAULDRON_TILE[1], type: 10, face: 0 });
      sound(player, 1024); // 100_cauldron_shake
    });
    later(19, () => say(player, "Should it shake like that?"));
    later(22, () => shake(player, 3, 1));
    later(23, () => anim(player, 2105)); // emote_panic
    later(26, () => {
      player.getMovementQueue().setBlockMovement(false);
      walkPlayer(player, scene, [[2985, 9910], [2987, 9910]], 2);
    });
    later(28, () => {
      say(cook, "It fine, it...");
      anim(cook, 3400, 12); // 100_goblin_thrown_back
      Scenes.loc(scene, { id: CAULDRON_BLAST, x: CAULDRON_TILE[0], y: CAULDRON_TILE[1], type: 10, face: 0 });
      sound(player, 1021); // 100_cauldron_explodes
    });
    later(29, () => Scenes.fade(player, true, 15, 255, WHITE));
    later(30, () => surface(player, scene));
  }

  /** Meanwhile on the surface (894-928). */
  function surface(player, scene) {
    Scenes.controls(player, true, true);
    Scenes.hideTabs(player);
    stopShakes(player);
    Scenes.swap(scene, SURFACE, [2968, 3506, 0], SURFACE_BOUNDS);
    const later = (ticks, run) => Scenes.later(scene, ticks, () => { if (Scenes.get(player) === scene) run(); });
    const red = Scenes.actor(scene, RED_GOBLIN, [2954, 3502, 0]);
    let green = null;
    later(1, () => {
      Scenes.fade(player, false, 50, 255, WHITE);
      sound(player, 2425); // whiteout
      player.getPacketSender().sendCameraReset();
      camera(player, scene, [2959, 3508, 475], [2955, 3505, 150]);
      Scenes.walk(red, [2954, 3504, 0]);
    });
    later(5, () => {
      say(red, "What that noise?");
      Scenes.face(red, player.getLocation());
      sound(player, 1020); // 100_cauldron_outside_first
      green = Scenes.actor(scene, GREEN_GOBLIN, [2954, 3509, 0]);
      Scenes.walk(green, [2954, 3505, 0]);
    });
    later(10, () => say(red, "You just hear that?"));
    later(12, () => Scenes.face(green, player.getLocation()));
    later(14, () => say(green, "Hear what?"));
    later(18, () => say(red, "Now there shaking too!"));
    later(19, () => {
      shake(player, 3, 1);
      sound(player, 1023); // 100_cauldron_outside_second
    });
    later(22, () => {
      camera(player, scene, [2960, 3519, 1000], [2955, 3505, 250]);
      Scenes.actor(scene, 662, [2957, 3508, 0]);
      const runner = Scenes.actor(scene, 666, [2956, 3500, 0]);
      Scenes.actor(scene, 657, [2959, 3499, 0]);
      later(3, () => Scenes.walk(runner, [2962, 3503, 0]));
    });
    later(24, () => {
      const sender = player.getPacketSender();
      sender.sendGraphic(Graphic.atHeight(582, 0, 20), at(scene, [2960, 3504])); // 100_goblin_cauldren_roof_flames
      // 100_goblin_cauldren_tumble: cycles 25 to 115, angle 25, height 150 both ends.
      sender.sendProjectile(at(scene, [2961, 3505]), at(scene, [2943, 3503]), 0, 115, 581, 37, 37, null, 25, 25, 0);
      shake(player, 3, 3);
    });
    later(25, () => {
      onExplosion(player);
      shake(player, 3, 5);
    });
    later(26, () => shake(player, 3, 1));
    later(27, () => say(green, "Ah. That'd be Mudknuckles again then.")); // goblin_green_soldier_3, tick 921
    later(33, () => Scenes.fade(player, true, 35, 255, WHITE));
    later(35, () => burnt(player, scene));
  }

  /** Back in the now scorched basement (929-959). */
  function burnt(player, scene) {
    stopShakes(player);
    Scenes.swap(scene, BURNT, [2987, 9871, 0], BURNT_BOUNDS);
    const later = (ticks, run) => Scenes.later(scene, ticks, () => { if (Scenes.get(player) === scene) run(); });
    let cook = null;
    later(2, () => {
      Scenes.face(player, [2980, 9871]);
      anim(player, 2836); // terrified_emote
      cook = Scenes.actor(scene, COOK_ON_WALL, [2981, 9866, 0], [2981, 9874]);
    });
    later(3, () => {
      Scenes.fade(player, false, 50, 255, WHITE);
      sound(player, 2425);
      camera(player, scene, [2980, 9871, 600], [2986, 9871, 175]);
    });
    later(7, () => camera(player, scene, [2972, 9871, 600], null, { rate: 1, rate2: 20, heightRelative: false }));
    later(12, () => say(player, "Mudknuckles?"));
    later(15, () => camera(player, scene, [2981, 9872, 525], [2981, 9866, 75]));
    later(17, () => {
      anim(cook, 3402); // 100_goblin_fall_from_wall
      sound(player, 1028); // 100_goblin_falls
    });
    later(22, () => cook?.setNpcTransformationId?.(COOK_CHARRED));
    later(23, () => say(cook, "It..."));
    later(25, () => say(cook, "It worked!"));
    later(28, () => anim(cook, -1));
    later(29, () => Scenes.walk(cook, [2981, 9871, 0]));
    later(30, () => {
      Scenes.end(player, false);
      say(player, "It did... ?!");
    });
  }

  function sceneEnded(player, scene, logout) {
    playing.delete(player);
    player.setAttribute(SCENE_EXIT_ATTRIBUTE, null);
    if (logout) return;
    stopShakes(player);
    Scenes.closeFade(player);
    Scenes.restoreTabs(player);
    player.getMovementQueue().setBlockMovement(false);
  }

  /** Climb-down/Climb-up on the kitchen ladders; returns whether it handled the click. */
  function ladder(event, action) {
    const { player, objectId, location } = event;
    const is = (spot) => objectId === spot.id && location?.x === spot.x && location?.y === spot.y;
    let destination = null;
    let climb = "ladders:climbUp";
    if (action === "Climb-down" && is(VILLAGE_LADDER)) {
      destination = exploded(player) ? BURNT_LANDING : KITCHEN_LANDING;
      climb = "ladders:climbDown";
    } else if (action === "Climb-up" && (is(KITCHEN_LADDER_UP) || is(BURNT_LADDER_UP))) {
      destination = VILLAGE_LANDING;
    }
    if (!destination) return false;
    api.emitCustomEvent(climb, { player, destination: new Location(...destination) });
    event.handled = true;
    return true;
  }

  /** A player saved inside the scene's copy (the server stopped there) comes back at the burnt kitchen. */
  function recover(player) {
    const exit = player.getAttribute?.(SCENE_EXIT_ATTRIBUTE);
    if (!Array.isArray(exit) || Scenes.get(player)) return;
    player.setAttribute(SCENE_EXIT_ATTRIBUTE, null);
    player.moveTo(new Location(...exit));
  }

  // A death in the copy leaves its grave at the exit, not in a copy that is about to go.
  api.onCustomEvent("gravestones:grave-location", (request) => {
    if (!playing.has(request?.player)) return;
    const [x, y, z = 0] = BURNT_LANDING;
    request.tile = { x, y, z };
  });

  return { play, ladder, recover, playing: (player) => playing.has(player) };
};
