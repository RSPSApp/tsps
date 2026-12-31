// Wave 69: TzKal-Zuk.
// Mechanics: https://oldschool.runescape.wiki/w/TzKal-Zuk
// Lines: data/definitions/npc-dialogues.json, TzHaar-Ket-Keh "the-inferno-upon-reaching-wave-69".
//
// Zuk does not move and is driven from the run's tick rather than the combat engine: every
// attack is a typeless blow at the player unless they stand behind the Ancestral Glyph, which
// sweeps between the arena walls. A Jal-Xil and Jal-Zek pair is summoned on a timer, a JalTok-Jad
// at 480 hitpoints and four Jal-MeJak at 240, after which Zuk attacks faster.
//
// The sweep and Zuk's cadence are phase-locked (inferno2 [1023]-[1865]): the glyph starts west nine
// ticks after he appears, reaching the west wall on his very first attack (+21), and its 60-tick
// period divides his 10-tick cadence - so every pre-enrage attack catches it at one of six anchors
// (x 2257/2263/2267/2273/2277/2283). The Wiki's four pre-healer safespots, the tiles at y 5358 two
// tiles off those anchors' middles, are that resonance (Inferno/Strategies: they "line up with the
// shield's safespots and Zuk's attacks when the shield is moving in either direction"), and the
// first set lands as the glyph first completes a rotation.
//
// Wave 68 hands over to a staged cutscene, as live plays it (inferno2 [1000]-[1035]): the message box
// ten ticks after the wave completes, the teleport two ticks later, the camera turning to Zuk a tick
// after that, Zuk two after that, the walls falling with the explosion and the roar after those, the
// wave's own message with the health overlay at +22, and Zuk's first attack 21 ticks after he appears.
const run = require("./Run.Inferno");
const entry = require("./Entry.Inferno");
const { stopSong } = require("../../quests/QuestScenes");

let api;
let core;
let monsters;

const ZUK_SPAWN = { x: 2268, y: 5364 };
// Zuk's bar over his head is headbar 22, 160 wide, not the default 30-wide 0 every other Inferno NPC
// has (the second live run, rev 243: 132 of 132 of his headbars, fills up to 156; the Corporeal Beast's bar).
const ZUK_HEALTH_BAR = Object.freeze({ id: 22, width: 160 });
const PLAYER_START = { x: 2271, y: 5356 };
// The glyph rests and sweeps a row lower than it did before: live's walks y 5360 the whole fight
// (the one recorded kill), the arena's blocked rows then sitting at 5356-5358 for the player.
const GLYPH_SPAWN = { x: 2270, y: 5363 };
const GLYPH_REST = { x: 2270, y: 5360 };
const GLYPH_WEST = { x: 2257, y: 5360 };
const GLYPH_EAST = { x: 2283, y: 5360 };
const GLYPH_SIZE = 3;
const GLYPH_HITPOINTS = 600;
// Live's glyph stands five position-ticks at each wall - the arrival tick plus four more
// (inferno2 [51]-[55], resuming [56]). A walk issued on a tick steps on the next, which eats one
// of those itself, so only three are counted here.
const GLYPH_END_PAUSE_TICKS = 3;
// Live's glyph rests at the centre from its arrival to Zuk-spawn+8 (inferno2 [1017]-[1022]) and
// its first westward step lands on Zuk-spawn+9, thirteen of them putting it at the west wall on
// Zuk-spawn+21: his first attack, where the phase lock starts.
const GLYPH_CENTRE_REST_TICKS = 5;
const SHIELD_ROWS = { minY: 5356, maxY: 5358 };
const SHIELD_REACH = 2;
const RANGER_SPAWN = { x: 2275, y: 5351 };
const MAGER_SPAWN = { x: 2266, y: 5351 };
const JAD_SPAWN = { x: 2270, y: 5347 };
const JAD_HEALER_SPOTS = [{ x: 2270, y: 5352 }, { x: 2270, y: 5353 }, { x: 2272, y: 5352 }];
const ZUK_HEALER_SPOTS = [{ x: 2262, y: 5363 }, { x: 2266, y: 5363 }, { x: 2276, y: 5363 }, { x: 2280, y: 5363 }];
// The two falling rocks, each with its own animation: 7559 on the right (2273,5364), 7560 on the left.
const FALLING_ROCKS = [
  { id: 30343, x: 2273, y: 5364, anim: 7559 }, { id: 30344, x: 2268, y: 5364, anim: 7560 },
];
// The wall beside Zuk patched up as his prison breaks (rotation 3 on the east, 1 on the west).
const WALL_PATCHES = [
  { id: 30339, x: 2275, y: 5364, rotation: 3 }, { id: 30340, x: 2267, y: 5364, rotation: 1 },
  { id: 30341, x: 2275, y: 5366, rotation: 3 }, { id: 30342, x: 2267, y: 5366, rotation: 1 },
];
// The two fallen rocks come to rest over their own tiles as the wave's message lands, state 3 on
// both (inferno2 [1022], loc_add_change_v3 at (2273,5364) and (2268,5364), shape 10, rotation 3).
const WALL_FALLEN = [
  { id: 30345, x: 2273, y: 5364 }, { id: 30346, x: 2268, y: 5364 },
];
// Zuk's health overlay: interface 596, whose script 739 reads his hitpoints and maximum from
// these varbits. It opens in the toplevel's overlay_hud as the fight starts.
const HUD = 596;
const OVERLAY_HUD_UID = (161 << 16) | 8;
const VARBIT_HUD_HITPOINTS = 5653;
const VARBIT_HUD_MAX = 5654;
// The minimap is dimmed while the prison breaks (2), as on other cutscenes, and back after (0).
const VARBIT_MINIMAP_STATE = 6719;
// The rest of the cutscene: the camera's field of view clamped, the cutscene flag, the draw distance
// raised, the roof hidden, the player marked busy, the chat modal unclamped for the message box.
const VARBIT_FOV_CLAMP = 4606;
const VARBIT_CUTSCENE_STATUS = 542;
const VARBIT_DRAW_DISTANCE_OVERRIDE = 18141;
const VARBIT_PRISONROOF_HIDDEN = 5652;
const VARBIT_BUSY = 12393;
const VARBIT_CHATMODAL_UNCLAMP = 10670;
// The option and creation menus: core unclamps the chat for these and clamps it as they close.
const UNCLAMPED_CHATS = new Set([219, 270]);
const GLYPH_OBJECT = 30338;
const GLYPH_OBJECT_ROTATION = 3;
// The transition's stages, in ticks from the message box: the box, the teleport, the camera
// turning to Zuk, Zuk and the walls, the walls falling, the roar, then the wave's message with the
// health overlay.
const INTRO_STEP_TICKS = [0, 2, 3, 4, 5, 6, 12];
const FADE_OUT_CYCLES = 15;
const FADE_IN_CYCLES = 15;

const INTRO_MESSAGE = "A great power is starting to shake the cavern...";
// The camera as the prison breaks (inferno2 [1013], one tick after the teleport): it looks at the
// rock face over Zuk's head from a perch south-east of the arena, turning at rate 100.
const CAMERA_LOOK_AT = { x: 2268, y: 5368, height: 140 };
const CAMERA_POSITION = { x: 2275, y: 5347, height: 1000 };
const CAMERA_RATE = { rate: 0, rate2: 100 };
// Synths live sends with the transition: rumbling (1678) as the cutscene opens, the explosion (1487)
// with the falling walls, the giant's roar (3686) after them, and silence (147, fading out over 50)
// for the music.
const RUMBLING_SOUND = 1678;
const EXPLOSION_SOUND = 1487;
const ROAR_SOUND = 3686;
const SILENCE_SONG_FADE_OUT = 50;
// The music comes back four ticks after Zuk appears (inferno2 [1018]); Run.Inferno.js owns the send.
const SONG_AFTER_SPAWN_TICKS = 4;
const FIRST_ATTACK_AFTER_SPAWN_TICKS = 21;
const ATTACK_TICKS = 10;
const ENRAGED_ATTACK_TICKS = 7;
/**
 * Wiki: Zuk's projectile rolls 0..148, the average of his 128 magic and 169 ranged maxima.
 * 251 is his melee maximum, which he never uses because he cannot be reached in melee.
 */
const ZUK_PROJECTILE_MAX = 148;
const SUMMONS_ATTACK_DELAY = 8;
// The ranger and mager timer: 45s after the fight starts, then every 3m30s. At 600 hitpoints
// it gains 1m45s and is held until Zuk drops below 480. Live's first set lands 80 ticks after Zuk
// appears, and the countdown runs from the wave's message (spawn + 8 on live): 72.
const FIRST_SET_TICKS = 72;
const INTRO_BEFORE_TIMER_TICKS = 8;
const NEXT_SET_TICKS = 350;
const SET_DELAY_AT_600_TICKS = 175;
const TIMER_HOLD = { min: 480, max: 600 };
const JAD_AT = 480;
const HEALERS_AT = 240;
const HEALER_ACT_TICKS = 3;
const HEALER_RISE_TICKS = 3;
// Wiki (Jal-MejJak): "heal TzKal-Zuk for 15-24 hitpoints every three ticks".
const HEALER_HEAL = { min: 15, max: 24 };
const HEALER_BLAST = { min: 5, max: 10 };
const HEALER_BLASTS = 3;
// A provoked healer drops its fire in front of itself: live's 63 blasts land 5-8 tiles south of the
// healer, within 4 tiles of its own column, so a player hugging the south wall outruns them.
const HEALER_BLAST_SPREAD = 4;
const HEALER_BLAST_MIN_DISTANCE = 5;
const HEALER_BLAST_MAX_DISTANCE = 8;
const HEALER_PROJECTILE = 660;
// Both of the healers' projectiles fly the same flat arc (inferno2 [1871]-[1880]): off at once,
// three ticks in the air whatever the distance, from packet height 70 - the heal's ending at 128
// over Zuk, the blast's at 0 on the floor. The engine sends heights in quarters: 18 draws 72 to
// live's 70, 32 is 128 exactly.
const HEALER_FLIGHT_TICKS = 3;
const HEALER_FLIGHT_CYCLES = 90;
const HEALER_PROJECTILE_START_HEIGHT = 18;
const HEALER_PROJECTILE_END_HEIGHT = 32;
// The heal launches with the fireblast's cast sound at the healer's own tile ([1871], range 8).
const HEALER_CAST_SOUND_DELAY = 51;
// A blast lands as the meteor's own explosion on its tile (wild_falloff_meteor_blast, one for
// each of the recorded kill's 63 blasts) with the fireblast's hit sound beside it (range 8).
const HEALER_BLAST_GRAPHIC = 659;
const HEALER_SOUND_RADIUS = 8;
const ZUK_PROJECTILE = 1375;
// Live's fireball leaves the muzzle at packet height 390 and lands at 124 on a flat arc: the
// engine sends heights in quarters, so 98 draws 392 to live's 390 and 31 is 124 exactly.
const ZUK_PROJECTILE_START_HEIGHT = 98;
const ZUK_PROJECTILE_END_HEIGHT = 31;
// fireblast_cast_and_fire at the muzzle (range 15) and fireblast_hit at the impact tile (range 10),
// every attack; the hit's delay is the projectile's own travel.
const FIREBLAST_CAST_SOUND = 155;
const FIREBLAST_HIT_SOUND = 156;
const FIREBLAST_CAST_RADIUS = 15;
const FIREBLAST_HIT_RADIUS = 10;
const ZUK_MUZZLE = { x: 2271, y: 5367 };
// The healers' tzhaar_heal spotanim, carried 256 (quarter units) over Zuk.
const HEALER_GRAPHIC = 444;
const HEALER_GRAPHIC_HEIGHT = 256;
const ZUK_SPAWN_ANIM = 7563;
const ZUK_ATTACK_ANIM = 7566;
const GLYPH_BLOCK_ANIM = 7568;
const HEALER_SPAWN_ANIM = 2864;
const HEALER_ACT_ANIM = 2868;

function init(pluginApi, combat) {
  api = pluginApi;
  core = pluginApi.core;
  monsters = combat;
}

/**
 * Zuk's Jal-Nib-Rek is rolled once, by the run's own completion reward (Run.Inferno.js). The
 * dumped `tz_kal_zuk` table lists the same 1/100 pet, so NpcDrops must not roll it a second time.
 * This is a double-count guard only: the claim changes no drop rate.
 */
function claimZukDrops(claim) {
  if (claim.npcId === core.NpcIdentifiers.TZKAL_ZUK) claim.handled = true;
}

/** Wave 69 is called: the cutscene's first stage plays on this tick, the rest run from tend(). */
function begin(session) {
  session.zuk = {
    zuk: null,
    glyph: null,
    rocks: [],
    introAt: run.cycle(),
    introStep: 0,
    spawnAt: -1,
    started: false,
    healersSummoned: false,
    nextAttackAt: -1,
    deathAt: -1,
    setTimer: FIRST_SET_TICKS,
    timerDelayed: false,
    jadSummoned: false,
    healers: [],
    glyphWait: 0,
    glyphRested: false,
    hudHitpoints: -1,
    set: [],
  };
  playIntro(session, session.zuk, 0);
  session.zuk.introStep = 1;
}

const alive = (npc) => npc != null && npc.getHitpoints() > 0 && npc.isRegistered();

/** Runs the fight for a tick. True once Zuk is dead. */
function tend(session) {
  const state = session.zuk;
  const now = run.cycle();
  if (state.zuk && state.zuk.getHitpoints() <= 0) {
    // Live's death block - the health overlay closing, the duration line, the silence and the jingle
    // - lands on the tick Zuk's death animation is played, which tsps shows a tick after the hit that
    // kills him (inferno2: the last hit [2089], the animation and the block [2090]), and the exit is
    // five ticks after it. So the block waits for the animation's tick. The win itself does not: it is
    // his killing hit's, marked here, because the wave's blasts and the summoned Jad outlive him for
    // that tick and a death they land is still the run's win (runDeath).
    if (state.deathAt === -1) {
      session.zukDown = true;
      state.deathAt = now + 1;
      return false;
    }
    if (now < state.deathAt) return false;
    clearArena(session);
    return true;
  }
  // Zuk, the glyph and the healers never attack through the combat engine, so it would count
  // them out of combat and regenerate them (a tenth of their hitpoints a tick after 20 seconds).
  for (const npc of [state.zuk, state.glyph, ...state.healers]) npc?.getCombat().getLastAttack().reset();
  // The glyph starts west while the cutscene still plays - its first step lands on Zuk-spawn+9 -
  // so it reaches the west wall on Zuk's first attack. Everything about the safespots hangs on that.
  sweepGlyph(state);
  if (!state.started) {
    while (state.introStep < INTRO_STEP_TICKS.length && now >= state.introAt + INTRO_STEP_TICKS[state.introStep]) {
      playIntro(session, state, state.introStep++);
    }
    return false;
  }
  updateHud(session.player, state);
  summon(session, state);
  tendHealers(session, state);
  if (now >= state.nextAttackAt) {
    state.nextAttackAt = now + (state.healersSummoned ? ENRAGED_ATTACK_TICKS : ATTACK_TICKS);
    strike(session, state);
  }
  return false;
}

/**
 * One stage of the transition, at the offsets the recording shows. Every stage is sent to the run's
 * player, who is the only one in the arena.
 */
function playIntro(session, state, step) {
  const { player } = session;
  const sender = player.getPacketSender();
  if (step === 0) {
    // [1010]: the message box, the screen fading out, the music to silence, the player held still.
    player.getMovementQueue().setBlockMovement(true);
    state.hold = player.getMovementQueue().getBlockMovementGeneration();
    core.StatementDialogue.send(player, INTRO_MESSAGE, false);
    sender.sendVarbit(VARBIT_CHATMODAL_UNCLAMP, 1);
    state.unclamped = true;
    sender.sendVarbit(VARBIT_BUSY, 1);
    state.busy = sender.getBusyWrites();
    state.chat = sender.getSubInterfaceAt(entry.CHAT);
    stopSong(api, player, { fadeOutDelay: 0, fadeOutSpeed: SILENCE_SONG_FADE_OUT, fadeInDelay: 0, fadeInSpeed: 0 });
    entry.fade(player, true, FADE_OUT_CYCLES);
    state.fade = sender.getSubInterfaceAt(entry.OVERLAY_ATMOSPHERE_UID);
    return;
  }
  if (step === 1) {
    // [1012]: the teleport (facing north), the cutscene's varbits, the closed interfaces, the rumble.
    player.moveTo(run.tile(PLAYER_START));
    player.setPositionToFace?.(run.tile({ x: PLAYER_START.x, y: PLAYER_START.y + 1 }));
    sender.sendVarbit(VARBIT_FOV_CLAMP, 1);
    sender.sendVarbit(VARBIT_CUTSCENE_STATUS, 1);
    sender.sendVarbit(VARBIT_MINIMAP_STATE, 2);
    state.minimap = sender.getMinimapStateWrites();
    sender.sendVarbit(VARBIT_DRAW_DISTANCE_OVERRIDE, 1);
    if (state.chat && sender.getSubInterfaceAt(entry.CHAT) === state.chat) sender.closeInterface(state.chat.groupId);
    sender.sendSound(RUMBLING_SOUND, 0, 0);
    return;
  }
  if (step === 2) {
    // [1013]: the camera faces north toward Zuk, held until the cutscene ends.
    sender.sendCameraLookAt(CAMERA_LOOK_AT.x, CAMERA_LOOK_AT.y, CAMERA_LOOK_AT.height, CAMERA_RATE);
    sender.sendCameraMoveTo(CAMERA_POSITION.x, CAMERA_POSITION.y, CAMERA_POSITION.height, CAMERA_RATE);
    return;
  }
  if (step === 3) {
    // [1014]: the prison roof, Keh's line (held - live sends no continue button under it - with his
    // scared head and live's own <br>), Zuk and the glyph, the patched walls, the view back.
    sender.sendVarbit(VARBIT_PRISONROOF_HIDDEN, 1);
    if (!sender.getSubInterfaceAt(entry.CHAT) && player.getInterfaceId() !== core.Bank.MAIN_INTERFACE_ID) {
      run.sayHeld(player, run.TZHAAR_KET_KEH, run.KEH_INTRO_LINE, run.KEH_INTRO_SEQ, run.KEH_INTRO_NAME);
      state.chat = sender.getSubInterfaceAt(entry.CHAT);
    }
    spawnZuk(session);
    if (sender.getSubInterfaceAt(entry.OVERLAY_ATMOSPHERE_UID) === state.fade) {
      entry.fade(player, false, FADE_IN_CYCLES);
      state.fade = sender.getSubInterfaceAt(entry.OVERLAY_ATMOSPHERE_UID);
    }
    return;
  }
  if (step === 4) {
    // [1015]: both walls fall, each with its own animation, and the explosion.
    for (const rock of state.rocks) sender.sendObjectAnimation(rock.object, new core.Animation(rock.anim));
    sender.sendSound(EXPLOSION_SOUND, 0, 0);
    return;
  }
  if (step === 5) {
    // [1016]: the roar.
    sender.sendSound(ROAR_SOUND, 0, 0);
    return;
  }
  // [1022]: the cutscene off, the camera back to the player, the wave's message, the health overlay,
  // the player free.
  releaseIntro(player, state);
  player.sendMessage(`<col=${run.WAVE_MESSAGE_COLOUR}>Wave: ${session.wave}</col>`);
  openHud(player, state.zuk);
  state.hud = sender.getSubInterfaceAt(OVERLAY_HUD_UID);
  updateHud(player, state);
  // The rocks the walls dropped come to rest, each replacing itself on its own tile.
  for (const { id, x, y } of WALL_FALLEN) {
    core.ObjectManager.register(new core.GameObject(id, run.tile({ x, y }), 10, 3, session.area), true);
  }
  state.started = true;
  state.nextAttackAt = state.spawnAt + FIRST_ATTACK_AFTER_SPAWN_TICKS;
}

/** Zuk, his glyph, the patched walls and the two rocks about to fall. */
function spawnZuk(session) {
  const { Animation, GameObject, NpcIdentifiers: Npcs, ObjectManager } = core;
  const state = session.zuk;
  // As the map has it: 6x3 at rotation 3.
  ObjectManager.deregister(new GameObject(GLYPH_OBJECT, run.tile(GLYPH_SPAWN), 10, GLYPH_OBJECT_ROTATION, session.area), true);
  state.rocks = FALLING_ROCKS.map(({ id, x, y, anim }) => {
    const object = new GameObject(id, run.tile({ x, y }), 10, 3, session.area);
    ObjectManager.register(object, true);
    return { object, anim };
  });
  for (const { id, x, y, rotation } of WALL_PATCHES) {
    ObjectManager.register(new GameObject(id, run.tile({ x, y }), 10, rotation, session.area), true);
  }
  const zuk = run.spawn(session, Npcs.TZKAL_ZUK, ZUK_SPAWN);
  const glyph = run.spawn(session, Npcs.COL_00FFFF_ANCESTRAL_GLYPH_COL, GLYPH_SPAWN, { wave: false });
  zuk?.performAnimation(new Animation(ZUK_SPAWN_ANIM));
  zuk?.setHealthBar(ZUK_HEALTH_BAR);
  glyph?.setHitpoints(GLYPH_HITPOINTS);
  // The glyph moves over the pit before Zuk, which the map blocks: it walks straight, as OSRS's
  // collision-free walk steps, and only where this plugin sends it.
  glyph?.setScriptedMovement(true);
  glyph?.setFlag("movement:ignore-clipping");
  // This plugin drives all three. A hit would otherwise have them retaliate through the combat
  // engine, which stops the glyph's sweep and plays its attack animation (Zuk's death).
  for (const npc of [zuk, glyph]) npc?.setFlag("combat:no-retaliate");
  if (glyph) walkGlyph(glyph, GLYPH_REST);
  // Live's glyph rests at the centre before its first sweep, and the music returns four ticks
  // after Zuk appears (Run.Inferno.js sends the track itself).
  state.glyphWait = GLYPH_CENTRE_REST_TICKS;
  session.songAt = run.cycle() + SONG_AFTER_SPAWN_TICKS;
  state.zuk = zuk;
  state.glyph = glyph;
  state.spawnAt = run.cycle();
}

function openHud(player, zuk) {
  const sender = player.getPacketSender();
  sender.sendVarbit(VARBIT_HUD_MAX, zuk.getDefinition().getHitpoints());
  sender.sendSubInterface(OVERLAY_HUD_UID, HUD, 1);
}

function updateHud(player, state) {
  const hitpoints = Math.max(0, state.zuk.getHitpoints());
  if (hitpoints === state.hudHitpoints) return;
  state.hudHitpoints = hitpoints;
  player.getPacketSender().sendVarbit(VARBIT_HUD_HITPOINTS, hitpoints);
}

/** A death or an exit can end the transition before its last scheduled step. */
function releaseIntro(player, state) {
  const queue = player.getMovementQueue(), sender = player.getPacketSender();
  if (queue.getBlockMovementGeneration() === state.hold) queue.setBlockMovement(false);
  if (state.busy === sender.getBusyWrites()) sender.sendVarbit(VARBIT_BUSY, 0);
  if (state.fade && sender.getSubInterfaceAt(entry.OVERLAY_ATMOSPHERE_UID) === state.fade) sender.closeSubInterface(entry.OVERLAY_ATMOSPHERE_UID);
  const chat = sender.getSubInterfaceAt(entry.CHAT);
  // The setting outlasts the cutscene's boxes; a menu opened since has it for its own.
  if (state.unclamped && !UNCLAMPED_CHATS.has(chat?.groupId)) sender.sendVarbit(VARBIT_CHATMODAL_UNCLAMP, 0);
  state.unclamped = false;
  if (chat && chat === state.chat) sender.closeInterface(chat.groupId);
  sender.sendCameraUnlock(false);
  sender.sendCameraReset();
  sender.sendVarbit(VARBIT_FOV_CLAMP, 0);
  sender.sendVarbit(VARBIT_CUTSCENE_STATUS, 0);
  if (state.minimap !== undefined && state.minimap === sender.getMinimapStateWrites()) sender.sendVarbit(VARBIT_MINIMAP_STATE, 0);
  sender.sendVarbit(VARBIT_DRAW_DISTANCE_OVERRIDE, 0);
}

function closeHud(player, state) {
  if (!state.started) releaseIntro(player, state);
  const sender = player.getPacketSender();
  if (state.hud && sender.getSubInterfaceAt(OVERLAY_HUD_UID) === state.hud) sender.closeSubInterface(OVERLAY_HUD_UID);
}

// The glyph rests a moment at each wall, then crosses to the other one.
function sweepGlyph(state) {
  const { glyph } = state;
  if (!alive(glyph) || glyph.getMovementQueue().size() > 0) return;
  if (state.glyphWait > 0) {
    state.glyphWait--;
    return;
  }
  const at = glyph.getLocation();
  const end = [GLYPH_WEST, GLYPH_EAST].find((wall) => at.getX() === wall.x && at.getY() === wall.y);
  if (end && !state.glyphRested) {
    state.glyphRested = true;
    state.glyphWait = GLYPH_END_PAUSE_TICKS;
    return;
  }
  state.glyphRested = false;
  // Live's glyph always starts west (inferno2 [1023]) and then only ever turns at a wall, which
  // with the 60-tick period keeps Zuk's attacks on the six anchors - the default covers the
  // centre it starts from, where the old coin flip sent it east and the phase lock with it.
  const destination = end === GLYPH_WEST ? GLYPH_EAST : GLYPH_WEST;
  walkGlyph(glyph, destination);
}

function walkGlyph(glyph, { x, y }) {
  const movement = glyph.getMovementQueue();
  movement.reset();
  movement.addSteps(run.tile({ x, y }));
}

// The cover is the Wiki's "5x3 section": five wide - the glyph's three tiles plus one either side
// of its middle, the anchor's east tile - over the three rows south of it (Inferno/Strategies;
// the InfernoTrainer's band, [shield.x, shield.x+5) on rows 5356-5358, maps onto exactly this).
function shielded(player, glyph) {
  if (!alive(glyph)) return false;
  const at = player.getLocation();
  if (at.getY() < SHIELD_ROWS.minY || at.getY() > SHIELD_ROWS.maxY) return false;
  const middle = glyph.getLocation().getX() + Math.floor(GLYPH_SIZE / 2);
  return Math.abs(at.getX() - middle) <= SHIELD_REACH;
}

function strike(session, state) {
  const { Animation, HitDamage, HitMask, Projectile } = core;
  const { zuk, glyph } = state;
  const { player } = session;
  const sender = player.getPacketSender();
  zuk.performAnimation(new Animation(ZUK_ATTACK_ANIM));
  sender.sendAreaSound(FIREBLAST_CAST_SOUND, ZUK_MUZZLE.x, ZUK_MUZZLE.y, 0, 1, 0, FIREBLAST_CAST_RADIUS);
  // The shot is decided as it is fired, never when it lands: behind the glyph, the fireball is
  // re-aimed at the shield (live locks the projectile onto the glyph NPC itself) and nothing the
  // player does in flight changes the outcome - the player who steps out from behind the shield
  // with the fireball in the air is not hit, and the one who dives behind it too late still is.
  // The glyph's cover is the whole of the decision: every one of the recorded fight's 116 shots
  // fired with the player covered was eaten by the shield, and Zuk never rolled damage once.
  const blocked = alive(glyph) && shielded(player, glyph);
  const target = blocked ? glyph : player;
  // The flight is always the player's own distance, even when the glyph takes it: live fires at
  // starttime 50 and lands 10 cycles a tile of the muzzle-to-player gap plus 16, on a flat arc
  // (angle 0) from height 390 to 124 - the delay the glyph's block animation and the impact
  // sound ride on too.
  const at = player.getLocation();
  const cycles = 16 + 10 * Math.max(Math.abs(ZUK_MUZZLE.x - at.getX()), Math.abs(ZUK_MUZZLE.y - at.getY()));
  const impact = target.getLocation();
  Projectile.createProjectile(zuk, target, ZUK_PROJECTILE, 50, cycles, ZUK_PROJECTILE_START_HEIGHT, ZUK_PROJECTILE_END_HEIGHT)
    .withAngle(0).sendProjectile();
  // Behind the glyph the fireball is eaten by the shield: its block animation goes out with the
  // cast, the flight as its delay (live: 7568, delay 16 + 10 a tile), so it plays as the shot lands.
  if (blocked) glyph.performAnimation(new Animation(GLYPH_BLOCK_ANIM, cycles));
  // The impact sound is sent with the projectile's travel as its delay, as live does.
  sender.sendAreaSound(FIREBLAST_HIT_SOUND, impact.getX(), impact.getY(), 0, 1, cycles, FIREBLAST_HIT_RADIUS);
  monsters.later(zuk, Math.ceil(cycles / 30), () => {
    // Wiki (Ancestral Glyph): it "can sustain TzKal-Zuk's attacks indefinitely"; its 600
    // hitpoints are only worn down by the Jal-Xil, Jal-Zek and JalTok-Jad he summons. The shot
    // behind it needs nothing here: the block animation already rode out with the cast.
    if (blocked) return;
    if (player.getHitpoints() <= 0 || run.sessionOf(player) !== session) return;
    const damage = core.Misc.randomInclusive(0, ZUK_PROJECTILE_MAX);
    player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE).markAttack()]);
  });
}

function summon(session, state) {
  const Npcs = core.NpcIdentifiers;
  const { zuk } = state;
  const hitpoints = zuk.getHitpoints();
  if (!state.timerDelayed && hitpoints <= TIMER_HOLD.max) {
    state.timerDelayed = true;
    state.setTimer += SET_DELAY_AT_600_TICKS;
  }
  const held = hitpoints >= TIMER_HOLD.min && hitpoints <= TIMER_HOLD.max;
  if (!held && state.setTimer > 0) state.setTimer--;
  if (state.setTimer === 0) {
    state.setTimer = NEXT_SET_TICKS;
    // No second set while any of the last one is still up: the timer just starts again.
    if (!state.set.some(alive)) {
      state.set = [
        summonFighter(session, state, Npcs.JAL_XIL_2, RANGER_SPAWN),
        summonFighter(session, state, Npcs.JAL_ZEK_2, MAGER_SPAWN),
      ];
    }
  }
  if (!state.jadSummoned && hitpoints <= JAD_AT) {
    state.jadSummoned = true;
    const jad = summonFighter(session, state, Npcs.JALTOK_JAD_2, JAD_SPAWN);
    if (jad) run.addJad(session, jad, SUMMONS_ATTACK_DELAY, JAD_HEALER_SPOTS.length, JAD_HEALER_SPOTS);
  } else if (!state.healersSummoned && hitpoints <= HEALERS_AT) {
    state.healersSummoned = true;
    // Live sends this with the healers' appearance (inferno2 [1867], the tick the four spawn).
    session.player.sendMessage("TzKal-Zuk has become enraged and is fighting for his life.");
    const now = run.cycle();
    for (const at of ZUK_HEALER_SPOTS) {
      const healer = run.spawn(session, Npcs.JAL_MEJJAK, at, { wave: false });
      if (!healer) continue;
      // Hit, a healer turns on the player through provoke, not the combat engine. They arrive
      // facing Zuk, healing him (tendHealers holds that facing every tick until they turn).
      healer.setFlag("combat:no-retaliate");
      healer.faceTile?.(core.Projectile.centreOf(zuk));
      healer.performAnimation(new core.Animation(HEALER_SPAWN_ANIM));
      healer.__infernoNextAct = now + HEALER_RISE_TICKS;
      state.healers.push(healer);
    }
  }
}

// Summoned fighters go for the glyph first, and for the player once it falls or they are hit.
function summonFighter(session, state, id, at) {
  const target = alive(state.glyph) ? state.glyph : session.player;
  const npc = run.spawn(session, id, at, { target });
  npc?.getCombat().setAttackDelay(SUMMONS_ATTACK_DELAY);
  return npc;
}

// Jal-MejJak heal Zuk until the player hits them, then rain fire in front of themselves instead.
function tendHealers(session, state) {
  const { Projectile, HitDamage, HitMask, Graphic, Task, TaskManager } = core;
  const { zuk } = state;
  const { player } = session;
  const sender = player.getPacketSender();
  const now = run.cycle();
  state.healers = state.healers.filter(alive);
  for (const healer of state.healers) {
    // Live: the healers face Zuk while they heal him, and the player once provoked, without
    // turning away between their acts. The engine lets an NPC interaction go again once its
    // target is more than two tiles off (the healers stand well back from both), so the facing
    // is re-aimed every tick instead: a tile facing rides every update block.
    healer.faceTile?.(healer.__infernoAngry ? player.getLocation() : Projectile.centreOf(zuk));
    if (now < healer.__infernoNextAct) continue;
    healer.__infernoNextAct = now + HEALER_ACT_TICKS;
    healer.performAnimation(new core.Animation(HEALER_ACT_ANIM));
    if (!healer.__infernoAngry) {
      // Live's heal leaves at once, flies a flat three ticks whatever the distance, and carries
      // the fireblast's cast sound at the healer's own tile (inferno2 [1871]).
      Projectile.createProjectile(healer, zuk, HEALER_PROJECTILE, 0, HEALER_FLIGHT_CYCLES, HEALER_PROJECTILE_START_HEIGHT, HEALER_PROJECTILE_END_HEIGHT).sendProjectile();
      sender.sendAreaSound(FIREBLAST_CAST_SOUND, healer.getLocation().getX(), healer.getLocation().getY(), 0, 1, HEALER_CAST_SOUND_DELAY, HEALER_SOUND_RADIUS);
      // The heal's tzhaar_heal spotanim lands on Zuk, not on the healer (9 in the recorded kill).
      zuk.performGraphic(Graphic.atHeight(HEALER_GRAPHIC, HEALER_GRAPHIC_HEIGHT));
      monsters.later(healer, HEALER_FLIGHT_TICKS, () => {
        if (zuk.getHitpoints() > 0) zuk.heal(core.Misc.randomInclusive(HEALER_HEAL.min, HEALER_HEAL.max));
      });
      continue;
    }
    for (const spot of blastSpots(healer)) {
      new Projectile(Projectile.centreOf(healer), spot, null, HEALER_PROJECTILE, 0, HEALER_FLIGHT_CYCLES, HEALER_PROJECTILE_START_HEIGHT, 0, session.area)
        .sendProjectile();
      // The blast lands whatever becomes of the healer in flight (inferno2 [1919]-[1922]: its last
      // volley exploded three ticks past its death), so it rides a task of its own - the meteor's
      // explosion on the tile with the fireblast's hit sound, then the burn if the player is in it.
      TaskManager.submit(new (class extends Task {
        execute() {
          this.stop();
          if (run.sessionOf(player) !== session) return;
          sender.sendGraphic(new Graphic(HEALER_BLAST_GRAPHIC), spot);
          sender.sendAreaSound(FIREBLAST_HIT_SOUND, spot.getX(), spot.getY(), 0, 1, 0, HEALER_SOUND_RADIUS);
          if (player.getHitpoints() <= 0 || !player.getLocation().isWithinDistance(spot, 1)) return;
          const damage = core.Misc.randomInclusive(HEALER_BLAST.min, HEALER_BLAST.max);
          player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED).markAttack()]);
        }
      })(HEALER_FLIGHT_TICKS, healer, false));
    }
  }
}

/** Three tiles in the band in front of the healer its fire lands in. */
function blastSpots(healer) {
  const at = healer.getLocation();
  const spots = [];
  for (let attempt = 0; attempt < 20 && spots.length < HEALER_BLASTS; attempt++) {
    const spot = at.transform(
      core.Misc.randomInclusive(-HEALER_BLAST_SPREAD, HEALER_BLAST_SPREAD),
      -core.Misc.randomInclusive(HEALER_BLAST_MIN_DISTANCE, HEALER_BLAST_MAX_DISTANCE),
    );
    if (!spots.some((other) => other.equals(spot))) spots.push(spot);
  }
  // A roll that keeps landing on one tile still has to make up the rest: one tile along the row.
  for (let offset = 1; spots.length < HEALER_BLASTS; offset++) {
    spots.push(at.transform(offset, -HEALER_BLAST_MIN_DISTANCE));
  }
  return spots;
}

/**
 * A hit from the player draws a healer's fire, or turns a summoned fighter off the glyph. The healers
 * turn to their attacker as they turn angry - and the player's attack on them stops with the turn, as
 * live plays it, so they have to be clicked again.
 */
function provoke({ attacker, target }) {
  if (!attacker?.isPlayer?.() || !target?.isNpc?.() || !target.__infernoRun?.zuk) return;
  if (target.getId() === core.NpcIdentifiers.JAL_MEJJAK) {
    if (target.__infernoAngry) return;
    // The turn itself is tendHealers' facing, re-aimed at the player from the next tick.
    target.__infernoAngry = true;
    if (attacker.getCombat().getTarget() === target) attacker.getCombat().clearInteraction();
  } else if (target.getCombat().getTarget() === target.__infernoRun.zuk.glyph) {
    target.getCombat().attack(attacker);
  }
}

/**
 * Everything but Zuk and his glyph goes on the death tick. Live takes the two together, five ticks
 * later at the exit ([2095]): the shield stays over the pit while he falls.
 */
function clearArena(session) {
  const state = session.zuk;
  for (const npc of [...session.npcs, ...state.healers]) {
    if (npc && npc !== state.zuk && npc !== state.glyph) api.removeNpc(npc);
  }
  for (const { healers } of session.jads) healers.forEach((healer) => api.removeNpc(healer));
  session.npcs.clear();
  session.jads = [];
  state.healers = [];
}

/** Playable encounter IDs, read without starting a run or rolling rewards. */
function describeEncounters({ npcIds }) {
  const N = core.NpcIdentifiers;
  for (const id of [N.TZKAL_ZUK, N.JAL_XIL_2, N.JAL_ZEK_2, N.JALTOK_JAD_2, N.JAL_MEJJAK]) npcIds.add(id);
}

/**
 * The fight as a player who has seen it knows it, for the bots' facts: when his blows fall and what they do, where the glyph goes and what it covers, and
 * the fire his healers drop. Ticks: `first` and `setsOff` from his appearing, `rests` from the glyph's reaching a wall.
 */
const FACTS = Object.freeze({
  animation: ZUK_ATTACK_ANIM, hits: ZUK_PROJECTILE_MAX, first: FIRST_ATTACK_AFTER_SPAWN_TICKS, every: ATTACK_TICKS, enraged: { every: ENRAGED_ATTACK_TICKS },
  shield: {
    size: GLYPH_SIZE, reach: SHIELD_REACH, rows: [SHIELD_ROWS.minY, SHIELD_ROWS.maxY], walls: [GLYPH_WEST.x, GLYPH_EAST.x],
    setsOff: 9, rests: GLYPH_END_PAUSE_TICKS + 2,
  },
  // What he calls: a first time so long after he appears, then again and again, later by `late.by` once he is down to `late.below` and not while he is above `late.until`.
  sets: { first: FIRST_SET_TICKS + INTRO_BEFORE_TIMER_TICKS, every: NEXT_SET_TICKS, late: { below: TIMER_HOLD.max, until: TIMER_HOLD.min, by: SET_DELAY_AT_600_TICKS } },
  rages: HEALERS_AT,
  fire: { projectile: HEALER_PROJECTILE, landsAfter: HEALER_FLIGHT_TICKS, area: 1, hits: HEALER_BLAST.max },
});

module.exports = { FACTS, init, begin, tend, provoke, closeHud, claimZukDrops, describeEncounters };
