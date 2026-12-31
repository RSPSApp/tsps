/**
 * Another Slice of H.A.M. in the Goblin Village (rsprox recording AnotherSliceOfHAM.bin, rev 243.1, private: docs/quests/
 * another-slice-of-ham/README.md; bracketed ticks are its):
 *
 * - The generals [1313-1560]: the conversation in a copy of their hut, then Zanik's speech to the village in a copy of
 *   the quest's own village [1563-1746], with the crowd, the two goblins shot down and everyone scattering.
 * - The snipers [1746-1888]: the fight carries on in that same village copy. The middle of it is in the snipers' line
 *   of fire: an arrow lands and the player is walked back [1765]. The player creeps round to the ladder; in the tower the
 *   archer and the mage shoot together every ten ticks, never missing, for up to 4 (Wiki), unless the player is behind
 *   the crate. Going out to the south and back brings both and the bolts back (Wiki).
 * - The kidnapping [1888-1989]: the tick after the second one falls.
 *
 * rsprox.com f46dc50168b44648b4c41aea7090c7d0 t1256-1672 plays all of it again, and 70d75f90624e4db28046ffbd5c264556 t1270 on;
 * a "t" tick is of the first of those two.
 *
 * Ours: the way back in after leaving (walking into the village, or talking to a general) and a hidden player being
 * shot at without being hit; neither is in the recording.
 */
const ZANIK_ID = 5148; // slice_zanik_cutscene
const ZANIK_FIGHTING_ID = 5140; // slice_zanik_bone_dagger
const SIGMUND_ID = 5139; // slice_sigmund_village
const HOSTAGE_ID = 5160; // Sigmund backing off with Zanik held in front of him
const BENTNOZE_ID = 5149;
const WARTFACE_ID = 5150;
const GRUBFOOT_ID = 5151;
const BOLT_GOBLIN_ID = 5152; // slice_cutscene_firebolt_goblin
const ARROW_GOBLIN_ID = 5153; // slice_cutscene_arrow_goblin
const SCARED_GOBLIN_ID = 5154; // slice_cutscene_scared_goblin_1
const ARCHER_ID = 5157;
const MAGE_ID = 5158;
const RED_GOBLIN_HEAD = 655; // goblin_red_soldier_2
const GREEN_GOBLIN_HEAD = 663; // goblin_green_soldier_3

const HUT = { source: [2944 >> 3, 3504 >> 3], size: [3, 3] };
const VILLAGE = { source: [2432 >> 3, 5408 >> 3], size: [4, 4] };
const BOUNDS = [[2944, 2967, 3504, 3527, 0], [2432, 2463, 5408, 5439, 0], [2432, 2463, 5408, 5439, 2]];
/** Where the surface village stands for a tile of the quest's: (2445,5427) is (2957,3507). */
const SURFACE_OFFSET = [512, -1920];
const FOV_CLAMP = 4606, DRAW_DISTANCE_OVERRIDE = 18141;
const AREA_SOUNDS_OVERRIDE = 5588, AREA_SOUNDS_VOLUME = 5589;
const SCENE_VOLUME = 25;
const SET_DRAW_DISTANCE_SCRIPT = 6021;

const VILLAGE_EXIT = [2957, 3507, 0];

const MUSIC_VILLAGE = 313; // Goblin Village
const MUSIC_ATTACK = 279; // H.A.M. Attack

const GENERALS_VARIANT = "the-goblin-generals";
const ARROW_VARIANT = "the-goblin-generals-walking-into-the-centre-of-the-village";
const KIDNAP_VARIANT = "upon-defeating-the-two-h-a-m-members";

const CROWD = [
  // [calm, cheering, x, y]
  [23314, 23312, 2443, 5425],
  [23311, 23309, 2441, 5424],
  [23314, 23313, 2444, 5424],
  [23314, 23312, 2442, 5423],
  [23311, 23309, 2441, 5422],
  [23314, 23313, 2444, 5422],
  [23311, 23310, 2443, 5421],
];
const CROWD_ROTATION = 2;
const POOR_DOOR_LOC = 23338;
const NO_WALL_LOC = "invisable_nonblocking_wall_noshadow";
const LARGE_DOOR_LEFT_LOC = 23340;
const LARGE_DOOR_RIGHT_LOC = 23342;

const BOW_ANIM = 6000; // dttd_zanik_bow
const ADDRESS_ANIM = 6149; // slice_zanik_public_address
const BOLT_DEATH_ANIM = 6195;
const ARROW_DEATH_ANIM = 6192;
const ARROW_DEATH_SPOTANIM = 1053;
const FLASHBANG_ANIM = 4069;
const FLASH_OVERLAY = 173; // slice_flash
const FLASH_BOX = "slice-flashbang"; // a step of ours, the empty box behind the throw
const FLASH_BOX_TICKS = 2;

const ARROW_SOUND = 3577; // slice_fire_arrow
const FLARE_SOUND = 3578;
const LADDER_SOUND = 3580;
const CHEER_SOUND = 3567;
const CALLS_SOUND = 3565;
const CALLS_SOUND_2 = 3558;

const CLIMB_ANIM = 828;
/** The arrow that lands in the middle [1766]: two map spotanims on the player's tile. */
const ARROW_LAND_SPOTANIMS = [1049, 131];
const OPEN_GROUND = { minX: 2443, maxX: 2449, minY: 5420, maxY: 5428 };
const SAFE_TILE = [2441, 5427, 0];
const TOWER_LEVEL = 2;
const TOWER_TILE = [2443, 5417, TOWER_LEVEL];
const TOWER_HIDING_TILE = [2443, 5416];
const TOWER_FOOT = [2441, 5417, 0];
/** South of this the player is out of the village; the copy's other edges are out of it too. */
const VILLAGE_EDGE = { minX: 2434, maxX: 2461, minY: 5411, maxY: 5437 };
const VOLLEY_TICKS = 10;
const VOLLEY_HIT_TICKS = 3;
const VOLLEY_MAX_HIT = 4;
/** The struck player's block and sound come with the shot's landing, in client cycles (t1511). */
const VOLLEY_LAND_DELAY = 20;
const CROSSBOW_ITEM = 837;
const BOLTS_ITEM = 877;
const BOLTS_AMOUNT = 50;
/** They lie there for an hour, as live's do (t1462: despawn 5995, five ticks after they were laid). */
const TOWER_ITEMS_TICKS = 6000;
// The recording's tile [1752, 1828]. The Wiki's quick guide says west of the landing (2443,5417).
const TOWER_ITEMS_TILE = [2443, 5418, TOWER_LEVEL];

/** The mage's cast; the archer's bow is silent (t1508). */
const CAST_SOUND = 155;
const SNIPERS = {
  archer: {
    id: ARCHER_ID, tile: [2447, 5417, TOWER_LEVEL], anim: 6143, spotanim: 1050, spotanimHeight: 0, prayer: "PROTECT_FROM_MISSILES",
    projectile: { id: 1051, startHeight: 0, endHeight: 0 },
  },
  mage: {
    id: MAGE_ID, tile: [2447, 5418, TOWER_LEVEL], sound: CAST_SOUND, anim: 1162, spotanim: 129, spotanimHeight: 92, prayer: "PROTECT_FROM_MAGIC",
    projectile: { id: 130, startHeight: 41, endHeight: 37 },
  },
};
const PROJECTILE_END = 20;
const PROJECTILE_ANGLE = 15;
const PROJECTILE_PROGRESS = 11;

/** The mock fight's four ticks (t1583-1598): Zanik's bolt is blocked, Sigmund's sword cuts her. */
const DUEL_TICKS = 4;
const DUEL_MAX_HIT = 6;
const SIGMUND_BLOCK_SOUND = 24;
const SIGMUND_SWING_SOUND = 2500;
const ZANIK_SWING_ANIM = 6007;
const ZANIK_BLOCK_ANIM = 6008;
const SIGMUND_BLOCK_ANIM = 388;
const SIGMUND_SWING_ANIM = 390;

const HEADS = { "General Wartface": WARTFACE_ID, "General Bentnoze": BENTNOZE_ID, Grubfoot: GRUBFOOT_ID, Zanik: ZANIK_ID, Goblins: RED_GOBLIN_HEAD, Goblin: GREEN_GOBLIN_HEAD };
const CAST = { "General Wartface": "wartface", "General Bentnoze": "bentnoze", Grubfoot: "grubfoot", Zanik: "zanik" };
const HUT_WIDE = { move: [2961, 3514, 450], look: [2957, 3512, 150] };
const HUT_GENERALS = { move: [2954, 3511, 250], look: [2958, 3512, 100] };
const KIDNAP_VIEW = { move: [2445, 5420, 700] };

/**
 * `hooks`: STAGE, setStage(player, value), receiveMace(player, land), dismissZanik(player), reachedSnipers(player), talks.
 */
module.exports = function createSliceVillage(api, stage, hooks) {
  const { Animation, CacheDefinitions, Item, ItemOnGroundManager, PrayerHandler, Sound, Sounds } = api.core;
  const { blockSoundIdsFor } = require("../../combat/BlockSounds.PlayerHitSounds");
  const { playOwnHurtSound } = require("../../combat/PlayerHitSounds.plugin");
  const { STAGE, talks } = hooks;

  function surfaceTile([x, y]) {
    return [x + SURFACE_OFFSET[0], y + SURFACE_OFFSET[1], 0];
  }

  // feb24 t5606 and t5816. Preserve any settings already in effect on entry.
  function villageView(state, on) {
    const sender = state.player.getPacketSender();
    if (on) {
      state.view = [sender.getVarbit(FOV_CLAMP), sender.getVarbit(DRAW_DISTANCE_OVERRIDE),
        sender.getVarp(AREA_SOUNDS_VOLUME), sender.getVarp(AREA_SOUNDS_OVERRIDE)];
    } else if (!state.view) return;
    const [fov, distance, volume, enabled] = state.view;
    sender.sendVarbit(FOV_CLAMP, on ? 1 : fov);
    sender.sendConfig(AREA_SOUNDS_VOLUME, on ? SCENE_VOLUME : volume);
    sender.sendConfig(AREA_SOUNDS_OVERRIDE, on ? 1 : enabled);
    sender.sendVarbit(DRAW_DISTANCE_OVERRIDE, on ? 1 : distance);
    sender.sendInterfaceScript(SET_DRAW_DISTANCE_SCRIPT);
    if (!on) state.view = null;
  }

  function lost(state) {
    stage.leave(state, VILLAGE_EXIT);
  }

  // ---- the generals' hut and the speech --------------------------------------------------------------------

  const GENERALS_CUES = [
    { text: "Who you?", ...HUT_WIDE },
    { text: "I'm Zanik of the Dorgeshuun!", run: ({ actors }) => stage.anim(actors.zanik, BOW_ANIM) },
    { text: "That holy mace", ...HUT_GENERALS, run: ({ actors }) => stage.walk(actors.bentnoze, [2958, 3512]) },
    { text: "In time of great war", turn: ["wartface", "player"] },
    { text: "You not look very happy", turn: ["wartface", "zanik"] },
    { text: "You should praise", turn: ["bentnoze", "zanik"] },
    { text: "She is goblin!", move: [2957, 3513, 250], look: [2954, 3511, 100], run: ({ actors }) => stage.walk(actors.grubfoot, [2955, 3511]) },
    { text: "Shut up Grubfoot!", turn: ["bentnoze", "grubfoot"], ...HUT_GENERALS },
    { text: "No let him speak", turn: ["wartface", "bentnoze"] },
    { text: "That not true!", turn: ["bentnoze", "player"] },
    { text: "She is goblin. And she more", ...HUT_WIDE, drift: [2959, 3513, 350] },
    { text: "Goblins listen up!", move: [2443, 5419, 1000], look: [2444, 5428, 325], drift: [2443, 5419, 325] },
    { text: "She say she Chosen", sounds: [[CALLS_SOUND_2, 1]] },
    { text: "No, I-", sounds: [[CALLS_SOUND, 1]] },
    { text: "Help,", sounds: [[CALLS_SOUND, 1]], move: [2443, 5423, 350] },
    {
      text: "Goblins... goblins", sounds: [[CALLS_SOUND, 1]], move: [2440, 5419, 325], look: [2444, 5428, 325], drift: [2443, 5419, 325],
      run: ({ actors }) => stage.anim(actors.zanik, ADDRESS_ANIM),
    },
    { text: "Thousands of years ago", sounds: [[CALLS_SOUND_2, 1]], drift: [2446, 5419, 325] },
    {
      text: "Big High War God!", move: [2444, 5431, 425], sounds: [[3568, 10], [3569, 10], [3570, 10], [3571, 10], [CHEER_SOUND, 8]],
      run: (state) => setCrowd(state, 1),
    },
    { text: "No! Listen!", move: [2443, 5414, 350], sounds: [[CHEER_SOUND, 8]] },
    { text: "You weak!", head: GREEN_GOBLIN_HEAD },
    { text: "Aaaargh!", head: BOLT_GOBLIN_ID, faces: "boltGoblin", move: [2444, 5423, 300], look: [2442, 5425, 100], sounds: [[CHEER_SOUND, 4], [3560, 1]], run: shootBoltGoblin },
    { text: "Unk!", head: ARROW_GOBLIN_ID, faces: "arrowGoblin", look: [2446, 5425, 100], sounds: [[CHEER_SOUND, 4], [3559, 1]], run: shootArrowGoblin },
    { text: "We under attack!", turn: ["bentnoze", "player"], run: (state) => stage.remove(state, "arrowGoblin") },
    { text: "The shots came from", move: [2451, 5429, 450], look: [2441, 5427, 300] },
    { text: "There are two snipers", move: [2441, 5427, 1000], look: [2445, 5418, 500], run: showSnipers },
    { text: "I can't get anywhere", run: hideSnipers },
  ];

  const GENERALS_ACTIONS = {
    /** "Fade out to the generals addressing the goblins": the copy three ticks later, the speech once the client has it (t1382-1390). */
    hKRK2A: (state, event) => {
      event.wait = (resume) => {
        stage.fade(state, true);
        stage.later(state, 3, () => stage.swap(state, { kind: "speech", ...VILLAGE, at: [2445, 5428, 0] }));
        stage.later(state, 3 + stage.MAP_TICKS, () => {
          openSpeech(state);
          stage.fade(state, false);
          resume();
        });
      };
    },
    bneG86: (state, event) => {
      event.box = { statement: true };
      scatter(state);
    },
    /**
     * Everyone is gone: live moves the stage here, so a player who leaves now comes back to the snipers, and puts the player
     * behind the building in a fresh copy (t1451-1458).
     */
    aAiPNk: (state, event) => {
      event.wait = (resume) => {
        hooks.setStage(state.player, STAGE.AMBUSH);
        // Stage six re-enters on the corresponding surface tile. Keep the replacement
        // box clear of the automatic arrow reaction on exposed ground.
        state.talk.lost = () => stage.leave(state, surfaceTile(SAFE_TILE));
        state.walk?.stop();
        stage.swap(state, { kind: "speech", ...VILLAGE, at: SAFE_TILE });
        stage.later(state, stage.MAP_TICKS, () => {
          stage.actor(state, "zanik", ZANIK_ID, [2447, 5428, 0], [2441, 5427]);
          layTowerItems(state);
          resume();
        });
      };
    },
    "0MCjvB": (state) => {
      stage.endTalk(state);
      villageView(state, false);
      stage.cutscene(state, false);
      startFight(state);
    },
  };

  /** Talking to either general with Zanik there. */
  function playGenerals(player) {
    hooks.dismissZanik(player);
    const state = stage.open(player, {
      kind: "generals", ...HUT, bounds: BOUNDS, at: [2958, 3511, 0], exit: VILLAGE_EXIT, music: MUSIC_VILLAGE,
      canAttack, onTick, onEnd,
    });
    stage.cutscene(state, true);
    villageView(state, true);
    stage.actor(state, "grubfoot", GRUBFOOT_ID, [2954, 3511, 0], [2957, 3513]);
    stage.actor(state, "zanik", ZANIK_ID, [2957, 3511, 0], [2957, 3513]);
    stage.actor(state, "bentnoze", BENTNOZE_ID, [2958, 3513, 0], [2957, 3511]);
    stage.actor(state, "wartface", WARTFACE_ID, [2957, 3513, 0], [2957, 3511]);
    const ready = talks.waitingForMap(player);
    stage.later(state, stage.MAP_TICKS, () => {
      if (!ready()) return lost(state);
      stage.play(state, { npcId: WARTFACE_ID, variant: GENERALS_VARIANT, cues: GENERALS_CUES, actions: GENERALS_ACTIONS, heads: HEADS, cast: CAST, lost });
    });
    return state;
  }

  function openSpeech(state) {
    stage.actor(state, "zanik", ZANIK_ID, [2444, 5428, 0], [2444, 5420]);
    stage.actor(state, "bentnoze", BENTNOZE_ID, [2446, 5427, 0], [2446, 5420]);
    stage.actor(state, "wartface", WARTFACE_ID, [2443, 5427, 0], [2443, 5420]);
    stage.actor(state, "boltGoblin", BOLT_GOBLIN_ID, [2442, 5425, 0], [2444, 5428]);
    stage.actor(state, "arrowGoblin", ARROW_GOBLIN_ID, [2446, 5425, 0], [2444, 5428]);
    setCrowd(state, 0);
  }

  /** The cheering locs take the calm ones' places. */
  function setCrowd(state, mood) {
    state.crowd = CROWD.map(([calm, cheering, x, y]) => stage.loc(state, mood ? cheering : calm, x, y, { rotation: CROWD_ROTATION }));
  }

  function clearCrowd(state) {
    for (const object of state.crowd ?? []) stage.removeLoc(state, object);
    state.crowd = [];
  }

  function shootBoltGoblin(state) {
    state.music = MUSIC_ATTACK;
    api.emitCustomEvent("music:unlock-track", { player: state.player, trackId: MUSIC_ATTACK });
    const goblin = state.actors.boltGoblin;
    if (!goblin) return;
    const from = stage.Scenes.tileFor(state.scene, [2447, 5418, 0]);
    state.player.getPacketSender().sendProjectile(from, goblin.getLocation(), 0, 10, 130, 41, 37, goblin, 0, PROJECTILE_ANGLE, PROJECTILE_PROGRESS);
    stage.anim(goblin, BOLT_DEATH_ANIM);
  }

  function shootArrowGoblin(state) {
    stage.remove(state, "boltGoblin");
    stage.anim(state.actors.arrowGoblin, ARROW_DEATH_ANIM);
    stage.spotanim(state.actors.arrowGoblin, ARROW_DEATH_SPOTANIM);
  }

  /** "The goblins scatter into buildings." [1729-1733]: the crowd goes, one goblin slips through a door, the player hides. */
  function scatter(state) {
    clearCrowd(state);
    for (const name of ["zanik", "bentnoze", "wartface"]) stage.remove(state, name);
    stage.move(state, [2444, 5426, 375]);
    stage.look(state, [2440, 5421, 300]);
    stage.loc(state, CacheDefinitions.getLocId(NO_WALL_LOC), 2440, 5421, { type: 0 });
    const door = stage.loc(state, POOR_DOOR_LOC, 2439, 5421, { type: 0, rotation: 1 });
    stage.actor(state, "scared", SCARED_GOBLIN_ID, [2441, 5421, 0], [2439, 5421]);
    stage.later(state, 1, () => stage.walk(state.actors.scared, [2439, 5421]));
    const { area } = state.scene;
    stage.later(state, 4, () => {
      if (state.scene.area !== area) return; // already behind the building, in the next copy
      stage.remove(state, "scared");
      stage.removeLoc(state, door);
      stage.loc(state, POOR_DOOR_LOC, 2440, 5421, { type: 0 });
    });
    stage.actor(state, "zanik", ZANIK_ID, [2447, 5428, 0], [2441, 5427]);
    stage.walkPlayer(state, [[2444, 5427], [2441, 5427]]);
  }

  function showSnipers(state) {
    stage.place(state, [2441, 5427, TOWER_LEVEL]);
    spawnSnipers(state);
  }

  function hideSnipers(state) {
    stage.place(state, SAFE_TILE);
    state.player.getPacketSender().sendCameraReset();
    stage.face(state.player, [2447, 5428]);
  }

  // ---- the snipers -----------------------------------------------------------------------------------------

  function spawnSnipers(state) {
    for (const [name, sniper] of Object.entries(SNIPERS)) {
      if (state.actors[name]) continue;
      const npc = stage.actor(state, name, sniper.id, sniper.tile, [2441, 5427]);
      npc?.getMovementQueue().setBlockMovement(true);
    }
  }

  /** The player has their feet and their weapons; both snipers are up with full health. */
  function startFight(state) {
    state.phase = "fight";
    state.safe = SAFE_TILE;
    state.nextVolley = null;
    spawnSnipers(state);
    if (!state.actors.zanik) stage.actor(state, "zanik", ZANIK_ID, [2447, 5428, 0], [2441, 5427]);
    layTowerItems(state);
  }

  /** The crossbow and its bolts, once a copy. */
  function layTowerItems(state) {
    const { area } = state.scene;
    if (state.laidIn === area) return;
    state.laidIn = area;
    for (const [id, amount] of [[CROSSBOW_ITEM, 1], [BOLTS_ITEM, BOLTS_AMOUNT]]) {
      stage.Scenes.prop(ItemOnGroundManager.registerLocation(state.player, new Item(id, amount),
        stage.Scenes.tileFor(state.scene, TOWER_ITEMS_TILE), area, { goesGlobal: false, despawnDelay: TOWER_ITEMS_TICKS }));
    }
  }

  /** Back into the village with the snipers alive: from the surface tile that stands for the copy's, or the hiding place. */
  function enterFight(player, from = null) {
    const here = from ? [from.getX() - SURFACE_OFFSET[0], from.getY() - SURFACE_OFFSET[1], 0] : SAFE_TILE;
    const state = stage.open(player, {
      kind: "fight", ...VILLAGE, bounds: BOUNDS, at: here, exit: VILLAGE_EXIT, music: MUSIC_ATTACK, canAttack, onTick, onEnd,
    });
    startFight(state);
    return state;
  }

  function isSniper(state, npc) {
    return npc === state.actors.archer || npc === state.actors.mage;
  }

  /** The snipers' shots are the scene's own; the player may shoot back at either. */
  function canAttack(attacker, target) {
    const player = attacker?.isPlayer?.() ? attacker : null;
    const state = player ? stage.stateOf(player) : null;
    return !!state && state.phase === "fight" && isSniper(state, target);
  }

  function onTick(state) {
    if (state.phase === "duel") return duel(state);
    if (state.phase !== "fight") return;
    const here = stage.at(state.player);
    if (here[2] === 0) return creep(state, here);
    const alive = Object.keys(SNIPERS).filter((name) => state.actors[name]?.isRegistered?.() && state.actors[name].getHitpoints() > 0);
    if (!alive.length) return startKidnap(state);
    if (state.nextVolley === null) state.nextVolley = state.tick;
    if (state.tick < state.nextVolley) return;
    state.nextVolley = state.tick + VOLLEY_TICKS;
    for (const name of alive) shoot(state, name);
  }

  /** The bow or the cast, and three ticks later the shot, which lands with it (t1508-1511). */
  function shoot(state, name) {
    const { player } = state;
    const { anim, spotanim, spotanimHeight, projectile, prayer, sound } = SNIPERS[name];
    const npc = state.actors[name];
    npc.setPositionToFace(player.getLocation());
    stage.anim(npc, anim);
    stage.spotanim(npc, spotanim, spotanimHeight);
    if (sound) stage.soundAt(npc, sound);
    stage.later(state, VOLLEY_HIT_TICKS, () => {
      if (state.phase !== "fight" || stage.at(player)[2] !== TOWER_LEVEL) return;
      player.getPacketSender().sendProjectile(npc.getLocation(), player.getLocation(), 0, PROJECTILE_END, projectile.id,
        projectile.startHeight, projectile.endHeight, player, 0, PROJECTILE_ANGLE, PROJECTILE_PROGRESS);
      if (state.hidden || player.getHitpoints() <= 0) return;
      const blocked = PrayerHandler.isActivated(player, PrayerHandler[prayer]);
      if (player.getBlockAnim() >= 0) player.performAnimation(new Animation(player.getBlockAnim(), VOLLEY_LAND_DELAY));
      if (blocked) Sounds.sendSound(player, new Sound(blockSoundIdsFor(api.core, player)[0], 1, VOLLEY_LAND_DELAY, 1));
      else playOwnHurtSound(player);
      stage.hit(player, blocked ? 0 : 1 + Math.floor(Math.random() * VOLLEY_MAX_HIT));
    });
  }

  /** On the ground: out of the village ends the attempt, and the open middle gets an arrow. */
  function creep(state, [x, y]) {
    if (x < VILLAGE_EDGE.minX || x > VILLAGE_EDGE.maxX || y < VILLAGE_EDGE.minY || y > VILLAGE_EDGE.maxY) {
      return stage.leave(state, surfaceTile([x, y]));
    }
    if (state.jumping) return;
    const open = x >= OPEN_GROUND.minX && x <= OPEN_GROUND.maxX && y >= OPEN_GROUND.minY && y <= OPEN_GROUND.maxY;
    if (!open) {
      state.safe = [x, y, 0];
      return;
    }
    state.jumping = true;
    const { player } = state;
    for (const id of ARROW_LAND_SPOTANIMS) player.getPacketSender().sendGraphic(new api.core.Graphic(id), player.getLocation());
    stage.sound(state, ARROW_SOUND);
    talks.play(player, ZANIK_ID, ARROW_VARIANT);
    stage.walkPlayer(state, [state.safe], () => { state.jumping = false; });
  }

  function climb(player, up) {
    const state = stage.stateOf(player);
    if (state?.phase !== "fight") return false;
    stage.anim(player, CLIMB_ANIM);
    stage.sound(state, LADDER_SOUND);
    player.getMovementQueue().reset();
    stage.later(state, 1, () => {
      if (up) {
        stage.place(state, TOWER_TILE);
        hooks.reachedSnipers(player);
        stage.move(state, [2439, 5418, 350]);
        stage.look(state, [2443, 5417, 300]);
      } else {
        stage.place(state, TOWER_FOOT);
        state.safe = TOWER_FOOT;
        state.nextVolley = null;
        player.getPacketSender().sendCameraReset();
      }
    });
    return true;
  }

  /** Behind the tower's crate, out of both snipers' sight. */
  function hideBehind(player) {
    const state = stage.stateOf(player);
    if (state?.phase !== "fight") return false;
    stage.hide(state, TOWER_HIDING_TILE, [TOWER_HIDING_TILE[0] + 1, TOWER_HIDING_TILE[1]]);
    return true;
  }

  // ---- the kidnapping --------------------------------------------------------------------------------------

  const KIDNAP_CUES = [
    { text: "Quick,", after: (state) => { state.phase = "flash"; } },
    { text: "Aaaaah! My eyes!", hold: 2, run: (state) => stage.later(state, 2, () => takeHostage(state)) },
    { text: "A-ha-ha-ha", run: ({ actors }) => stage.walk(actors.sigmund, [2443, 5415]) },
    { text: "Are they gone?", ...KIDNAP_VIEW, look: [2446, 5429, 100], run: generalsComeOut },
    { text: "What happen?", run: (state) => stage.walkPlayer(state, [[2446, 5427]], undefined, { tilesPerTick: state.player.isRunningReturn() ? 2 : 1 }) },
    { text: "He kidnap Chosen", turn: ["wartface", "player"] },
    { text: "Human will need help", turn: ["bentnoze", "player"] },
    {
      text: "Grubfoot! Fetch", turn: ["bentnoze", "player"], after: (state) => {
        hooks.setStage(state.player, STAGE.KIDNAPPED);
        hooks.receiveMace(state.player);
      },
    },
  ];

  const KIDNAP_ACTIONS = {
    /** The flashbang (t1599-1601): the throw behind an empty box, the flash two ticks later. */
    "-vpSw7": (state, event) => {
      state.actors.zanik?.setMobileInteraction(null);
      state.actors.sigmund?.setMobileInteraction(null);
      stage.anim(state.actors.sigmund, FLASHBANG_ANIM, 16);
      event.steps = [{ type: "message", id: FLASH_BOX, text: "" }];
      stage.later(state, FLASH_BOX_TICKS, () => {
        stage.anim(state.actors.zanik, ZANIK_BLOCK_ANIM);
        state.flash = stage.overlay(state, FLASH_OVERLAY);
        stage.sound(state, FLARE_SOUND);
      });
    },
    [FLASH_BOX]: (state, event) => { event.box = { statement: true, holdTicks: FLASH_BOX_TICKS, advance: true }; },
    /** The end (t1664-1672): out to the real village, the view and the controls back once the client has it. */
    oG2C9L: (state, event) => {
      const { player } = state;
      stage.endTalk(state);
      talks.stop(event);
      stage.fade(state, true);
      stage.later(state, 3, () => {
        state.restoreView = () => villageView(state, false);
        stage.leaveFaded(state, VILLAGE_EXIT, () => {
          // The client reapplies the restored distance two ticks later (feb24 t6000).
          const serial = player.getTeleportSerial();
          stage.Scenes.later(player, 2, () => {
            if (!stage.stateOf(player) && serial === player.getTeleportSerial()) player.getPacketSender().sendInterfaceScript(SET_DRAW_DISTANCE_SCRIPT);
          });
        });
        hooks.receiveMace(player, true);
      });
    },
  };

  function startKidnap(state) {
    const { player } = state;
    hooks.setStage(player, STAGE.SNIPERS_DEAD);
    for (const name of Object.keys(SNIPERS)) stage.remove(state, name);
    // Live's Zanik behind the building stays where she was, beside the one who fights (t1582).
    delete state.actors.zanik;
    if (state.hidden) stage.stand(state, false);
    player.getCombat().reset?.();
    stage.cutscene(state, true);
    villageView(state, true);
    stage.place(state, [2445, 5418, 0]);
    stage.move(state, KIDNAP_VIEW.move);
    stage.look(state, [2443, 5427, 100]);
    stage.actor(state, "zanik", ZANIK_FIGHTING_ID, [2444, 5427, 0], [2443, 5427]);
    stage.actor(state, "sigmund", SIGMUND_ID, [2443, 5427, 0], [2444, 5427]);
    stage.face(player, [2443, 5427]);
    state.phase = "duel";
    state.duelFrom = state.tick;
    stage.play(state, {
      npcId: WARTFACE_ID, variant: KIDNAP_VARIANT, cues: KIDNAP_CUES, actions: KIDNAP_ACTIONS, cast: CAST, lost,
      heads: { ...HEADS, Zanik: ZANIK_FIGHTING_ID, Sigmund: SIGMUND_ID },
    });
  }

  function duel(state) {
    const { zanik, sigmund } = state.actors;
    // Face each other from the first swing until the throw (f46 t1583-1599).
    if (state.tick === state.duelFrom + 1 && zanik && sigmund) {
      zanik.setMobileInteraction(sigmund);
      sigmund.setMobileInteraction(zanik);
    }
    switch ((state.tick - state.duelFrom - 1) % DUEL_TICKS) {
      case 0:
        stage.anim(zanik, ZANIK_SWING_ANIM);
        stage.anim(sigmund, SIGMUND_BLOCK_ANIM);
        break;
      case 1:
        stage.hit(sigmund, 0);
        stage.soundAt(sigmund, SIGMUND_BLOCK_SOUND);
        break;
      case 2:
        stage.anim(sigmund, SIGMUND_SWING_ANIM);
        stage.anim(zanik, ZANIK_BLOCK_ANIM);
        stage.soundAt(sigmund, SIGMUND_SWING_SOUND);
        break;
      default:
        // She is hurt, never beaten.
        stage.hit(zanik, Math.min(Math.floor(Math.random() * (DUEL_MAX_HIT + 1)), zanik.getHitpoints() - 1));
    }
  }

  function takeHostage(state) {
    stage.remove(state, "zanik");
    stage.remove(state, "sigmund");
    stage.actor(state, "sigmund", HOSTAGE_ID, [2443, 5427, 0], [2443, 5438]);
  }

  function generalsComeOut(state) {
    stage.remove(state, "sigmund");
    stage.place(state, [2446, 5418, 0]);
    const noWall = CacheDefinitions.getLocId(NO_WALL_LOC);
    stage.loc(state, noWall, 2445, 5429, { type: 0, rotation: 1 });
    stage.loc(state, noWall, 2446, 5429, { type: 0, rotation: 1 });
    stage.loc(state, LARGE_DOOR_LEFT_LOC, 2445, 5430, { type: 0 });
    stage.loc(state, LARGE_DOOR_RIGHT_LOC, 2446, 5430, { type: 0, rotation: 2 });
    stage.actor(state, "wartface", WARTFACE_ID, [2445, 5430, 0], [2445, 5418]);
    stage.actor(state, "bentnoze", BENTNOZE_ID, [2446, 5430, 0], [2446, 5418]);
    stage.later(state, 1, () => {
      stage.walk(state.actors.wartface, [2445, 5428]);
      stage.walk(state.actors.bentnoze, [2446, 5428]);
    });
  }

  /** The kidnapping again, for a player who was cut off before its end. */
  function replayKidnap(player) {
    const state = stage.open(player, {
      kind: "kidnap", ...VILLAGE, bounds: BOUNDS, at: [2445, 5418, 0], exit: VILLAGE_EXIT, music: MUSIC_ATTACK, canAttack, onTick, onEnd,
    });
    startKidnap(state);
    return state;
  }

  function onEnd(state, logout) {
    if (!state.keepsHold) villageView(state, false);
    // The view's fade takes its place at the scene's own end (t1664).
    if (state.flash && !logout) state.player.getPacketSender().closeSubInterfaceMount(state.flash);
    for (const name of Object.keys(state.actors)) delete state.actors[name];
  }

  return { playGenerals, enterFight, replayKidnap, climb, hideBehind };
};
