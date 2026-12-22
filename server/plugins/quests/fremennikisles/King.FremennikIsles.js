/**
 * The Fremennik Isles: the bridge to the Ice Troll King's lair, his fight and his head.
 *
 * No recording holds the King (rsprox.net has no result for NPC 5822), so this follows two videos of live OSRS, measured
 * frame by frame, and the OSRS Wiki:
 * - V1: https://www.youtube.com/watch?v=lN7lmxbMYfQ (crossing 29:06-29:17, death and head 30:18-30:29);
 * - V2: https://www.youtube.com/watch?v=HcZR9PLnh_s (crossing 22:15-22:22, death and head 22:49-22:59).
 *
 * The crossing, in ticks from the arrival at the bridge's north end: +0 the screen starts to fade out; +1 the player is on the
 * bridge in a copy of the lair (its edges cut the minimap at the chunk borders); +5 the fade in; +6 they cross to the south
 * end, two tiles a tick; +9 "What was that!", the camera cuts to the King, who roars and from +10 walks four tiles north; +14 the
 * player's own camera and controls are back and he attacks. The minimap and side tabs stay up throughout.
 *
 * His death: the body lies for 5 ticks after the death animation starts, then the corpse loc takes its place.
 * Decapitating it, from the option: +0 the camera cuts to the player, who reaches down; +4 they hold the head up; +7 they step
 * one tile west; +8 the camera comes back and the head is in the inventory. The corpse keeps lying there without its head.
 *
 * Both cameras were solved from V2's ground pattern against the cache's map (whole tiles, about 1 px off at 1080p): each keeps
 * drifting at a steady pace, 1 unit a client cycle in the King's shot and 2 in the head's.
 *
 * Wiki (The Fremennik Isles): "The 10 ice trolls and Ice Troll King do not need to be defeated again; returning to the lair
 * will transport the player directly to the Troll King's corpse", and a lost head "can be recovered" from it. The corpse's tile
 * is its page's map pin. King of the Trolls plays "during the battle".
 *
 * Ours, for want of a source: leaving by a bridge ends the copy (a King left alive starts afresh), the return to the corpse
 * uses the crossing's fade, a head in the bank does not count as lost, and a corpse whose south side is walled off lies on the
 * Wiki's tile instead.
 */
const { createQuestScenes } = require("../QuestScenes");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");

const PLANE = 1;
/** The rope bridges at the lair's north and east (rope_bridge_end_*), with the lair's own side of each. */
const NORTH_BRIDGE = new Set([21316, 21317]);
const EAST_BRIDGE = new Set([21318, 21319]);
const NORTH_LANDING = [2385, 10264, PLANE];
const NORTH_LAIR_SIDE = [2385, 10259, PLANE];
const EAST_LAIR_SIDE = [2393, 10258, PLANE];
const BRIDGE_TOP = [2385, 10263, PLANE];
const BRIDGE_WALK = [10262, 10261, 10260, 10259];

/** The copy's 4 x 3 chunks: V1's minimap ends at x 2399 and y 10263. */
const INSTANCE = { sourceChunk: [296, 1280], size: [4, 3] };
const BOUNDS = [[2368, 2399, 10240, 10263, PLANE]];

const KING_START = [2385, 10250, PLANE];
const KING_ADVANCE = [2385, 10254, PLANE];
/** Heights are over the tile's ground; looking this far down asks for the client's lowest pitch, as filmed. */
const KING_CAMERA = { from: [2385, 10258, 540], to: [2385, 10256, 540], look: [2385, 10244, 0], pace: 1 };
/** From the player's tile beside the corpse, which it keeps in view as it moves west. */
const HEAD_CAMERA = { from: [3, 4, 600], to: [0, 4, 600], look: [0, 0, 100], pace: 2 };
/** The Wiki's corpse pin; where he lies when the player comes back. */
const CORPSE_TILE = [2386, 10255];

const CORPSE = 21622; // fris_troll_king_dead_head
const CORPSE_NO_HEAD = 21623; // fris_troll_king_dead_nohead
const SEQ = { reach: 5776, holdAloft: 5777 }; // fris_human_dead_king_reach, _hold_aloft
const MUSIC = 226; // King of the Trolls

/** Ticks from the arrival at the bridge. */
const CROSSING = { copy: 1, fadeIn: 5, walk: 6, king: 9, advance: 10, fight: 14 };
/** Ticks from Decapitate. */
const BEHEADING = { holdAloft: 4, stepWest: 7, done: 8 };

const KING_SLAIN_ATTRIBUTE = "quest.the_fremennik_isles.king-slain";

module.exports = function createKingEncounter(api, { killsLeft, isOver, hasTakenHead, ownsHead, onHeadTaken, headId }) {
  const { Animation, Location, MapObjects, NpcIdentifiers, RegionManager } = api.core;
  const scenes = createQuestScenes(api, { onEnd, recoveryAttribute: "fremennik-isles:lair-exit" });
  /** Players between the bridge and the copy. */
  const crossing = new WeakSet();
  api.persistAttribute(KING_SLAIN_ATTRIBUTE);
  ObstacleRunner.init(api);

  // The stage alone tells it for a player who was given the head before there was a corpse.
  const slain = (player) => Number(player.getAttribute(KING_SLAIN_ATTRIBUTE)) === 1 || hasTakenHead(player);
  const held = (player, on) => player.getMovementQueue().reset().setBlockMovement(on);
  const scripted = (scene) => scene.phase === "crossing" || scene.phase === "beheading";

  function onEnd(player, scene, logout) {
    // Cut short (an admin teleport): the fade's overlay would otherwise stay up.
    if (!logout && scripted(scene)) scenes.closeFade(player);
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
    player.setAttribute(KING_SLAIN_ATTRIBUTE, 1);
  }

  function rules(player) {
    const sceneOf = () => scenes.get(player);
    return {
      beforeEnd() {
        noteDeath(player, sceneOf());
        // A walk or knockback left running would be finished by the logout's hook, after the scene has moved the player
        // out, and save them inside the copy.
        ObstacleRunner.completeNow(player);
      },
      canAttack: () => (sceneOf()?.phase === "crossing" ? false : null),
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
    scenes.later(player, CROSSING.copy, () => {
      crossing.delete(player);
      if (atBridge(player)) return openLair(player);
      // Killed by a troll, or already teleporting, on the tick between.
      held(player, false);
      scenes.closeFade(player);
    });
  }

  const atBridge = (player) => player.getHitpoints() > 0
    && player.getLocation().getDistance(new Location(...NORTH_LANDING)) <= 2;

  function openLair(player) {
    const returning = slain(player);
    const [x, y] = CORPSE_TILE;
    const scene = scenes.open(player, "Ice Troll King's lair", BOUNDS, rules(player), {
      instance: INSTANCE, at: returning ? [x + 1, y - 1, PLANE] : BRIDGE_TOP, exit: NORTH_LANDING,
    });
    scene.phase = "crossing";
    held(player, true);
    const at = (tick, run) => scenes.later(scene, tick - CROSSING.copy, run);
    at(CROSSING.fadeIn, () => scenes.fade(player, false));
    if (returning) {
      layCorpse(scene, CORPSE_TILE);
      at(CROSSING.fadeIn, () => {
        scene.phase = "slain";
        held(player, false);
      });
      return;
    }
    at(CROSSING.walk, () => ObstacleRunner.run({ player }, [{
      walk: BRIDGE_WALK.map((row) => {
        const tile = scenes.tileFor(scene, [NORTH_LAIR_SIDE[0], row, PLANE]);
        return [tile.getX(), tile.getY()];
      }),
      tilesPerTick: 2,
    }], { onFinish: () => { if (scenes.get(player) === scene && scene.phase === "crossing") held(player, true); } }));
    at(CROSSING.king, () => {
      player.forceChat("What was that!");
      scene.king = scenes.actor(scene, NpcIdentifiers.ICE_TROLL_KING, KING_START, [KING_START[0], KING_START[1] - 1]);
      if (!scene.king) return scenes.end(player, false);
      drift(player, KING_CAMERA);
      scene.king.forceChat("Gruurg!");
    });
    at(CROSSING.advance, () => scenes.walk(scene.king, KING_ADVANCE));
    at(CROSSING.fight, () => {
      player.getPacketSender().sendCameraReset();
      held(player, false);
      scene.phase = "fight";
      scene.king.getCombat().attack(player);
    });
  }

  /** The copy ends on the real tile and the player crosses the real bridge by its Agility shortcut. */
  function leaveBy(scene, { objectId, location, definition, clickType, option }) {
    const player = scene.owner;
    const at = scenes.toSource(player, new Location(location.x, location.y, location.z));
    scenes.end(player, false);
    held(player, true);
    scenes.later(player, 1, () => {
      held(player, false);
      const object = MapObjects.get(objectId, at, null);
      if (!object || player.getHitpoints() <= 0) return;
      api.emitObjectInteraction({
        player, object, definition, objectId, clickType, option, handled: false,
        location: { x: at.getX(), y: at.getY(), z: at.getZ() },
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
    else if (objectId === CORPSE && standable(scene, scene.corpse[0] + 1, scene.corpse[1] - 1)) {
      tile = [scene.corpse[0] + 1, scene.corpse[1] - 1, PLANE];
    }
    if (!tile) return;
    const to = scenes.tileFor(scene, tile);
    event.destination = { x: to.getX(), y: to.getY(), z: to.getZ() };
  }

  function standable(scene, x, y) {
    return !RegionManager.blocked(scenes.tileFor(scene, [x, y, PLANE]), scene.area);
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
    player.setAttribute(KING_SLAIN_ATTRIBUTE, 1);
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
    const [x, y] = scene.corpse;
    scenes.face(player, [scenes.toSource(player).getX(), y]);
    const beside = ([dx, dy, height]) => [x + 1 + dx, y - 1 + dy, height];
    drift(player, {
      from: beside(HEAD_CAMERA.from), to: beside(HEAD_CAMERA.to), look: beside(HEAD_CAMERA.look), pace: HEAD_CAMERA.pace,
    });
    player.performAnimation(new Animation(SEQ.reach));
    scenes.later(scene, BEHEADING.holdAloft, () => {
      showCorpse(scene, false);
      player.performAnimation(new Animation(SEQ.holdAloft));
    });
    scenes.later(scene, BEHEADING.stepWest, () => {
      if (scenes.toSource(player).getX() <= x || !standable(scene, x, y - 1)) return;
      const to = scenes.tileFor(scene, [x, y - 1, PLANE]);
      ObstacleRunner.run({ player }, [{ walk: [[to.getX(), to.getY()]] }]);
    });
    scenes.later(scene, BEHEADING.done, () => {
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
