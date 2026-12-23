/**
 * Devious Minds' cutscene in Entrana's church: the assassin takes the relic. As live plays it (RSProx local
 * recording 1003239, revision 243, ticks 882-930). Ticks below count from the pouch going on the altar (882).
 *
 * - 1: the screen fades out behind an empty message box that can't be continued.
 * - 3: the cutscene state goes on and the player stands in their own copy of the island, with the relic's monk
 *   and two guards by the door and the High Priest behind the altar. 4: the camera; 5: the fade in, and the
 *   monks walk up while the player steps aside to the north (6-8).
 * - 21: the assassin teleports in and kills one guard (22-24), shoots the relic's monk (24-28), blocks the other
 *   guard's staff and kills them (29-33), takes the relic (33-34) as the altar explodes, and teleports out (35-38).
 * - 41: the fade out; 44: the real church again; 46: the fade in; 48: `onEnd`, the High Priest's talk.
 * Live also hides loc ops for the scene (hidelocops), which this server has no packet for.
 */
const { createQuestScenes } = require("../QuestScenes");

const RECOVERY_ATTRIBUTE = "devious-minds:scene-exit";
const SCENE_NAME = "devious minds";
/** The 13 x 13 chunks live copies, and the box of the church the scene plays in. */
const INSTANCE = { sourceChunk: [350, 416], size: 13 };
const BOUNDS = [[2834, 2862, 3338, 3358, 0]];

const PLAYER_START = [2852, 3349, 0];
const PLAYER_ASIDE = [2851, 3350, 0];
const PLAYER_STAND = [2851, 3351, 0];
const ALTAR = { x: 2853, y: 3348, z: 0, type: 10, face: 1 };
const ALTAR_FACES = [2853, 3349];
const CAMERA = { move: [2859, 3346, 480], look: [2852, 3348, 240] };

const SCENE_VARBITS = [["fov_clamp", 3], ["draw_distance_max_override", 1], ["option_hide_rooftops_override", 2]];
const SCENE_VARPS = [["option_areasounds_override", 56], ["areasounds_override", 1]];

const CAST = {
  relic: { npc: "devious_cutscene_monk_relic", at: [2839, 3348, 0], faces: [2840, 3348] },
  south: { npc: "devious_cutscene_monk", at: [2838, 3348, 0], faces: [2839, 3348] },
  north: { npc: "devious_cutscene_monk", at: [2840, 3348, 0], faces: [2841, 3348] },
  priest: { npc: "devious_cutscene_highpriest", at: [2854, 3348, 0], faces: [2853, 3348] },
};
const ASSASSIN_AT = [2852, 3350, 0];
const RELIC_DROP = [2850, 3348, 0];

/** Tiles from `x1` to `x2` along one row, a step a tick. */
function row(x1, x2, y) {
  return Array.from({ length: x2 - x1 + 1 }, (_, i) => [x1 + i, y, 0]);
}
const PATHS = {
  relic: row(2840, 2852, 3348),
  south: [...row(2839, 2849, 3348), ...row(2850, 2853, 3347)],
  north: [...row(2841, 2849, 3349), ...row(2850, 2853, 3350)],
};

const SEQ = {
  guard: "human_unarmed_def", death: "human_death", block: "human_unarmedblock", staff: "human_staff_pummel",
  chop: "human_dhsword_chop", swordBlock: "human_dhsword_block", bow: "human_bow", pickUp: "human_pickupfloor",
  arrive: "human_castteleport_reverse", leave: "human_castteleport",
};
const SPOTANIM = { arrive: 504, arrowLaunch: 21, arrowTravel: 12, explosion: 505, leave: 111 };
const SOUND = {
  arrive: 201, slash: 2503, arrow: 2693, hit: 513, death: 512, staff: 2555, explosion: 1487, pick: 2582, leave: 200,
};
const SILENCE_TRACK = 147;
const JINGLE = 298; // "devious minds"
/** The cache's hitsplats for damage and blocks between others. */
const DAMAGE_SPLAT = { mine: 17, others: 17 };
const BLOCK_SPLAT = { mine: 13, others: 13 };
/** Cache script mesbox_considerinvisibility: "" hides the held box's empty frame, "0" shows the next box's again. */
const BOX_VISIBILITY_SCRIPT = 1508;
const MONK_HITPOINTS = 15;
const PRIEST_CRY = "Protect the relic!";
const MONK_CRY = "You won't have it!";

/**
 * `ctx`: { onExplosion(player), onTheft(player), onEnd(player), onInterrupted(player) }: the altar scorched, the relic
 * gone, the scene over with the player free again, and a scene that stopped early (a logout, a death) instead.
 */
module.exports = function createDeviousMindsCutscene(api, ctx) {
  const { Animation, CacheDefinitions, Graphic, Item, ItemIdentifiers, NPC, ObjectManager } = api.core;
  const Scenes = createQuestScenes(api, { recoveryAttribute: RECOVERY_ATTRIBUTE, onEnd: sceneEnded });
  /** player -> { scene, cast, relic, leaving } while the scene plays. */
  const playing = new Map();

  function active(player) {
    return playing.has(player);
  }

  /** Runs `action` at `tick` of the scene, unless it has ended meanwhile. */
  function at(player, state, tick, action) {
    Scenes.later(player, tick, () => {
      if (playing.get(player) === state) action();
    });
  }

  /** Whether the player is in the real church; something may have taken them away while the scene had no copy open. */
  function inChurch(player) {
    const tile = player.getLocation();
    const [[west, east, south, north, plane]] = BOUNDS;
    return tile.getX() >= west && tile.getX() <= east && tile.getY() >= south && tile.getY() <= north && tile.getZ() === plane;
  }

  function dying(player) {
    return player.getHitpoints() <= 0 || player.isDyingReturn();
  }

  /** Lets go of a player who is elsewhere or dying: no scene and no talk, the High Priest has it for them later. */
  function abandon(player) {
    playing.delete(player);
    Scenes.cancel(player);
    Scenes.closeFade(player);
    // A death holds the player still until the respawn, which lets them go itself.
    if (!dying(player)) player.getMovementQueue().setBlockMovement(false);
    closeChat(player);
    ctx.onInterrupted(player);
  }

  function sceneVars(player, on) {
    const sender = player.getPacketSender();
    for (const [name, value] of SCENE_VARBITS) sender.sendVarbit(CacheDefinitions.getVarbitId(name), on ? value : 0);
    for (const [name, value] of SCENE_VARPS) sender.sendConfig(CacheDefinitions.getVarpId(name), on ? value : 0);
  }

  function cutsceneState(player, on) {
    Scenes.controls(player, on, on);
    sceneVars(player, on);
    if (on) Scenes.hideTabs(player);
    else {
      Scenes.restoreTabs(player);
      player.getPacketSender().sendCameraReset();
    }
  }

  function animate(npc, name, delay = 0) {
    npc?.performAnimation(new Animation(CacheDefinitions.getSeqId(name), delay));
  }

  function sound(player, id, delay = 0) {
    player.getPacketSender().sendSound(id, 1, delay);
  }

  function soundAt(player, id, npc, radius = 10) {
    const tile = npc.getLocation();
    player.getPacketSender().sendAreaSound(id, tile.getX(), tile.getY(), tile.getZ(), 1, 0, radius);
  }

  function areaSong(player) {
    const tile = player.getLocation();
    const track = api.core.Music?.areaTrackAt?.(tile.getX(), tile.getY(), tile.getZ());
    if (Number.isInteger(track)) player.getPacketSender().sendSong(track);
  }

  function actor(state, id, tile, faces) {
    const npc = Scenes.actor(state.scene, CacheDefinitions.getNpcId(id), tile, faces);
    // They walk in file: the one behind steps onto the tile the one ahead leaves that same tick.
    npc?.setFlag(NPC.WALK_THROUGH_NPCS_FLAG);
    return npc;
  }

  function walk(npc, tiles) {
    for (const tile of tiles) Scenes.walk(npc, tile);
  }

  function stepAside(player, tile) {
    player.getMovementQueue().setBlockMovement(false).requestWalk(Scenes.tileFor(player, tile), false);
  }

  function struck(player, npc) {
    npc.showHitsplat(MONK_HITPOINTS, DAMAGE_SPLAT, { current: 0, max: MONK_HITPOINTS });
    soundAt(player, SOUND.hit, npc);
  }

  function dies(player, npc) {
    npc.setEnabledOps?.(0);
    animate(npc, SEQ.death);
    soundAt(player, SOUND.death, npc);
  }

  /** The altar goes in over the copy's own, which the copied map would otherwise draw through it. */
  function placeAltar(state) {
    const tile = Scenes.tileFor(state.scene, [ALTAR.x, ALTAR.y, ALTAR.z]);
    const covered = state.scene.area?.getTemplateObject?.(tile, ALTAR.type);
    if (covered) ObjectManager.deregister(covered, true);
    Scenes.loc(state.scene, { id: CacheDefinitions.getLocId("devious_altar_noop"), ...ALTAR });
  }

  function dropRelic(player, state) {
    state.relic = api.getItemOnGroundManager().registerLocation(player, new Item(ItemIdentifiers.RELIC, 1),
      Scenes.tileFor(state.scene, RELIC_DROP), state.scene.area, { goesGlobal: false, enabledOps: 0 });
  }

  function takeRelic(state) {
    if (state.relic) api.getItemOnGroundManager().deregister(state.relic);
    state.relic = null;
  }

  function openChurch(player, state) {
    state.scene = Scenes.open(player, SCENE_NAME, BOUNDS, {}, { instance: INSTANCE, at: PLAYER_START, exit: PLAYER_STAND });
    cutsceneState(player, true);
    placeAltar(state);
    for (const [key, { npc, at: tile, faces }] of Object.entries(CAST)) state.cast[key] = actor(state, npc, tile, faces);
  }

  function play(player) {
    if (playing.has(player)) return false;
    const state = { scene: null, cast: {}, relic: null };
    const { cast } = state;
    playing.set(player, state);
    const sender = player.getPacketSender();
    const beat = (tick, action) => at(player, state, tick, action);
    player.getMovementQueue().reset().setBlockMovement(true);

    beat(1, () => {
      Scenes.fade(player, true);
      holdUnseen(player);
    });
    beat(3, () => (inChurch(player) && !dying(player) ? openChurch(player, state) : abandon(player)));
    beat(4, () => Scenes.camera(player, CAMERA.move, CAMERA.look));
    beat(5, () => {
      Scenes.fade(player, false);
      for (const [key, tiles] of Object.entries(PATHS)) walk(cast[key], tiles);
    });
    beat(6, () => stepAside(player, PLAYER_ASIDE));
    beat(7, () => stepAside(player, PLAYER_STAND));
    beat(8, () => {
      player.getMovementQueue().reset().setBlockMovement(true);
      Scenes.face(player, [CAST.priest.at[0], CAST.priest.at[1]]);
    });
    beat(18, () => Scenes.face(cast.north, ALTAR_FACES));
    beat(20, () => Scenes.face(cast.south, [ALTAR.x, ALTAR.y]));

    // The assassin and the first guard.
    beat(21, () => {
      cast.assassin = actor(state, "devious_cutscene_assassin", ASSASSIN_AT, [2852, 3349]);
      cast.assassin.performGraphic(new Graphic(SPOTANIM.arrive));
      animate(cast.assassin, SEQ.arrive);
      sender.sendSong(SILENCE_TRACK).sendJingle(JINGLE);
      sound(player, SOUND.arrive);
    });
    beat(22, () => {
      Scenes.face(cast.relic, [ASSASSIN_AT[0], ASSASSIN_AT[1]]);
      animate(cast.north, SEQ.guard);
      Scenes.face(cast.assassin, [2853, 3350]);
      animate(cast.assassin, SEQ.chop);
      sound(player, SOUND.slash);
    });
    beat(23, () => {
      Scenes.face(cast.south, [ASSASSIN_AT[0], ASSASSIN_AT[1]]);
      struck(player, cast.north);
      cast.priest.forceChat(PRIEST_CRY);
    });

    // The relic's monk runs and is shot.
    beat(24, () => {
      walk(cast.relic, [[2851, 3348, 0], RELIC_DROP]);
      dies(player, cast.north);
      cast.assassin.performGraphic(Graphic.atHeight(SPOTANIM.arrowLaunch, 102));
      Scenes.face(cast.assassin, [RELIC_DROP[0], RELIC_DROP[1]]);
      animate(cast.assassin, SEQ.bow);
      sound(player, SOUND.arrow);
    });
    beat(25, () => sender.sendProjectile(cast.assassin.getLocation(), Scenes.tileFor(state.scene, RELIC_DROP), 0, 30,
      SPOTANIM.arrowTravel, 173 / 4, 146 / 4, cast.relic, 10, 15, 11));
    beat(26, () => {
      animate(cast.relic, SEQ.guard);
      cast.south.forceChat(MONK_CRY);
      Scenes.removeActor(state.scene, cast.north);
    });
    beat(27, () => {
      struck(player, cast.relic);
      walk(cast.south, [[2852, 3347, 0], [2851, 3347, 0]]);
      walk(cast.assassin, [[2851, 3349, 0], [2851, 3348, 0]]);
    });
    beat(28, () => dies(player, cast.relic));

    // The last guard.
    beat(29, () => {
      Scenes.face(cast.south, [2851, 3352]);
      animate(cast.south, SEQ.staff);
      Scenes.face(cast.assassin, [2851, 3347]);
      animate(cast.assassin, SEQ.swordBlock);
      soundAt(player, SOUND.staff, cast.south, 5);
    });
    beat(30, () => {
      dropRelic(player, state);
      Scenes.removeActor(state.scene, cast.relic);
      cast.assassin.showHitsplat(0, BLOCK_SPLAT, { current: 1, max: 1 });
    });
    beat(31, () => {
      animate(cast.south, SEQ.guard);
      animate(cast.assassin, SEQ.chop);
      sound(player, SOUND.slash);
    });
    beat(32, () => struck(player, cast.south));
    beat(33, () => {
      dies(player, cast.south);
      Scenes.face(cast.assassin, [RELIC_DROP[0], RELIC_DROP[1]]);
      animate(cast.assassin, SEQ.pickUp);
    });

    // The orb goes off and the assassin is away.
    beat(34, () => {
      ctx.onExplosion(player);
      takeRelic(state);
      animate(cast.priest, SEQ.block);
      sender.sendGraphic(Graphic.atHeight(SPOTANIM.explosion, 168), Scenes.tileFor(state.scene, [...ALTAR_FACES, 0]));
      sound(player, SOUND.explosion);
      sound(player, SOUND.pick);
    });
    beat(35, () => {
      Scenes.removeActor(state.scene, cast.south);
      cast.assassin.performGraphic(Graphic.atHeight(SPOTANIM.leave, 92, 15));
      animate(cast.assassin, SEQ.leave, 15);
      sound(player, SOUND.leave, 15);
    });
    beat(38, () => {
      ctx.onTheft(player);
      Scenes.removeActor(state.scene, cast.assassin);
    });

    beat(41, () => {
      Scenes.fade(player, true);
      holdUnseen(player);
    });
    beat(44, () => {
      // Dropped first, so the copy's end isn't taken for an interruption. The player comes out on the tile they stood on.
      const { scene } = state;
      state.scene = null;
      state.leaving = true;
      Scenes.end(player, false, { release: false });
      if (scene.exit && !player.getLocation().equals(new api.core.Location(...scene.exit))) player.moveTo(new api.core.Location(...scene.exit));
      cutsceneState(player, false);
      // The talk is still to come: they stay put behind the fade.
      player.getMovementQueue().setBlockMovement(true);
      Scenes.face(player, ALTAR_FACES);
    });
    beat(46, () => {
      Scenes.fade(player, false);
      areaSong(player);
    });
    beat(48, () => {
      if (!inChurch(player) || dying(player)) return abandon(player);
      playing.delete(player);
      Scenes.closeFade(player);
      player.getMovementQueue().setBlockMovement(false);
      closeChat(player);
      ctx.onEnd(player);
    });
    return true;
  }

  /** The box that keeps the chat busy without being seen, as live's. */
  function holdUnseen(player) {
    Scenes.hold(player);
    player.getPacketSender().sendClientScript(BOX_VISIBILITY_SCRIPT, "");
  }

  function closeChat(player) {
    const sender = player.getPacketSender();
    sender.sendClientScript(BOX_VISIBILITY_SCRIPT, "0");
    const open = sender.getChatboxGroupId?.() ?? -1;
    if (open >= 0) sender.closeInterface(open);
    player.getDialogueManager().reset();
  }

  /** The copy went some other way (a logout, a death): nothing of the scene keeps running. */
  function sceneEnded(player, scene, logout) {
    const state = playing.get(player);
    if (!state || state.leaving) return;
    playing.delete(player);
    takeRelic(state);
    Scenes.cancel(player);
    player.getMovementQueue().setBlockMovement(false);
    ctx.onInterrupted(player);
    if (logout) return;
    cutsceneState(player, false);
    Scenes.closeFade(player);
    closeChat(player);
  }

  /** A logout before the copy opens or after it has gone; inside it, the scene's own end handles it. */
  function loggedOut({ player }) {
    if (!playing.has(player) || Scenes.get(player)) return;
    playing.delete(player);
    Scenes.cancel(player);
    player.getMovementQueue().setBlockMovement(false);
    ctx.onInterrupted(player);
  }

  function attach() {
    api.onPlayerLogout(loggedOut);
  }

  return { play, active, attach, fade: Scenes.fade };
};
