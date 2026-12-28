/**
 * Beneath Cursed Sands' tomb under the Ruins of Ullek, as the user's capture "BeneathCursedSands" (rev 243) plays it.
 * Each entry is a copy of the map (rebuild_region, t1942, t1963, t4841), its two floors in source coordinates:
 *
 * - In: bcs_tomb_entrance (6643, 3408,2847) once the pillar's entry is open: fade, minimap off, the copy and
 *   3445,9248,2 two ticks later, multiway and the fade in two more (t1960-t1965); the first time The Forgotten Tomb
 *   and bcs_found_tomb (t1942). Out: bcs_tomb_exit (43955, 3446,9248,2) to 3412,2848,0 the same way (t1950-t1956).
 * - Upstairs, before the mages die: two bcs_scarab_mage at 3438,9249 / 3438,9247 facing the way in, the High Priest
 *   and his champion (cutscene forms) in the far chamber (t1942); stage 40 on the player's "Hello! ..." (t1946), 42
 *   when both mages are dead (t2092).
 * - bcs_tomb_stairs_top_mirror (43959, 3437,9242,2) to 3438,9242,0, stage 44 the first time (t2168); back up by
 *   bcs_tomb_stairs_mirror (43957, 3438,9243,0) to 3437,9245,2 (t3615).
 * - The darts (t2168-t2476): bcs_bolt_npc (11559) out of the walls, three tiles a tick for five ticks, on these lanes
 *   (first launch after the descent, period): north from 3410,9230 (+4,+9,+19 /20), 3412,9230 (+9,+14,+19 /20),
 *   3411,9230 (+4 /10); south from 3410,9266 (+9,+14,+19 /20), 3412,9266 (+4,+9,+19 /20), 3411,9266 (+4 /10); east
 *   from 3416,9224..9226 and 3416,9270..9272 (+6 /8), 3416,9248 (+7 /12), 3416,9247 (+13 /24), 3416,9249 (+1 /24).
 *   A dart through the player's tile: "You've been stunned!" (spam), spot 1575 at 124, seq 424, a hit, sound 2727
 *   (t2208, t2234). They stop when the levers are done.
 * - The levers (43967 at 3439,9225 and 3439,9271): the first pull ticks (seq 798, loc 43968, sound 2400, a clock tick
 *   every tick), 101 ticks later it resets with its game message and sound 5589; the other lever in time: stage 46
 *   (t2373-t2476). Both stay pulled after.
 * - The doors (43961 3405,9248; 43962 3389,9248; 43960 3432,9248,2; 43963 3421,9248,2) open as the player crosses:
 *   inviswall on the door, bcs_tomb_door_open beside it, door_open (62), shut two ticks later (t2536-t2540).
 * - The riddle and god plaques open woodplaque (749); the emblem plaque gives its emblems (t2559, objectbox); the four
 *   urns take them (bcs_urn_1..4); the wall lever by the urns with the riddle solved: stage 48 (t2739).
 * - Mehhar's spirit at 3377,9248,0; the urn by him (44591, 3368,9248) gives the rusty key, stage 56 (t3559).
 * - The upper door with the key: stage 58 and the champion's scene (t3623-t3648): fade, 3420,9248,2, the door behind
 *   the player is bcs_tomb_door_noop, camera (3420,9241,580) at (3410,9252,380); "Fine. We'll do it your way."
 *   continued: stage 60, Thrall of the Devourer, the champion fights (11483) and the door is bcs_tomb_door_escape.
 *   Back later (stage 60): straight into the fight (t5090-t5094). The champion dead: stage 62, the High Priest freed
 *   (11480), the door bcs_tomb_door_normal (t5757).
 *
 * Wiki only: the riddle is random per player (its words from the two recorded riddles' shape). Its opening and closing
 * sentences and its line breaks are rsprox 227/00101 t9699 (a Leagues V world, 749:3-13). A dart's
 * hits were 5 to 10 and its stun three ticks in twelve of the thirteen (the next step came after five in the other) of two recordings
 * (one is rsprox 227/00101, t9552-t9635). Ours: the escape door leaves the fight for the corridor; the freed High Priest stands where the fight left him.
 */
const { createQuestScenes, holdSceneClicks } = require("../QuestScenes");
const { died } = require("../../world/Landing");
const TEXTS = require("./data/texts.json");

const RECOVERY_ATTRIBUTE = "quest.beneath_cursed_sands.tomb-exit";
const TOMB = Object.freeze({
  name: "bcs-tomb",
  instance: { sourceChunk: [421, 1152], size: [11, 8] },
  bounds: [[3368, 3455, 9216, 9279, 0], [3368, 3455, 9216, 9279, 2]],
  at: [3445, 9248, 2],
  exit: [3412, 2848, 0],
});
const MUSIC = { FORGOTTEN_TOMB: 724, THRALL: 726 };
/** The champion's first cast: four ticks after the scene's last line (t3648-t3652), five after the copy on a return (t5092-t5097). */
const FIRST_CAST = { SCENE: 4, AGAIN: 5 };
// The mirror pair (43959 at 3437,9242,2 / 43957 at 3438,9243,0) as captured (t2168, t3600). Ours: the north pair
// (43958 at 3437,9252,2 / 43956 at 3438,9251,0) lands on the mirrored tiles; no recording climbs it.
const STAIRS = { down: [3438, 9242, 0], up: [3437, 9245, 2], downNorth: [3438, 9254, 0], upNorth: [3437, 9251, 2] };
const MAGES = [[3438, 9249], [3438, 9247]];
const PRIEST_TILE = [3410, 9248, 2];
const PRIEST_FREED_TILE = [3407, 9248, 2];
const CHAMPION_TILE = [3411, 9251, 2];
const CHAMPION_FIGHT_TILE = [3413, 9248, 2];
const ARENA = { at: [3420, 9248, 2], door: [3421, 9248, 2], out: [3422, 9248, 2], walk: [3416, 9248, 2] };
const CHAMPION_CAMERA = { move: [3420, 9241, 580], look: [3410, 9252, 380] };
const MEHHAR_TILE = [3377, 9248, 0];
const LEVERS = [[3439, 9225, 0], [3439, 9271, 0]];
const LEVER_WINDOW = 101;
const WALL_LEVER = [3390, 9247, 0];
/** A door: its tile, the side its wall is on (rotation), and where the open door stands. */
const DOORS = Object.freeze({
  43961: { tile: [3405, 9248, 0], rotation: 2, open: [3406, 9248, 0], openRotation: 3 },
  43962: { tile: [3389, 9248, 0], rotation: 2, open: [3390, 9248, 0], openRotation: 3 },
  43960: { tile: [3432, 9248, 2], rotation: 2, open: [3433, 9248, 2], openRotation: 3 },
  43963: { tile: [3421, 9248, 2], rotation: 0, open: [3420, 9248, 2], openRotation: 1 },
});
/** Dart lanes: start tile, step, launches as [first tick after the descent, period] pairs. */
const LANES = Object.freeze([
  { from: [3410, 9230], step: [0, 3], at: [[4, 20], [9, 20], [19, 20]] },
  { from: [3412, 9230], step: [0, 3], at: [[9, 20], [14, 20], [19, 20]] },
  { from: [3411, 9230], step: [0, 3], at: [[4, 10]] },
  { from: [3410, 9266], step: [0, -3], at: [[9, 20], [14, 20], [19, 20]] },
  { from: [3412, 9266], step: [0, -3], at: [[4, 20], [9, 20], [19, 20]] },
  { from: [3411, 9266], step: [0, -3], at: [[4, 10]] },
  ...[9224, 9225, 9226, 9270, 9271, 9272].map((y) => ({ from: [3416, y], step: [3, 0], at: [[6, 8]] })),
  { from: [3416, 9248], step: [3, 0], at: [[7, 12]] },
  { from: [3416, 9247], step: [3, 0], at: [[13, 24]] },
  { from: [3416, 9249], step: [3, 0], at: [[1, 24]] },
]);
const DART_STEPS = 5;
const DART_SEQ = 8687;
const STUN_TICKS = 3;
/**
 * woodplaque's lines (ms1..ms11) are p12_full (495) in a 404-pixel component; live breaks its lines between 396 and 398
 * pixels: line 6 of the Scabaras plaque (texts.json, same component) is 396 wide, and the riddle's shortest overflow in
 * rsprox 227/00101 t9699 is 399. 396 gives the riddle's eleven lines and every stored line of the four gods' plaques.
 */
const WOODPLAQUE = { INTERFACE: 749, FIRST: 3, LINES: 11, FONT: 495, WIDTH: 396 };
const EMPTY_PLAQUE = "The plaque has four empty slots on it."; // t2563 (no dump step)

/**
 * The riddle's words for gods `order` (north to south), as the recorded riddles put them, between the opening and closing
 * sentences rsprox 227/00101 t9699 (a Leagues V world) shows on the plaque.
 */
function riddleText(order, EMBLEMS) {
  const [n, cn, cs, s] = order.map((type) => EMBLEMS[type]);
  return "In the days that followed the great sacrifice, Osmumten was faced with the task of ruling without the guidance of"
    + " his lord. From north and south the four avatars came, offering their support."
    + ` To the one that arrived first, he offered ${cs.gift}. The one that was offered ${s.gift} came from just south of`
    + ` the ${cs.title}. The ${n.title} arrived just before the ${cn.title} and was offered ${n.gift}. The one who arrived`
    + ` third came from north of the ${s.title} but south of another. The one from the far south arrived last, just after`
    + ` the one offered ${cn.gift}.`
    + " After receiving their gifts and offering their guidance, the avatars returned from whence they came. But where did"
    + " they come from?";
}
/** The plaque's eleven lines: `text` broken as the client measures it (ChatTextLayout), blanks after. */
function wrap(text, ChatTextLayout, lines = WOODPLAQUE.LINES) {
  const out = ChatTextLayout.colouredLines(text, WOODPLAQUE.WIDTH, WOODPLAQUE.FONT);
  while (out.length < lines) out.push("");
  return out.slice(0, lines);
}

function register(api, common, talk) {
  const { Location, Graphic, ObjectManager, MapObjects } = api.core;
  /** The loc layer a shape is drawn in: wall, wall decoration, centre or ground decoration. */
  const layer = (type) => (type <= 3 ? 0 : type <= 8 ? 1 : type <= 21 ? 2 : 3);
  /** A loc in the copy that takes the place of whatever stood in its layer on that tile (live's loc_add_change). */
  function setLoc(state, spec) {
    const { x, y, z = 0, type = 10 } = spec;
    const tile = Scenes.tileFor(state.scene, [x, y, z]);
    for (const object of MapObjects.getObjectsAt(tile, state.scene.area) ?? []) {
      if (layer(object.getType()) === layer(type)) ObjectManager.deregister(object, false);
    }
    return Scenes.loc(state.scene, spec);
  }
  const { STAGE, NPC, ITEM, LOC, SEQ, SOUND, GFX, EMBLEMS, URNS } = common;
  const { V, STEP } = talk;
  const Scenes = createQuestScenes(api, { onEnd: tombEnded, recoveryAttribute: RECOVERY_ATTRIBUTE });
  const stage = (player) => common.stage(player);
  /** player -> the tomb copy's state. */
  const tombs = new Map();
  const uid = (group, child) => (group << 16) | child;

  // ---- in and out ------------------------------------------------------------------------------
  const fade = (player, out) => Scenes.fade(player, out, 50, 255);
  function later(state, ticks, fn) {
    Scenes.later(state.scene, ticks, () => { if (tombs.get(state.player) === state) fn(); });
  }
  function enter(player) {
    if (tombs.has(player)) return;
    Scenes.hold(player);
    fade(player, true);
    common.later(player, 1, () => player.getPacketSender().sendVarbit(common.VARBIT.MINIMAP, 2));
    common.later(player, 2, () => {
      common.closeChat(player);
      const state = { player, scene: null, cast: {}, mages: [], darts: [], levers: { pulled: null, until: 0 } };
      state.scene = Scenes.open(player, TOMB.name, TOMB.bounds, rules(), { instance: TOMB.instance, at: TOMB.at, exit: TOMB.exit });
      tombs.set(player, state);
      furnish(player, state);
      if (!common.flag(player, "FOUND_TOMB")) {
        // The first way in takes the scarab mould and the tablet, on the teleport's tick (t1942).
        for (const id of [ITEM.TABLET, ITEM.MOULD]) {
          const held = player.getInventory().getAmount(id);
          if (held > 0) common.take(player, id, held);
        }
        common.setFlag(player, "FOUND_TOMB");
        common.unlockMusic(player, MUSIC.FORGOTTEN_TOMB);
      }
      later(state, 2, () => {
        player.getPacketSender().sendVarbit(common.VARBIT.MULTIWAY, 1).sendVarbit(common.VARBIT.MINIMAP, 0);
        fade(player, false);
        if (stage(player) === STAGE.ENTRY_OPEN) {
          common.advance(player, STAGE.TOMB);
          talk.play(player, V.TOMB_ENTER);
        }
        for (const mage of state.mages) mage?.getCombat?.().attack(player);
      });
    });
  }
  function leave(player) {
    const state = tombs.get(player);
    if (!state) return;
    Scenes.hold(player);
    fade(player, true);
    common.later(player, 1, () => player.getPacketSender().sendVarbit(common.VARBIT.MINIMAP, 2));
    common.later(player, 2, () => {
      if (tombs.get(player) !== state || died(player)) return;
      common.closeChat(player);
      Scenes.end(player, false);
      player.moveTo(new Location(...TOMB.exit));
      player.getPacketSender().sendVarbit(common.VARBIT.MULTIWAY, 0).sendVarbit(common.VARBIT.MINIMAP, 0);
      fade(player, false);
    });
  }
  function rules() {
    return {
      canTeleport: () => null,
      npcAggression: () => null,
      multi: true,
      process: (mobile) => { if (mobile?.isPlayer?.()) tick(mobile); },
    };
  }
  /**
   * The champion's scene goes on only from its line's continue, so its clicks are held.
   */
  holdSceneClicks(api, (player) => tombs.get(player)?.cutscene === true);
  function tombEnded(player) {
    const state = tombs.get(player);
    if (!state) return;
    tombs.delete(player);
    state.darts.length = 0;
    player.getPacketSender().sendVarbit(common.VARBIT.MULTIWAY, 0);
    api.emitCustomEvent("bcs:tomb-left", { player });
  }

  /** The copy's NPCs and locs for the player's stage. */
  function furnish(player, state) {
    const s = stage(player);
    if (s < STAGE.MAGES_DEAD) {
      state.mages = MAGES.map(([x, y]) => Scenes.actor(state.scene, NPC.SCARAB_MAGE, [x, y, 2], [3445, 9248]));
    }
    if (s < STAGE.CHAMPION_DEAD) {
      state.cast.priest = Scenes.actor(state.scene, NPC.PRIEST_SCENE, PRIEST_TILE, [3415, 9248]);
      if (s < STAGE.CHAMPION) state.cast.champion = Scenes.actor(state.scene, NPC.CHAMPION_SCENE, CHAMPION_TILE, [3416, 9246]);
    } else {
      state.cast.priest = Scenes.actor(state.scene, NPC.PRIEST, PRIEST_FREED_TILE, [3412, 9248]);
      setLoc(state, { id: LOC.DOOR_NORMAL, x: ARENA.door[0], y: ARENA.door[1], z: 2, type: 0, face: 0 });
    }
    state.cast.mehhar = Scenes.actor(state.scene, NPC.MEHHAR, [...MEHHAR_TILE], [3380, 9248]);
    // The map has both levers on; live shows them off until the pair is pulled (t2168, as the lower floor loads).
    if (s < STAGE.LEVERS) for (const [x, y, z] of LEVERS) setLoc(state, { id: LOC.LEVER_OFF, x, y, z, type: 10, face: 3 });
  }

  // ---- the darts and the levers' clock, a tick at a time ----------------------------------------
  function tick(player) {
    const state = tombs.get(player);
    if (!state) return;
    const now = state.ticks = (state.ticks ?? 0) + 1;
    if (state.levers.pulled && stage(player) < STAGE.LEVERS) {
      if (now >= state.levers.until) leverReset(player, state);
      else common.sound(player, SOUND.CLOCK_TICK);
    }
    const here = Scenes.toSource(player);
    const dartsOn = here.getZ() === 0 && stage(player) >= STAGE.LOWER_FLOOR && stage(player) < STAGE.LEVERS;
    if (dartsOn) {
      state.dartClock = (state.dartClock ?? -1) + 1;
      launch(player, state, state.dartClock);
    }
    moveDarts(player, state, here);
    api.emitCustomEvent("bcs:tomb-tick", { player });
  }
  function launch(player, state, clock) {
    for (const lane of LANES) {
      if (!lane.at.some(([first, period]) => clock >= first && (clock - first) % period === 0)) continue;
      const npc = Scenes.actor(state.scene, NPC.BOLT, [lane.from[0], lane.from[1], 0]);
      if (!npc) continue;
      state.darts.push({ npc, at: [...lane.from], step: lane.step, left: DART_STEPS, born: true });
    }
  }
  function moveDarts(player, state, here) {
    for (const dart of [...state.darts]) {
      if (dart.born) { dart.born = false; continue; }
      if (dart.left <= 0) {
        state.darts.splice(state.darts.indexOf(dart), 1);
        Scenes.removeActor(state.scene, dart.npc);
        continue;
      }
      const from = dart.at;
      const to = [from[0] + dart.step[0], from[1] + dart.step[1]];
      dart.at = to;
      dart.left--;
      dart.npc.exactMove?.(Scenes.tileFor(state.scene, [to[0], to[1], 0]), { startCycles: 0, endCycles: 30 });
      common.anim(dart.npc, DART_SEQ);
      if (here.getZ() === 0 && crosses(from, to, [here.getX(), here.getY()]) && !state.stunned) stun(player, state);
    }
  }
  /** Whether the dart's step from `from` to `to` passes over `tile` (the tile it left excluded). */
  function crosses(from, to, tile) {
    const dx = Math.sign(to[0] - from[0]), dy = Math.sign(to[1] - from[1]);
    for (let x = from[0] + dx, y = from[1] + dy, i = 0; i < 3; i++, x += dx, y += dy) {
      if (x === tile[0] && y === tile[1]) return true;
    }
    return false;
  }
  function stun(player, state) {
    state.stunned = true;
    player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, talk.textOf(STEP.DARTS));
    common.gfx(player, GFX.STUNNED, 124);
    common.anim(player, SEQ.BLOCK);
    common.sound(player, SOUND.STUNNED);
    const damage = 5 + Math.floor(Math.random() * 6);
    player.getCombat().getHitQueue().addPendingDamage([new api.core.HitDamage(damage, api.core.HitMask.RED)]);
    player.getMovementQueue().reset().setBlockMovement(true);
    later(state, STUN_TICKS, () => {
      state.stunned = false;
      player.getMovementQueue().setBlockMovement(false);
    });
  }

  function pullLever(player, state, index) {
    const [x, y, z] = LEVERS[index];
    if (stage(player) >= STAGE.LEVERS) return player.sendMessage("Nothing interesting happens."); // ours
    const pulled = state.levers.pulled;
    if (pulled && pulled.index === index) return player.sendMessage("Nothing interesting happens."); // ours
    common.anim(player, SEQ.BOX_LEVER);
    common.sound(player, SOUND.LEVER);
    state.levers.locs = state.levers.locs ?? {};
    state.levers.locs[index] = setLoc(state, { id: LOC.LEVER_ON, x, y, z, type: 10, face: 3 });
    if (!pulled) {
      const now = state.ticks ?? 0;
      state.levers.pulled = { index };
      state.levers.until = now + LEVER_WINDOW;
      return talk.play(player, V.LEVER_FIRST);
    }
    state.levers.pulled = null;
    common.advance(player, STAGE.LEVERS);
    common.sound(player, SOUND.UNLOCK);
    for (const dart of state.darts.splice(0)) Scenes.removeActor(state.scene, dart.npc);
    return talk.play(player, V.LEVER_SECOND);
  }
  function leverReset(player, state) {
    const { index } = state.levers.pulled;
    state.levers.pulled = null;
    const [x, y, z] = LEVERS[index];
    setLoc(state, { id: LOC.LEVER_OFF, x, y, z, type: 10, face: 3 });
    player.sendMessage(talk.textOf(STEP.LEVER_RESET));
    common.sound(player, SOUND.RUMBLE);
  }

  // ---- doors -----------------------------------------------------------------------------------
  function passDoor(player, state, id) {
    const door = DOORS[id];
    const [dx, dy, dz] = door.tile;
    const here = Scenes.toSource(player);
    const onDoor = here.getX() === dx && here.getY() === dy;
    const other = door.rotation === 2 ? [dx + 1, dy] : [dx - 1, dy];
    const target = onDoor ? other : [dx, dy];
    const wall = setLoc(state, { id: LOC.INVISWALL, x: dx, y: dy, z: dz, type: 0, face: door.rotation });
    const open = setLoc(state, { id: LOC.DOOR_OPEN, x: door.open[0], y: door.open[1], z: dz, type: 0, face: door.openRotation });
    common.sound(player, SOUND.DOOR_OPEN);
    const tile = Scenes.tileFor(state.scene, [target[0], target[1], dz]);
    common.run(player, [{ walk: [[tile.getX(), tile.getY()]] }]);
    later(state, 2, () => {
      ObjectManager.deregister(open, true);
      ObjectManager.deregister(wall, true);
      setLoc(state, { id, x: dx, y: dy, z: dz, type: 0, face: door.rotation });
    });
  }
  function door(player, state, id) {
    const s = stage(player);
    switch (id) {
      case LOC.DOOR_LOWER_OUTER: return s >= STAGE.LEVERS ? passDoor(player, state, id) : talk.play(player, V.DOOR_DOWNSTAIRS);
      case LOC.DOOR_LOWER_INNER: return s >= STAGE.URNS ? passDoor(player, state, id) : talk.play(player, V.DOOR_DOWNSTAIRS);
      case LOC.DOOR_UPPER_OUTER:
        if (s >= STAGE.CHAMPION_DEAD) return passDoor(player, state, id);
        if (s === STAGE.UPPER_DOOR) return championScene(player, state);
        if (s === STAGE.CHAMPION) return championFight(player, state, true);
        return talk.play(player, V.DOOR_UPSTAIRS);
      case LOC.DOOR_NORMAL: return passDoor(player, state, id);
      default: return undefined;
    }
  }

  // ---- plaques and urns -------------------------------------------------------------------------
  function openPlaque(player, lines) {
    const sender = player.getPacketSender();
    lines.forEach((text, index) => sender.sendString(text, uid(WOODPLAQUE.INTERFACE, WOODPLAQUE.FIRST + index)));
    sender.sendInterface(WOODPLAQUE.INTERFACE);
  }
  const emblemTypes = [1, 2, 3, 4];
  /** Emblems still in the plaque: those neither carried, banked nor in an urn. */
  function inPlaque(player) {
    const placed = new Set(common.urns(player).filter(Boolean));
    return emblemTypes.filter((type) => !placed.has(type) && !common.owns(player, EMBLEMS[type].item));
  }
  function emblemPlaque(player) {
    if (stage(player) >= STAGE.URNS) return common.mesbox(player, EMPTY_PLAQUE);
    const left = inPlaque(player);
    if (left.length === 0) return common.mesbox(player, EMPTY_PLAQUE);
    return talk.play(player, V.PLAQUE[left.length], { emblemItems: left.slice(0, 2).map((type) => EMBLEMS[type].item), plaque: left });
  }
  function plaqueTaken({ player }) {
    const left = talk.context.get(player)?.plaque ?? inPlaque(player);
    for (const type of left) if (!common.has(player, EMBLEMS[type].item)) common.give(player, EMBLEMS[type].item);
    common.sound(player, SOUND.PICK);
  }

  const urnAt = (here) => URNS.find((urn) => urn.tile[0] === here[0] && urn.tile[1] === here[1]);
  function openUrn(player, urn, emblemType = null) {
    const held = common.urns(player)[urn.index];
    const fill = { location: urn.name };
    const ctx = { urn: { index: urn.index, type: held }, fill, urnItems: held ? [EMBLEMS[held].item] : [] };
    if (emblemType) {
      ctx.chosen = emblemType;
      if (held) {
        if (held === emblemType) return talk.play(player, V.URN_FULL, { ...ctx, fill: { ...fill, type: EMBLEMS[held].name } });
        fill.type = [EMBLEMS[held].name, EMBLEMS[emblemType].name];
        return talk.play(player, V.URN_EMBLEM_FULL, ctx);
      }
      fill.type = EMBLEMS[emblemType].name;
      ctx.urnItems = [EMBLEMS[emblemType].item];
      return talk.play(player, V.URN_EMBLEM_EMPTY, ctx);
    }
    if (held) {
      fill.type = EMBLEMS[held].name;
      return talk.play(player, V.URN_FULL, ctx);
    }
    return talk.play(player, V.URN_EMPTY, ctx);
  }
  /** The urn's box as it shows: the change it reports, its emblem and words (Talk's bcs:urn-box). */
  function urnBox({ player, stepId }) {
    const ctx = talk.context.get(player);
    const urn = ctx?.urn;
    if (!urn) return;
    const held = urn.type;
    const put = Object.entries(STEP.PUT).find(([, id]) => id === stepId)?.[0];
    const swap = Object.entries(STEP.SWAP).find(([, id]) => id === stepId)?.[0];
    const chosen = Number(put ?? swap ?? ctx.chosen) || null;
    const name = (type) => EMBLEMS[type]?.name;
    if ((put || stepId === STEP.PUT_USED) && chosen && !held && common.has(player, EMBLEMS[chosen].item)) {
      common.take(player, EMBLEMS[chosen].item);
      common.setUrn(player, urn.index, chosen);
      common.sound(player, SOUND.PUT_URN);
      ctx.fill.type = name(chosen);
      ctx.urnItems = [EMBLEMS[chosen].item];
    } else if ((swap || stepId === STEP.SWAP_USED) && chosen && held && common.has(player, EMBLEMS[chosen].item)) {
      common.take(player, EMBLEMS[chosen].item);
      common.give(player, EMBLEMS[held].item);
      common.setUrn(player, urn.index, chosen);
      common.sound(player, SOUND.PUT_URN);
      ctx.fill.type = [name(held), name(chosen)];
      ctx.urnItems = [EMBLEMS[chosen].item];
    } else if (stepId === STEP.REMOVE && held) {
      common.give(player, EMBLEMS[held].item);
      common.setUrn(player, urn.index, 0);
      common.sound(player, SOUND.PICK);
      ctx.fill.type = name(held);
      ctx.urnItems = [EMBLEMS[held].item];
    } else if (stepId === STEP.REMOVE_FULL_BOX && held) {
      ctx.fill.type = name(held);
      ctx.urnItems = [EMBLEMS[held].item];
    }
    urn.type = common.urns(player)[urn.index];
  }
  /** North to south the urns are indexes 3, 2, 1, 0; the riddle's gods are north to south. */
  function urnsSolved(player) {
    const order = common.riddle(player);
    const placed = common.urns(player);
    return order.every((type, northIndex) => placed[3 - northIndex] === type);
  }
  function wallLever(player) {
    if (stage(player) >= STAGE.URNS) return player.sendMessage("Nothing interesting happens."); // ours
    return talk.play(player, V.URN_LEVER, { urnsSolved: urnsSolved(player) });
  }
  function urnLever({ player, solved }) {
    const state = tombs.get(player);
    common.anim(player, SEQ.PULL_LEVER);
    common.sound(player, SOUND.LEVER);
    if (state) {
      const [x, y, z] = WALL_LEVER;
      setLoc(state, { id: LOC.WALL_LEVER_ON, x, y, z, type: 4, face: 0 });
      later(state, 2, () => setLoc(state, { id: LOC.WALL_LEVER, x, y, z, type: 4, face: 0 }));
    }
    if (solved) {
      common.sound(player, SOUND.UNLOCK);
      common.advance(player, STAGE.URNS);
    }
  }

  // ---- the champion ------------------------------------------------------------------------------
  /**
   * The key used (t3627): fade; two ticks later the arena, the camera a tick after that while the player walks in four
   * tiles (t3630-t3633), the fade in on the fourth tick and the High Priest's first line on the seventh.
   */
  function championScene(player, state) {
    state.cutscene = true;
    Scenes.hold(player);
    fade(player, true);
    later(state, 2, () => {
      Scenes.place(player, ARENA.at);
      Scenes.controls(player, true, true);
      Scenes.hideTabs(player);
      setLoc(state, { id: LOC.DOOR_NOOP, x: ARENA.door[0], y: ARENA.door[1], z: 2, type: 0, face: 0 });
      if (!state.cast.champion) state.cast.champion = Scenes.actor(state.scene, NPC.CHAMPION_SCENE, CHAMPION_TILE, [3415, 9249]);
      if (state.cast.priest) Scenes.face(state.cast.priest, [3413, 9248]);
      Scenes.face(player, [3410, 9248]);
      later(state, 1, () => {
        Scenes.camera(player, CHAMPION_CAMERA.move, CHAMPION_CAMERA.look);
        common.sceneWalk(Scenes, player, [ARENA.walk], () => tombs.get(player) === state && !state.fight);
      });
      talk.setHeads(player, { "High Priest of Scabaras": NPC.PRIEST_SCENE });
      later(state, 2, () => fade(player, false));
      later(state, 5, () => talk.play(player, V.CHAMPION, { npcId: NPC.PRIEST_SCENE }));
    });
  }
  /**
   * The player's last line continued (t3648): stage 60, Thrall of the Devourer, the champion to fight; a tick
   * later the controls back and the escape door; its first cast four ticks after the line (t3652). The door again at
   * 60 (t5090): fade and the minimap off, the arena two ticks later with the champion at 3413,9248, the fade in and the
   * minimap two after that, the first cast on the fifth tick from the copy (t5092-t5097). The priest watches the player.
   */
  function championFight(player, state, again = false) {
    if (state.fight) return;
    const start = () => {
      state.cutscene = false;
      common.endSceneWalk(player);
      common.advance(player, STAGE.CHAMPION);
      common.song(player, MUSIC.THRALL);
      talk.setHeads(player, null);
      const shown = !again && state.cast.champion ? Scenes.toSource(state.cast.champion) : null;
      const tile = again ? CHAMPION_FIGHT_TILE : shown ? [shown.getX(), shown.getY(), 2] : CHAMPION_TILE;
      if (state.cast.champion) Scenes.removeActor(state.scene, state.cast.champion);
      const champion = Scenes.actor(state.scene, NPC.CHAMPION, tile, [3416, 9248]);
      // Live's champion keeps walking in while it casts, up to the player's side (280 steps, t5092-t5773), under
      // the wide health bar 12 (width 70 in the cache).
      champion?.setFlag?.("combat:close-in");
      champion?.setHealthBar?.({ id: 12, width: 70 });
      state.cast.champion = champion;
      state.fight = { champion };
      common.unlockMusic(player, MUSIC.THRALL);
      const live = () => state.fight?.champion === champion && champion?.isRegistered?.();
      later(state, again ? 2 : 1, () => {
        if (!again) setLoc(state, { id: LOC.DOOR_ESCAPE, x: ARENA.door[0], y: ARENA.door[1], z: 2, type: 0, face: 0 });
        Scenes.controls(player, false);
        if (!again) Scenes.restoreTabs(player);
        player.getPacketSender().sendCameraReset();
      });
      // Both turn to the player: a tick after the copy on a return (t5093), the champion two after the line (t3650).
      later(state, again ? 1 : 2, () => {
        if (!live()) return;
        champion.setMobileInteraction(player);
        // "interaction:keep": he watches from across the room (NPC.process lets an out-of-range face go).
        state.cast.priest?.setFlag?.("interaction:keep");
        state.cast.priest?.setMobileInteraction(player);
      });
      later(state, again ? FIRST_CAST.AGAIN : FIRST_CAST.SCENE, () => {
        if (!live()) return;
        champion.getCombat?.().attack(player);
        api.emitCustomEvent("bcs:champion-started", { player, champion, scene: state.scene, Scenes });
      });
    };
    if (!again) return start();
    state.cutscene = true;
    Scenes.hold(player);
    fade(player, true);
    later(state, 1, () => Scenes.controls(player, true));
    later(state, 2, () => {
      common.closeChat(player);
      Scenes.place(player, ARENA.at);
      if (state.cast.priest) Scenes.removeActor(state.scene, state.cast.priest);
      state.cast.priest = Scenes.actor(state.scene, NPC.PRIEST_SCENE, PRIEST_FREED_TILE, [3410, 9248]);
      setLoc(state, { id: LOC.DOOR_ESCAPE, x: ARENA.door[0], y: ARENA.door[1], z: 2, type: 0, face: 0 });
      start();
      later(state, 2, () => fade(player, false));
    });
  }
  function championDead(player, state) {
    state.fight = null;
    common.advance(player, STAGE.CHAMPION_DEAD);
    api.emitCustomEvent("bcs:champion-ended", { player });
    const priest = state.cast.priest;
    const tile = priest ? Scenes.toSource(priest) : null;
    if (priest) Scenes.removeActor(state.scene, priest);
    state.cast.priest = Scenes.actor(state.scene, NPC.PRIEST, tile ? [tile.getX(), tile.getY(), 2] : PRIEST_FREED_TILE, [3412, 9248]);
    setLoc(state, { id: LOC.DOOR_NORMAL, x: ARENA.door[0], y: ARENA.door[1], z: 2, type: 0, face: 0 });
  }
  /** Ours: the escape door ends the fight, out to the corridor (the champion waits at full health). */
  function escape(player, state) {
    if (state.fight?.champion) Scenes.removeActor(state.scene, state.fight.champion);
    state.fight = null;
    state.cast.champion = null;
    api.emitCustomEvent("bcs:champion-ended", { player });
    setLoc(state, { id: LOC.DOOR_UPPER_OUTER, x: ARENA.door[0], y: ARENA.door[1], z: 2, type: 0, face: 0 });
    common.run(player, [{ walk: [[Scenes.tileFor(state.scene, ARENA.out).getX(), Scenes.tileFor(state.scene, ARENA.out).getY()]] }]);
  }

  // ---- clicks ------------------------------------------------------------------------------------
  function objectInteraction(event) {
    const { player, objectId } = event;
    if (!player || event.handled) return;
    if (objectId === LOC.TOMB_ENTRANCE) {
      if (stage(player) < STAGE.ENTRY_OPEN) return;
      event.handled = true;
      return enter(player);
    }
    const state = tombs.get(player);
    if (!state) return;
    const where = event.location ? Scenes.toSource(player, new Location(event.location.x, event.location.y, event.location.z ?? player.getLocation().getZ())) : null;
    const here = where ? [where.getX(), where.getY()] : [];
    let handled = true;
    switch (objectId) {
      case LOC.TOMB_EXIT: leave(player); break;
      case LOC.STAIRS_DOWN: case LOC.STAIRS_DOWN_NORTH:
        Scenes.place(player, objectId === LOC.STAIRS_DOWN ? STAIRS.down : STAIRS.downNorth);
        if (stage(player) === STAGE.MAGES_DEAD) common.advance(player, STAGE.LOWER_FLOOR);
        state.dartClock = -1;
        break;
      case LOC.STAIRS_UP: case LOC.STAIRS_UP_NORTH: Scenes.place(player, objectId === LOC.STAIRS_UP ? STAIRS.up : STAIRS.upNorth); break;
      case LOC.LEVER_OFF: case LOC.LEVER_ON: {
        const index = LEVERS.findIndex(([x, y]) => x === here[0] && y === here[1]);
        if (index < 0) { handled = false; break; }
        pullLever(player, state, index);
        break;
      }
      case LOC.DOOR_LOWER_OUTER: case LOC.DOOR_LOWER_INNER: case LOC.DOOR_UPPER_OUTER: case LOC.DOOR_NORMAL:
        door(player, state, objectId); break;
      case LOC.DOOR_ESCAPE: escape(player, state); break;
      case LOC.RIDDLE_PLAQUE: openPlaque(player, wrap(riddleText(common.riddle(player), EMBLEMS), api.core.ChatTextLayout)); break;
      case LOC.EMBLEM_PLAQUE: emblemPlaque(player); break;
      case LOC.WALL_LEVER: wallLever(player); break;
      case LOC.KEY_URN: {
        const s = stage(player);
        if (s < STAGE.MEHHAR_INCANTATION || s > STAGE.UPPER_DOOR || (s > STAGE.MEHHAR_INCANTATION && common.owns(player, ITEM.KEY))) { handled = false; break; }
        talk.play(player, V.KEY_URN);
        break;
      }
      default: {
        const plaque = TEXTS.godPlaques[String(objectId)];
        if (plaque) { openPlaque(player, plaque.lines ?? plaque); break; }
        const urn = URNS.find((entry) => entry.loc === objectId);
        if (urn) { openUrn(player, urn); break; }
        handled = false;
      }
    }
    if (handled) event.handled = true;
  }
  function itemOnObject(event) {
    const { player, objectId, itemId } = event;
    if (!player || event.handled || !tombs.has(player)) return;
    const urn = URNS.find((entry) => entry.loc === objectId);
    const type = EMBLEMS.findIndex((entry) => entry?.item === itemId);
    if (urn && type > 0) {
      event.handled = true;
      return openUrn(player, urn, type);
    }
    if (objectId === LOC.DOOR_UPPER_OUTER && itemId === ITEM.KEY) {
      event.handled = true;
      return door(player, tombs.get(player), objectId);
    }
  }

  api.onBeforeObjectInteraction(objectInteraction);
  api.onItemOnObject(itemOnObject, { noted: false });
  api.onCustomEvent("bcs:plaque-taken", plaqueTaken);
  api.onCustomEvent("bcs:urn-box", urnBox);
  api.onCustomEvent("bcs:urn-lever", urnLever);
  api.onCustomEvent("bcs:action", ({ player, stepId }) => {
    const state = tombs.get(player);
    if (state && stepId === STEP.KEY_SCENE) championScene(player, state);
  });
  api.onCustomEvent("bcs:cue", ({ player, cue }) => {
    const state = tombs.get(player);
    if (state && cue === "champion-fight") championFight(player, state);
  });
  api.onNpcDeath((event) => {
    const npc = event.npc;
    for (const [player, state] of tombs) {
      const index = state.mages.indexOf(npc);
      if (index >= 0) {
        state.mages[index] = null;
        if (state.mages.every((mage) => !mage)) {
          common.advance(player, STAGE.MAGES_DEAD);
          if (Scenes.toSource(player).getZ() === 0) common.advance(player, STAGE.LOWER_FLOOR);
        }
        return;
      }
      if (state.fight?.champion === npc) return championDead(player, state);
    }
  });

  return { enter, leave, tombs, Scenes, riddleText, wrap, urnsSolved, inPlaque, crosses, TOMB, LANES };
}

module.exports = { register, riddleText, wrap, TOMB, LANES, DOORS, LEVERS, LEVER_WINDOW, RECOVERY_ATTRIBUTE };
