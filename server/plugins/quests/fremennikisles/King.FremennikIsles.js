/**
 * The Fremennik Isles: the bridge to the Ice Troll King's lair, his fight and his head.
 *
 * Sources: rsprox 243/970784 (R; the whole way from the bridge to the head, as decoded tick by tick in the review of PR
 * 9251), two videos of live OSRS measured frame by frame for what that leaves out, and the OSRS Wiki:
 * - V1: https://www.youtube.com/watch?v=lN7lmxbMYfQ (crossing 29:06-29:17, death and head 30:18-30:29);
 * - V2: https://www.youtube.com/watch?v=HcZR9PLnh_s (crossing 22:15-22:22, death and head 22:49-22:59).
 *
 * The crossing: the screen fades out at the bridge's north end, and a tick later (V1) the player is on the bridge in a copy of
 * the lair (V1: its edges cut the minimap at the chunk borders). In ticks from the copy (R): +5 the fade in, and the same gap
 * jump as the Agility shortcut's; +6 the step off the bridge; +7 the camera shakes; +9 the shaking stops, "What was that!",
 * the King's roar and the camera's cut to him; +10 to +13 he walks four tiles north; +14 the player's own camera and controls are back and the fade's overlay closes;
 * +15 his first throw. The minimap and side tabs stay up throughout (V1).
 *
 * His death (R, V1): the body lies for 5 ticks after the death animation starts, then the corpse loc takes its place.
 * Decapitating it, from the option (R): +0 the camera cuts to the player, who reaches down; +4 they hold the head up; +8 the
 * camera comes back and the head is in the inventory. The player stands still beside the corpse, south of whichever half is
 * nearer: the west one in R, the east one in V2, each with the camera the same way off. The corpse stays, without its head.
 *
 * Leaving by a bridge (R): the screen fades out at once, +2 the real map, +4 the fade in and the shortcut's jump over the
 * real bridge.
 *
 * Wiki (The Fremennik Isles): "The 10 ice trolls and Ice Troll King do not need to be defeated again; returning to the lair
 * will transport the player directly to the Troll King's corpse", and a lost head "can be recovered" from it. King of the
 * Trolls plays "during the battle"; R has no track of its own for the fight.
 *
 * Ours, for want of a source: a King left alive starts afresh; the return to the corpse uses the crossing's fade, and the
 * corpse lies where he did in R, V1 and V2 (the Wiki's pin, 2386,10255, is the middle of that 2 x 2 body); a corpse whose
 * south side is walled off lies there too; and a head in the bank does not count as lost.
 */
const { createQuestScenes } = require("../QuestScenes");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const CameraShake = require("../../interface/CameraShake.plugin");

const PLANE = 1;
/** The rope bridges at the lair's north and east (rope_bridge_end_*), with the lair's own side of each. */
const NORTH_BRIDGE = new Set([21316, 21317]);
const EAST_BRIDGE = new Set([21318, 21319]);
const NORTH_LANDING = [2385, 10264, PLANE];
const NORTH_LAIR_SIDE = [2385, 10259, PLANE];
const EAST_LAIR_SIDE = [2393, 10258, PLANE];
const BRIDGE_TOP = [2385, 10263, PLANE];
const BRIDGE_END = [2385, 10260, PLANE];
/** The gap jump of the bridges' Agility shortcuts (agility-shortcuts.json, rsprox 3026). */
const JUMP = { anim: 3067, delay: 20, speed: [53, 85], dir: "south" };
const JUMP_SOUND = { sound: 2465, delay: 20 };

/** The copy's 4 x 3 chunks: V1's minimap ends at x 2399 and y 10263. */
const INSTANCE = { sourceChunk: [296, 1280], size: [4, 3] };
const BOUNDS = [[2368, 2399, 10240, 10263, PLANE]];

const KING_START = [2385, 10250, PLANE];
const KING_ADVANCE = [2385, 10254, PLANE];
const KING_CAMERA = { from: [2385, 10258, 550], to: [2385, 10253, 550], look: [2385, 10252, 300], pace: 1 };
/** From the player's tile beside the corpse, which it keeps in view as it moves west. */
const HEAD_CAMERA = { from: [3, 4, 600], to: [0, 4, 600], look: [0, 0, 90], pace: 2 };
/** The corpse's south-west tile when the player comes back. */
const CORPSE_TILE = [KING_ADVANCE[0], KING_ADVANCE[1]];

const CORPSE = 21622; // fris_troll_king_dead_head
const CORPSE_NO_HEAD = 21623; // fris_troll_king_dead_nohead
const SEQ = { reach: 5776, holdAloft: 5777 }; // fris_human_dead_king_reach, _hold_aloft
const ROAR = 3405; // fi_trollking_roar
const MUSIC = 226; // King of the Trolls
/** Slot, random amplitude, sine amplitude and frequency. */
const SHAKE = [1, 64, 32, 64];

/** Ticks from the fade out to the copy. */
const COPY_DELAY = 1;
/** Ticks from the copy. */
const CROSSING = { fadeIn: 5, shake: 7, king: 9, advance: 10, fight: 14, firstThrow: 15 };
/** Ticks from Decapitate. */
const BEHEADING = { holdAloft: 4, done: 8 };
/** Ticks from the click on a bridge in the copy; the shortcut steps onto the bridge a tick before its jump. */
const LEAVING = { map: 2, shortcut: 3 };

const KING_SLAIN_ATTRIBUTE = "quest.the_fremennik_isles.king-slain";

module.exports = function createKingEncounter(api, { killsLeft, isOver, hasTakenHead, ownsHead, onSlain, onHeadTaken, headId }) {
  const { Animation, Location, MapObjects, NpcIdentifiers, RegionManager } = api.core;
  const scenes = createQuestScenes(api, { onEnd, recoveryAttribute: "fremennik-isles:lair-exit" });
  /** Players between the real bridge and the copy, either way. */
  const crossing = new WeakSet();
  api.persistAttribute(KING_SLAIN_ATTRIBUTE);
  ObstacleRunner.init(api);

  // The stage alone tells it for a player who was given the head before there was a corpse.
  const slain = (player) => Number(player.getAttribute(KING_SLAIN_ATTRIBUTE)) === 1 || hasTakenHead(player);
  function markSlain(player) {
    player.setAttribute(KING_SLAIN_ATTRIBUTE, 1);
    onSlain(player);
  }
  const held = (player, on) => player.getMovementQueue().reset().setBlockMovement(on);
  const inTransit = (scene) => scene.phase === "crossing" || scene.outward === true;
  const scripted = (scene) => inTransit(scene) || scene.phase === "beheading";

  function onEnd(player, scene, logout) {
    // Cut short (an admin teleport, a death): the fade's overlay would otherwise stay up.
    if (!logout && scripted(scene)) scenes.closeFade(player);
  }

  /** A step of the scene. Tasks run before the area sees that something else has moved the player out of the copy. */
  function at(scene, ticks, run) {
    scenes.later(scene, ticks, () => {
      if (scene.area?.contains(scene.owner.getLocation())) run();
    });
  }

  /** Cuts to `from`, then drifts to `to`, `pace` units a client cycle. */
  function drift(player, { from, to, look, pace }) {
    scenes.camera(player, from, look);
    scenes.camera(player, to, look, { rate: pace, rate2: 0 }, scenes.CAMERA_RATES);
  }

  /** Counted as he starts to die, so a player who leaves before the body settles still finds the corpse. */
  function noteDeath(player, scene) {
    if (scene?.phase !== "fight" || !scene.king?.isDyingFunction?.()) return;
    scene.phase = "slain";
    markSlain(player);
  }

  function rules(player) {
    const sceneOf = () => scenes.get(player);
    return {
      beforeEnd() {
        noteDeath(player, sceneOf());
        // A jump or knockback left running would be finished by the logout's hook, after the scene has moved the player
        // out, and save them inside the copy.
        ObstacleRunner.completeNow(player);
      },
      canAttack: () => (inTransit(sceneOf()) ? false : null),
      canTeleport: () => (scripted(sceneOf()) ? false : null),
      npcAggression: () => null,
      get musicTrack() { return sceneOf()?.king ? MUSIC : null; },
      process(mobile) {
        const scene = sceneOf();
        if (mobile !== player || !scene) return;
        noteDeath(player, scene);
        // A kill credited to nobody (a ring of recoil's alone) has no death hook.
        if (scene.phase === "slain" && scene.king?.isRegistered() === false) defeated(player, scene.king);
      },
    };
  }

  function refusal(left) {
    return left === 1
      ? "You have one more troll to kill before you can kill the Troll King."
      : `You have ${left} more trolls to kill before you can kill the Troll King.`;
  }

  /** The bridges, in the real cave and in the copy. False leaves the crossing to the Agility shortcut. */
  function useBridge(event) {
    const { player, objectId } = event;
    if (!NORTH_BRIDGE.has(objectId) && !EAST_BRIDGE.has(objectId)) return false;
    const scene = scenes.get(player);
    if (scene) {
      if (!scripted(scene)) leaveBy(scene, event);
      return true;
    }
    if (crossing.has(player)) return true;
    if (!NORTH_BRIDGE.has(objectId) || isOver(player) || player.getLocation().getY() < NORTH_LANDING[1]) return false;
    const left = killsLeft(player);
    if (left > 0) {
      player.sendMessage(refusal(left));
      return true;
    }
    cross(player);
    return true;
  }

  function cross(player) {
    crossing.add(player);
    held(player, true);
    player.getCombat().reset();
    scenes.fade(player, true);
    scenes.later(player, COPY_DELAY, () => {
      crossing.delete(player);
      if (stillAt(player, NORTH_LANDING)) openLair(player);
      else letGo(player);
    });
  }

  const stillAt = (player, tile) => player.getHitpoints() > 0
    && player.getLocation().getDistance(new Location(...tile)) <= 2;

  /** Killed by a troll, or already teleporting, on a tick between the real map and the copy. */
  function letGo(player) {
    held(player, false);
    scenes.closeFade(player);
  }

  function openLair(player) {
    const returning = slain(player);
    const [x, y] = CORPSE_TILE;
    const scene = scenes.open(player, "Ice Troll King's lair", BOUNDS, rules(player), {
      instance: INSTANCE, at: returning ? [x, y - 1, PLANE] : BRIDGE_TOP, exit: NORTH_LANDING,
    });
    scene.phase = "crossing";
    held(player, true);
    if (returning) {
      layCorpse(scene, CORPSE_TILE);
      at(scene, CROSSING.fadeIn, () => {
        scenes.fade(player, false);
        scene.phase = "slain";
        held(player, false);
      });
      return;
    }
    at(scene, CROSSING.fadeIn, () => {
      ObstacleRunner.sendFade(player, false);
      const tile = (source) => {
        const to = scenes.tileFor(scene, source);
        return [to.getX(), to.getY()];
      };
      // The player's tile is the far end's from the jump's first tick on, as live sends it.
      ObstacleRunner.run({ player }, [
        JUMP_SOUND,
        { ...JUMP, move: tile(BRIDGE_END), ticks: 0 },
        { tele: tile(BRIDGE_END), preserveForceMovement: true },
        { wait: 1 },
        { walk: [tile(NORTH_LAIR_SIDE)] },
      ], { keepAnimation: true, onFinish: () => { if (scenes.get(player) === scene && scene.phase === "crossing") held(player, true); } });
    });
    at(scene, CROSSING.shake, () => CameraShake.send(player.getPacketSender(), "atmospheric", ...SHAKE));
    at(scene, CROSSING.king, () => {
      player.forceChat("What was that!");
      scene.king = scenes.actor(scene, NpcIdentifiers.ICE_TROLL_KING, KING_START, [KING_START[0], KING_START[1] - 1]);
      if (!scene.king) return scenes.end(player, false);
      player.getPacketSender().sendCameraReset();
      drift(player, KING_CAMERA);
      scene.king.forceChat("Gruurg!");
      player.getPacketSender().sendSoundEffect(ROAR, 1, 0);
    });
    at(scene, CROSSING.advance, () => scenes.walk(scene.king, KING_ADVANCE));
    at(scene, CROSSING.fight, () => {
      player.getPacketSender().sendCameraReset();
      scenes.closeFade(player);
      held(player, false);
      scene.phase = "fight";
    });
    at(scene, CROSSING.firstThrow, () => scene.king?.getCombat().attack(player));
  }

  /** The copy ends on the real tile and the player crosses the real bridge by its Agility shortcut. */
  function leaveBy(scene, { objectId, location, definition, clickType, option }) {
    const player = scene.owner;
    const bridge = scenes.toSource(player, new Location(location.x, location.y, location.z));
    // The click runs before the area's process has seen a King dying since the last tick.
    noteDeath(player, scene);
    scene.outward = true;
    held(player, true);
    player.getCombat().reset();
    scenes.fade(player, true);
    at(scene, LEAVING.map, () => {
      scene.outward = false;
      scenes.end(player, false);
      held(player, true);
      crossing.add(player);
      const from = player.getLocation().clone();
      scenes.later(player, LEAVING.shortcut - LEAVING.map, () => {
        crossing.delete(player);
        const object = MapObjects.get(objectId, bridge, null);
        if (!object || !stillAt(player, [from.getX(), from.getY(), from.getZ()])) return letGo(player);
        held(player, false);
        api.emitObjectInteraction({
          player, object, definition, objectId, clickType, option, handled: false,
          location: { x: bridge.getX(), y: bridge.getY(), z: bridge.getZ() },
        });
        // With the jump.
        scenes.later(player, 1, () => scenes.fade(player, false));
      });
    });
  }

  /** Clicks inside the copy walk to the copy's own tiles, not to the shortcut's real ones. */
  function route(event) {
    const { player, objectId } = event;
    const scene = scenes.get(player);
    if (!scene) return;
    let tile = null;
    if (NORTH_BRIDGE.has(objectId)) tile = NORTH_LAIR_SIDE;
    else if (EAST_BRIDGE.has(objectId)) tile = EAST_LAIR_SIDE;
    else if (objectId === CORPSE) tile = besideCorpse(scene, player);
    if (!tile) return;
    const to = scenes.tileFor(scene, tile);
    event.destination = { x: to.getX(), y: to.getY(), z: to.getZ() };
  }

  function standable(scene, x, y) {
    return !RegionManager.blocked(scenes.tileFor(scene, [x, y, PLANE]), scene.area);
  }

  /** The tile south of the corpse's half that is nearer to the player; null when neither can be stood on. */
  function besideCorpse(scene, player) {
    const [x, y] = scene.corpse;
    const from = scenes.toSource(player).getX();
    const halves = (from > x ? [x + 1, x] : [x, x + 1]).filter((half) => standable(scene, half, y - 1));
    return halves.length > 0 ? [halves[0], y - 1, PLANE] : null;
  }

  function layCorpse(scene, [x, y]) {
    scene.corpse = [x, y];
    showCorpse(scene, !ownsHead(scene.owner));
  }

  function showCorpse(scene, head) {
    const [x, y] = scene.corpse;
    scenes.loc(scene, { id: head ? CORPSE : CORPSE_NO_HEAD, x, y, z: PLANE });
  }

  /** The King's death hook, as his body goes: the corpse takes its place. True when he was this player's. */
  function defeated(player, npc) {
    const scene = scenes.get(player);
    if (!scene || scene.king !== npc) return false;
    // NPCDeathTask owns the removal of the body.
    scene.actors.splice(scene.actors.indexOf(npc), 1);
    scene.king = null;
    scene.phase = "slain";
    markSlain(player);
    const at = scenes.toSource(player, npc.getLocation());
    const [x, y] = [at.getX(), at.getY()];
    layCorpse(scene, standable(scene, x, y - 1) || standable(scene, x + 1, y - 1) ? [x, y] : CORPSE_TILE);
    return true;
  }

  function decapitate(event) {
    const { player, objectId } = event;
    if (objectId !== CORPSE) return false;
    const scene = scenes.get(player);
    if (scene?.phase !== "slain") return true;
    if (player.getInventory().getFreeSlots() < 1) {
      player.getInventory().full();
      return true;
    }
    scene.phase = "beheading";
    held(player, true);
    const tile = scenes.toSource(player);
    scenes.face(player, [tile.getX(), scene.corpse[1]]);
    const beside = ([dx, dy, height]) => [tile.getX() + dx, tile.getY() + dy, height];
    drift(player, {
      from: beside(HEAD_CAMERA.from), to: beside(HEAD_CAMERA.to), look: beside(HEAD_CAMERA.look), pace: HEAD_CAMERA.pace,
    });
    player.performAnimation(new Animation(SEQ.reach));
    at(scene, BEHEADING.holdAloft, () => {
      showCorpse(scene, false);
      player.performAnimation(new Animation(SEQ.holdAloft));
    });
    at(scene, BEHEADING.done, () => {
      scene.phase = "slain";
      player.getPacketSender().sendCameraReset();
      held(player, false);
      // An item taken off during the scene can have filled the slot: the head stays on the corpse.
      if (player.getInventory().getFreeSlots() < 1) {
        player.getInventory().full();
        showCorpse(scene, true);
        return;
      }
      player.getInventory().adds(headId, 1);
      onHeadTaken(player);
    });
    return true;
  }

  return { useBridge, route, decapitate, defeated, scenes };
};
module.exports.KING_SLAIN_ATTRIBUTE = KING_SLAIN_ATTRIBUTE;
