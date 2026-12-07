/**
 * Sins of the Father, Slepe: Carl's barrel cutscene, the follow through a private copy of the
 * town, the eavesdrop in the sanctuary dungeon, the Kroy fight, his lab tables and the way out.
 * All timings and tiles are from RSProx captures 102, 1637, local 100913, 101499 and 1140 (ticks
 * count from the Continue or click before them); the cutscenes are Scene.SinsOfTheFather.js.
 *
 * One cutscene, "carl", carries the player from the barrel to the lab's gate: the street copy
 * (scene and follow), then the lab copy (eavesdrop, fight, tables). Out of it (logout, death, a
 * talk shut early) the quest is picked up again at the barrel (stage 8-12), or on the church
 * stairs once Carl has been followed to the church.
 */
const STAGE = require("./Stages.SinsOfTheFather");
const { startDialogue } = require("../QuestRuntime");

const SCENE_NAME = "carl";
const BARREL_EXIT = [3750, 3291, 0];
const CHURCH_EXIT = [3728, 3302, 0]; // above the dungeon, where the lab's gate leads
const STREET = { instance: { sourceChunk: [458, 408], size: 13 }, bounds: [[3664, 3767, 3264, 3367, 0]] };
const LAB = { instance: { sourceChunk: [460, 1212], size: 13 }, bounds: [[3680, 3783, 9696, 9799, 1]] };

const CARL_SCENE_ID = 9557; // myq5_carl_cutscene
const CARL_FOLLOW_ID = 9558; // myq5_carl_follow
const CARL_TALK_ID = 9767; // the world multinpc's Talk-to child
const KROY_SCENE_ID = 9559;
const KROY_FIGHT_ID = 9560;
const DAMIEN_SCENE_ID = 9561;
const VANSTROM_SCENE_ID = 9566;
const PUB_PATRON_IDS = [9764, 9765, 9766];
const SPEAKERS = {
  Carl: CARL_SCENE_ID, Kroy: KROY_SCENE_ID, "Damien Leucurte": DAMIEN_SCENE_ID, "Vanstrom Klause": VANSTROM_SCENE_ID,
};

const BARREL_NOOP_ID = 37979;
const LAB_LEAVE_GATE_ID = 37993; // "Gate" (Leave)
const CRYPT_STAIRS_ID = 32637;
const WALL_LOC = 0;
const MESSAGEBOX = 229;
const PUB_DOOR = [3750, 3292, 0];
const LAB_GATE = [3728, 9752, 1]; // between the stairs and Kroy's room
const INNER_GATE = [3728, 9766, 1]; // Damien and Vanstrom come through it
const LAB_TABLES = [[3729, 9760, 1], [3725, 9759, 1]]; // cache multilocs 39516 and 39517

const SONG_CONSPIRACY = 561;
const SONG_BAIT = 563;
const SONG_LEAVING = 557;
const SOUND_PUB_DOOR_OPEN = 44;
const SOUND_PUB_DOOR_SHUT = 43;
const SOUND_GATE_OPEN = 71;
const SOUND_GATE_SHUT = 70;
const SEQ_LOOK_AROUND = 857;
const SEQ_VANSTROM_LEAVES = 8733;
const SEQ_LADDER = 828;
const SEQ_SMASH_TABLE = 422;

const EAVESDROP = "plague-s-end-eavesdropping-on-carl";
const BARREL_LINE = /all out of Bloody Bracer again/i;
const VANSTROM_STEPS_UP = /^I will do no such thing\./;
const BRACER_BOUGHT = "Thanks, Carl.";
const BRACER_PRICE = 99;

// The transcript's lines, written here because the failure plays them over a fade of its own.
const CAUGHT_SHOUT = "Hey! I see you there!";
const CAUGHT_MESSAGE = "You failed to stay hidden from Carl.";
const TOO_FAR_MESSAGE = "You failed to stay close enough to Carl.";

/** Source `[x, y, z]` a copy of the street has beside Carl: [npcId, tile, angle]. */
const STREET_CAST = [
  [9508, [3736, 3314, 0], 0], [8287, [3740, 3314, 0], 1024], [9771, [3739, 3317, 0], 0], [9490, [3736, 3316, 0], 1536],
  [9769, [3738, 3305, 0], 0], [9770, [3738, 3309, 0], 0], [8288, [3735, 3311, 0], 1536],
  [9618, [3729, 3302, 0], 0], [9618, [3727, 3304, 0], 0], // rats
  ...[[3732, 3291], [3726, 3289], [3737, 3280], [3745, 3285], [3763, 3337], [3750, 3354]]
    .map(([x, y]) => [3483, [x, y, 0], 0]), // will o' the wisps
  // The queue outside the church.
  [9772, [3712, 3315, 0], 0], [9794, [3712, 3312, 0], 0], [9796, [3707, 3313, 0], 0], [9798, [3706, 3312, 0], 0],
  [9799, [3710, 3313, 0], 0], [9777, [3709, 3315, 0], 512], [9782, [3709, 3312, 0], 0], [9783, [3705, 3314, 0], 0],
  [9785, [3709, 3313, 0], 0], [9797, [3709, 3309, 0], 0], [9793, [3706, 3309, 0], 0], [9795, [3710, 3310, 0], 0],
  [9784, [3708, 3311, 0], 0],
];
const PATRON_TILES = [[3747, 3299, 0], [3749, 3299, 0], [3750, 3300, 0]];

const FACINGS = { 0: [0, -1], 512: [-1, 0], 1024: [0, 1], 1536: [1, 0] };
const facing = ([x, y], angle) => [x + FACINGS[angle][0], y + FACINGS[angle][1]];

/** A walk written as its corners: every tile from one to the next, the first left out. */
function path(...corners) {
  const tiles = [];
  for (let i = 1; i < corners.length; i++) {
    let [x, y] = corners[i - 1];
    const [toX, toY] = corners[i];
    while (x !== toX || y !== toY) {
      x += Math.sign(toX - x);
      y += Math.sign(toY - y);
      tiles.push([x, y, corners[i][2]]);
    }
  }
  return tiles;
}

/**
 * NPC 9558's walk (capture 1637 ticks 1164-1504, and its end at 1140 tick 18075), a tile a tick
 * from his spawn; at a `LOOK` tile he stops and looks back.
 */
const LOOK = true;
const CARL_ROUTE = [
  [3748, 3310], [3748, 3311], [3748, 3312], [3748, 3313], [3748, 3314], [3748, 3315], [3748, 3316], [3748, 3317],
  [3748, 3318, LOOK], [3748, 3319], [3747, 3320], [3747, 3321], [3747, 3322], [3746, 3323], [3746, 3324],
  [3745, 3325], [3744, 3326], [3743, 3327], [3742, 3328], [3741, 3328], [3740, 3328], [3739, 3328], [3738, 3328],
  [3737, 3328], [3736, 3328], [3735, 3328], [3734, 3328, LOOK], [3733, 3328], [3732, 3327], [3731, 3326],
  [3730, 3326], [3729, 3325], [3728, 3325], [3727, 3324], [3726, 3324], [3725, 3324], [3724, 3324], [3723, 3324],
  [3722, 3324], [3721, 3325], [3720, 3326], [3719, 3327], [3718, 3327], [3717, 3328], [3716, 3328], [3715, 3328],
  [3714, 3328, LOOK], [3713, 3328], [3712, 3328], [3711, 3328], [3710, 3327], [3709, 3326], [3708, 3325],
  [3707, 3324], [3706, 3324], [3705, 3324], [3704, 3324], [3703, 3323], [3702, 3322], [3702, 3321], [3702, 3320],
  [3702, 3319, LOOK], [3702, 3318], [3703, 3317], [3703, 3316], [3703, 3315], [3703, 3314], [3703, 3313],
  [3703, 3312], [3704, 3311], [3705, 3311], [3706, 3311], [3707, 3311], [3708, 3311], [3709, 3311], [3710, 3312],
  [3711, 3313], [3712, 3313], [3713, 3313], [3714, 3313], [3715, 3314], [3716, 3315], [3717, 3316], [3718, 3317],
  [3719, 3317], [3720, 3317], [3721, 3317], [3722, 3317, LOOK], [3723, 3317], [3724, 3317], [3725, 3317],
  [3726, 3317], [3727, 3317], [3728, 3317], [3729, 3317], [3730, 3317], [3731, 3316], [3732, 3315], [3732, 3314],
  [3732, 3313], [3733, 3312], [3733, 3311], [3733, 3310], [3733, 3309], [3732, 3308], [3731, 3308], [3730, 3308],
  [3729, 3308], [3728, 3307], [3728, 3306], [3728, 3305], [3728, 3304], [3728, 3303], [3728, 3302],
].map(([x, y, look]) => Object.freeze({ x, y, lookBack: look === LOOK }));

const LOOK_BACK_TICKS = 15; // from arriving to the next step
const LOOK_AROUND_AT = 3;
const TURN_AT = 7; // only from here can he see
const FAIL_DISTANCE = 14;
const VIEW_RANGE = 10;
const STUCK_TICKS = 8;

// Kroy (Wiki: Kroy; capture 1140 ticks 18240-18319).
const KROY_MAX_HIT = 15;
const KROY_ATTACK_SPEED = 4;
const KROY_CAST_RANGE = 8;
const SEQ_KROY_MAGIC = 711;
const SEQ_KROY_MELEE = 1264;
const SEQ_KROY_THROW = 385;
const PROJECTILE_KROY_SPELL = 1784;
const PROJECTILE_KROY_VIAL = 58;
const GFX_KROY_SPELL_HIT = 1785;
const GFX_KROY_VIAL = 1755;
const SOUND_KROY_CAST = 155;
const SOUND_KROY_SPELL_HIT = 163;
const SOUND_KROY_VIAL = 2708;
const SOUND_WEAKENED = 2589;
/** The first vial is his 9th attack and every 10th after (ticks 18272 and 18312). */
const VIAL_FIRST = 9;
const VIAL_EVERY = 10;
const WEAKENED_TICKS = 22;
/** Ours: live's "weakens you" drains no stat and no capture shows how much damage it costs. */
const WEAKENED_DAMAGE_QUARTERS = 3;
const WEAKENED_MESSAGE = "<col=ff3045>The strange potion weakens you!</col>";
const WORN_OFF_MESSAGE = "<col=229628>You feel the effects of the potion wear off.</col>";

module.exports = function createSinsSlepe(api, { cutscenes, stageOf, advance, play, hasBit, setBit, syncVisuals,
  trailBit, tableBits }) {
  const {
    ActionDialogue, Animation, ChatType, CombatMethod, CombatType, DialogueChainBuilder, Graphic, ItemIdentifiers,
    Location, Misc, ObjectManager, PendingHit, PrayerHandler, Projectile, RegionManager, StatementDialogue,
    TaskManager, CountdownTask,
  } = api.core;
  const Scenes = cutscenes.Scenes;
  const kroys = new WeakMap(); // npc -> { attacks, style, weakened }
  const BRACER_ID = ItemIdentifiers.BLOODY_BRACER;
  const COINS_ID = ItemIdentifiers.COINS;

  const sceneOf = (player) => cutscenes.get(player, SCENE_NAME);
  const begin = (player, exit) => cutscenes.start(player, { name: SCENE_NAME, exit, speakers: SPEAKERS });
  const sound = (player, id, delay = 0) => player.getPacketSender().sendSound(id, 255, delay);
  const song = (player, id) => player.getPacketSender().sendSong(id);
  const animate = (mobile, id, delay = 0) => mobile.performAnimation(new Animation(id, delay));
  const holdStill = (player) => player.getMovementQueue().reset().setBlockMovement(true);

  /** A tick of the player's own, outliving the cutscene (dropped when they log out). */
  function later(player, ticks, fn) {
    TaskManager.submit(new CountdownTask(player, ticks, () => {
      if (player.isRegistered?.() !== false) fn();
    }));
  }

  function closeBox(player) {
    player.getDialogueManager().reset();
    player.getPacketSender().closeInterface(MESSAGEBOX);
  }

  // ---------------------------------------------------------------------------
  // The copies
  // ---------------------------------------------------------------------------

  /** Opens the street or lab copy at `at`; a second time in the same one is a second rebuild. */
  function openCopy(cut, map, at) {
    if (cut.scene && cut.data.map === map) cut.open({ instance: map.instance, at });
    else {
      cut.open({ instance: map.instance, bounds: map.bounds, at, rules: {
        process: (mobile) => { if (mobile === cut.player) tickFollow(cut); },
        canTeleport: () => (cut.released ? null : false),
      } });
    }
    cut.data.map = map;
    cut.data.doors = new Map();
    cut.data.actors = {};
  }

  /** Takes a copied door out of the way of the scripted walkers. */
  function openDoor(cut, tile) {
    const door = cut.scene?.area?.getTemplateObject?.(cut.tile(tile), WALL_LOC) ?? cut.data.doors.get(tile.join())?.object;
    if (!door) return;
    ObjectManager.deregister(door, true);
    cut.data.doors.set(tile.join(), { id: door.getId(), face: door.getFace() });
  }

  /** Puts it back, or `id` in its place. */
  function shutDoor(cut, tile, id) {
    const door = cut.data.doors.get(tile.join());
    if (!door) return;
    const object = cut.loc({ id: id ?? door.id, x: tile[0], y: tile[1], z: tile[2], type: WALL_LOC, face: door.face });
    cut.data.doors.set(tile.join(), { ...door, object });
  }

  /** The lab's gate becomes the way out (Gate, Leave). */
  function leaveGate(cut) {
    openDoor(cut, LAB_GATE);
    shutDoor(cut, LAB_GATE, LAB_LEAVE_GATE_ID);
  }

  const walk = (cut, npc, tiles) => {
    if (npc) cut.walk(npc, ...tiles);
  };
  /** Walks (never runs) the held player; the caller holds them again. */
  const stroll = (cut, tile) => cut.player.getMovementQueue().reset().setBlockMovement(false)
    .requestWalk(cut.tile(tile), false);

  // ---------------------------------------------------------------------------
  // The barrel
  // ---------------------------------------------------------------------------

  /** Inspect: the investigation at stages 8 and 10; once he has been followed (12), straight back to it. */
  function handleBarrel(event) {
    const { player } = event;
    const stage = stageOf(player);
    if (stage < STAGE.CARL_ASKED || stage >= STAGE.CARL_DONE) return false;
    event.handled = true;
    if (stage < STAGE.FOLLOWING) play(player, CARL_TALK_ID, "plague-s-end-barrel-investigation");
    else if (!sceneOf(player)) retryFollow(player);
    return true;
  }

  /** "Carl exits the Rat & Bat and checks the barrel." (1140 tick 17691). */
  function barrelScene(event) {
    const { player } = event;
    const cut = begin(player, BARREL_EXIT);
    cut.beat(event, 15, () => {
      holdStill(player);
      cut.blackout();
      cut.later(2, () => cut.state(true, { song: SONG_CONSPIRACY }));
      cut.later(3, () => {
        openCopy(cut, STREET, [3759, 3307, 0]);
        PATRON_TILES.forEach((tile, i) => cut.actor(PUB_PATRON_IDS[i], tile, facing(tile, 0), { wanderRadius: 1 }));
        cut.data.actors.carl = cut.actor(CARL_SCENE_ID, [3750, 3296, 0], [3750, 3295]);
        cut.loc({ id: BARREL_NOOP_ID, x: 3749, y: 3291, z: 0 });
      });
      cut.later(4, () => cut.camera([3758, 3289, 710], [3749, 3292, 160]));
      cut.later(5, () => cut.fadeIn());
      cut.later(7, () => walk(cut, cut.data.actors.carl, path([3750, 3296, 0], [3750, 3291, 0])));
      cut.later(8, () => openDoor(cut, PUB_DOOR));
      cut.later(9, () => sound(player, SOUND_PUB_DOOR_OPEN));
      cut.later(13, () => {
        shutDoor(cut, PUB_DOOR);
        sound(player, SOUND_PUB_DOOR_SHUT);
      });
      cut.later(15, () => {
        if (cut.data.actors.carl) animate(cut.data.actors.carl, SEQ_LOOK_AROUND);
      });
      cut.watch(() => cut.leave({ to: BARREL_EXIT }));
    });
  }

  /** After "Huh. Looks like we're all out...": Carl sets off before the player speaks (26 ticks). */
  function barrelLine(event, cut) {
    event.pauseTicks = 26;
    event.after = () => {
      const carl = cut.data.actors.carl;
      cut.later(1, () => cut.box());
      walk(cut, carl, path([3750, 3291, 0], [3752, 3291, 0], [3752, 3295, 0], [3753, 3295, 0], [3753, 3306, 0],
        [3752, 3307, 0], [3750, 3307, 0], [3748, 3309, 0], [3748, 3317, 0]));
      cut.later(9, () => cut.camera([3756, 3297, 700], [3751, 3306, 150]));
      cut.later(18, () => cut.walkPlayer([3755, 3307, 0], 4));
      cut.later(25, () => cut.camera([3747, 3307, 600], [3756, 3307, 50]));
    };
  }

  // ---------------------------------------------------------------------------
  // The follow
  // ---------------------------------------------------------------------------

  /** The street's second copy: the player behind the pub and Carl walking off at once. */
  function startFollow(cut) {
    openCopy(cut, STREET, [3754, 3307, 0]);
    for (const [id, tile, angle] of STREET_CAST) cut.actor(id, tile, facing(tile, angle));
    PATRON_TILES.forEach((tile, i) => cut.actor(PUB_PATRON_IDS[i], tile, facing(tile, 0), { wanderRadius: 1 }));
    const { x, y } = CARL_ROUTE[0];
    const npc = cut.actor(CARL_FOLLOW_ID, [x, y, 0], [x, y + 1]);
    cut.data.actors.carl = npc;
    if (npc) cut.data.follow = { npc, index: 0, grace: 2, looking: -1, stuck: 0, last: null };
  }

  /** "The player begins following Carl." (1140 tick 17737). */
  function followScene(event) {
    const { player } = event;
    const cut = sceneOf(player) ?? begin(player, BARREL_EXIT);
    cut.beat(event, 5, () => {
      holdStill(player);
      cut.blackout();
      cut.later(2, () => {
        cut.state(false);
        Scenes.controls(player, true);
        player.getPacketSender().sendCameraReset();
      });
      cut.later(3, () => {
        song(player, SONG_CONSPIRACY);
        startFollow(cut);
      });
      cut.later(5, () => {
        cut.release();
        cut.fadeIn();
      });
    });
  }

  /** Inspecting the barrel again after a failed follow: no talk and no cutscene (1140 tick 17889). */
  function retryFollow(player) {
    const cut = begin(player, BARREL_EXIT);
    holdStill(player);
    cut.later(1, () => cut.blackout());
    cut.later(3, () => cut.state(true, { song: SONG_CONSPIRACY }));
    cut.later(4, () => startFollow(cut));
    cut.later(6, () => {
      cut.release();
      cut.fadeIn();
      closeBox(player);
    });
  }

  /** Whether a wall or prop is between the two tiles, in the copy. */
  function lineBlocked(area, from, to) {
    const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    let previous = from;
    for (let step = 1; step <= steps; step++) {
      const x = Math.round(from.x + (to.x - from.x) * step / steps);
      const y = Math.round(from.y + (to.y - from.y) * step / steps);
      if (RegionManager.canMove(previous.x, previous.y, x, y, 0, 1, 1, area) === false) return true;
      previous = { x, y };
    }
    return false;
  }

  /** In range, on the side he is looking and with nothing in the way. */
  function carlSees(area, guard, [fx, fy], here) {
    const dx = here.getX() - guard.getX();
    const dy = here.getY() - guard.getY();
    if (Math.max(Math.abs(dx), Math.abs(dy)) > VIEW_RANGE || fx * dx + fy * dy <= 0) return false;
    return !lineBlocked(area, { x: guard.getX(), y: guard.getY() }, { x: here.getX(), y: here.getY() });
  }

  /** Once a tick for the player while Carl walks. */
  function tickFollow(cut) {
    const follow = cut.data.follow;
    if (!follow) return;
    const { player } = cut;
    const guard = follow.npc.getLocation();
    const here = player.getLocation();
    const distance = Math.max(Math.abs(here.getX() - guard.getX()), Math.abs(here.getY() - guard.getY()));
    if (follow.grace > 0) follow.grace--;
    else if (distance <= 1) return failFollow(cut, true);
    else if (distance > FAIL_DISTANCE) return failFollow(cut, false);

    if (follow.looking >= 0) {
      const ticks = ++follow.looking;
      if (ticks === LOOK_AROUND_AT) animate(follow.npc, SEQ_LOOK_AROUND);
      if (ticks === TURN_AT) {
        const { x, y } = CARL_ROUTE[follow.index];
        follow.npc.setPositionToFace(cut.tile([x + follow.facing[0], y + follow.facing[1], 0]));
      }
      if (ticks >= TURN_AT && carlSees(cut.scene.area, guard, follow.facing, here)) return failFollow(cut, true);
      if (ticks < LOOK_BACK_TICKS) return;
      follow.looking = -1;
      follow.index++;
    }

    const point = CARL_ROUTE[follow.index];
    const target = cut.tile([point.x, point.y, 0]);
    if (guard.getX() === target.getX() && guard.getY() === target.getY()) {
      follow.stuck = 0;
      if (point.lookBack) {
        const previous = CARL_ROUTE[follow.index - 1];
        follow.facing = [Math.sign(previous.x - point.x), Math.sign(previous.y - point.y)];
        follow.looking = 1; // he arrived last tick
        return;
      }
      if (++follow.index >= CARL_ROUTE.length) return reachChurch(cut);
      const next = CARL_ROUTE[follow.index];
      follow.npc.getMovementQueue().addCheckpoint(cut.tile([next.x, next.y, 0]));
      return;
    }
    // Held up (someone in the way): after a while he is simply there.
    const spot = `${guard.getX()},${guard.getY()}`;
    follow.stuck = spot === follow.last ? follow.stuck + 1 : 0;
    follow.last = spot;
    if (follow.stuck > STUCK_TICKS) follow.npc.moveTo(target);
    else if (!follow.npc.getMovementQueue().hasPendingWork()) follow.npc.getMovementQueue().addCheckpoint(target);
  }

  function reachChurch(cut) {
    const { player } = cut;
    cut.data.follow = null;
    setBit(player, trailBit);
    play(player, CARL_TALK_ID, EAVESDROP);
  }

  /** Too far (1140 tick 17882) or seen (100913 tick 682): back beside the barrel, still at stage 12. */
  function failFollow(cut, caught) {
    const { player } = cut;
    const { npc } = cut.data.follow;
    const message = caught ? CAUGHT_MESSAGE : TOO_FAR_MESSAGE;
    cut.data.follow = null;
    cut.released = false; // no teleporting out of the fade
    holdStill(player);
    if (caught) {
      npc.setPositionToFace(player.getLocation());
      npc.forceChat(CAUGHT_SHOUT);
      player.getPacketSender().sendTypedMessage(ChatType.NPC_SAY, `Carl|${CAUGHT_SHOUT}`); // "name|line", as MSG(116)
    }
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new ActionDialogue(0, { execute: () => StatementDialogue.send(player, message, false) }, true)));
    Scenes.fade(player, true);
    cut.later(2, () => Scenes.controls(player, true));
    cut.later(3, () => {
      cut.end(false, { keepFade: true });
      player.moveTo(new Location(...BARREL_EXIT));
      Scenes.controls(player, true);
      later(player, 1, () => song(player, SONG_LEAVING));
      later(player, 2, () => {
        Scenes.controls(player, false);
        Scenes.fade(player, false);
        player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, message)));
      });
    });
  }

  // ---------------------------------------------------------------------------
  // The eavesdrop
  // ---------------------------------------------------------------------------

  /** The church stairs, only as the way back in once Carl has been followed here (ours: not captured). */
  function handleClimbRequest(request) {
    if (request.handled || request.clickType !== 1 || request.objectId !== CRYPT_STAIRS_ID) return;
    const { player, object } = request;
    if (!player || object?.getLocation?.()?.getZ?.() !== 0) return;
    const stage = stageOf(player);
    if (stage < STAGE.FOLLOWING || stage >= STAGE.LAB_DESTROYED) return;
    if (stage < STAGE.KROY_FIGHT) {
      if (!hasBit(player, trailBit)) return;
      request.handled = true;
      if (stage >= STAGE.CARL_DONE) {
        play(player, CARL_TALK_ID, EAVESDROP);
        return;
      }
      startDialogue(api, player, { npcId: CARL_TALK_ID }, [{
        options: [
          { text: "Continue the Sins of the Father quest.", next: [{ exec: () => play(player, CARL_TALK_ID, EAVESDROP) }] },
          { text: "Not yet." },
        ],
      }]);
      return;
    }
    request.handled = true;
    enterLab(player);
  }

  /** "Carl heads into the Sisterhood Sanctuary.": the player walks up to the church (1140 tick 18075). */
  function churchScene(event) {
    const { player } = event;
    const cut = sceneOf(player) ?? begin(player, CHURCH_EXIT);
    cut.data.follow = null;
    cut.beat(event, 8, () => {
      holdStill(player);
      cut.state(true);
      if (cut.scene) cut.place([3728, 3307, 0]);
      else openCopy(cut, STREET, [3728, 3307, 0]);
      cut.camera([3728, 3300, 700], [3728, 3303, 10]);
      cut.later(4, () => cut.walkPlayer([3728, 3303, 0], 4));
      cut.later(5, () => {
        if (cut.data.actors.carl) cut.removeActor(cut.data.actors.carl);
        cut.data.actors.carl = null;
      });
      cut.watch(() => cut.leave({ to: CHURCH_EXIT }));
    });
  }

  /** "Carl enters Kroy's lab." (1140 tick 18087). */
  function labScene(event) {
    const { player } = event;
    const cut = sceneOf(player) ?? begin(player, CHURCH_EXIT);
    cut.exit = CHURCH_EXIT;
    cut.beat(event, 19, () => {
      holdStill(player);
      cut.blackout();
      cut.later(2, () => cut.state(true, { song: SONG_CONSPIRACY }));
      cut.later(3, () => {
        openCopy(cut, LAB, [3731, 9747, 1]);
        cut.data.actors.kroy = cut.actor(KROY_SCENE_ID, [3729, 9759, 1], [3729, 9760]);
        cut.data.actors.carl = cut.actor(CARL_SCENE_ID, [3728, 9745, 1], [3728, 9746]);
      });
      cut.later(4, () => cut.camera([3728, 9742, 620], [3728, 9768, 100]));
      cut.later(5, () => {
        cut.camera([3728, 9749, 620], [3728, 9768, 100], { rate: 2, rate2: 0 });
        walk(cut, cut.data.actors.carl, path([3728, 9745, 1], [3728, 9756, 1]));
      });
      cut.later(6, () => cut.fadeIn({ alpha: 200 }));
      cut.later(10, () => openDoor(cut, LAB_GATE));
      cut.later(11, () => sound(player, SOUND_GATE_OPEN));
      cut.later(14, () => {
        shutDoor(cut, LAB_GATE);
        sound(player, SOUND_GATE_SHUT);
      });
      cut.watch(() => cut.leave({ to: CHURCH_EXIT }));
    });
  }

  /** Carl leaves and Damien brings Vanstrom down (1140 tick 18151). */
  function nobleScene(event) {
    const cut = sceneOf(event.player);
    if (!cut) return;
    const { player } = event;
    cut.beat(event, 24, () => {
      const { carl } = cut.data.actors;
      openDoor(cut, LAB_GATE);
      walk(cut, carl, path([3728, 9756, 1], [3728, 9740, 1]));
      cut.later(2, () => sound(player, SOUND_GATE_OPEN));
      cut.later(5, () => {
        shutDoor(cut, LAB_GATE);
        sound(player, SOUND_GATE_SHUT);
        cut.camera([3724, 9747, 820], [3729, 9747, 120]);
      });
      cut.later(11, () => {
        cut.data.actors.damien = cut.actor(DAMIEN_SCENE_ID, [3728, 9769, 1], [3728, 9768]);
        cut.data.actors.vanstrom = cut.actor(VANSTROM_SCENE_ID, [3728, 9770, 1], [3728, 9769]);
      });
      cut.later(14, () => {
        cut.camera([3728, 9751, 720], [3728, 9760, 140]);
        walk(cut, cut.data.actors.damien, [...path([3728, 9769, 1], [3728, 9763, 1]), [3729, 9762, 1]]);
        walk(cut, cut.data.actors.vanstrom, [...path([3728, 9770, 1], [3728, 9763, 1]), [3727, 9762, 1]]);
      });
      cut.later(16, () => {
        if (carl) cut.removeActor(carl);
        openDoor(cut, INNER_GATE);
        sound(player, SOUND_GATE_OPEN);
      });
      cut.later(20, () => {
        shutDoor(cut, INNER_GATE);
        sound(player, SOUND_GATE_SHUT);
      });
    });
  }

  /** "Vanstrom leaves via the ladder, followed by Damien. The player enters Kroy's lab." */
  function confrontScene(event) {
    const cut = sceneOf(event.player);
    if (!cut) return;
    const { player } = event;
    cut.beat(event, 24, () => {
      const { damien, vanstrom } = cut.data.actors;
      const south = [...path([3728, 9761, 1], [3728, 9757, 1]), [3727, 9756, 1]];
      cut.later(1, () => walk(cut, vanstrom, south));
      cut.later(5, () => walk(cut, damien, [[3728, 9761, 1], ...south]));
      cut.later(8, () => { if (vanstrom) animate(vanstrom, SEQ_VANSTROM_LEAVES); });
      cut.later(9, () => { if (vanstrom) cut.removeActor(vanstrom); });
      cut.later(12, () => stroll(cut, [3728, 9747, 1]));
      cut.later(13, () => { if (damien) animate(damien, SEQ_LADDER); });
      cut.later(14, () => { if (damien) cut.removeActor(damien); });
      cut.later(15, () => {
        cut.camera([3730, 9764, 420], [3728, 9755, 220]);
        openDoor(cut, LAB_GATE); // before the route is found; its sound is at +18
        stroll(cut, [3728, 9756, 1]);
      });
      cut.later(18, () => sound(player, SOUND_GATE_OPEN));
      cut.later(21, () => {
        shutDoor(cut, LAB_GATE);
        sound(player, SOUND_GATE_SHUT);
      });
      cut.later(24, () => holdStill(player));
    });
  }

  // ---------------------------------------------------------------------------
  // The fight
  // ---------------------------------------------------------------------------

  /** "Kroy attacks the player." (1140 tick 18236): Bait, the transformation, then the fight. */
  function fightScene(event) {
    const cut = sceneOf(event.player);
    if (!cut) return;
    const { player } = event;
    cut.beat(event, 3, () => {
      song(player, SONG_BAIT);
      cut.later(1, () => {
        if (cut.data.actors.kroy) cut.removeActor(cut.data.actors.kroy);
        cut.data.actors.kroy = cut.actor(KROY_FIGHT_ID, [3729, 9759, 1], [3729, 9760]);
      });
      cut.later(3, () => {
        if (stageOf(player) < STAGE.KROY_FIGHT) advance(player, STAGE.KROY_FIGHT);
        cut.release();
        leaveGate(cut);
        const kroy = cut.data.actors.kroy;
        walk(cut, kroy, [[3728, 9758, 1]]);
        cut.later(1, () => kroy?.getCombat().attack(player));
      });
    });
  }

  /** Back down the stairs after a death, a logout or leaving: the fight again, or the tables (ours). */
  function enterLab(player) {
    const cut = begin(player, CHURCH_EXIT);
    holdStill(player);
    cut.blackout();
    cut.later(2, () => {
      openCopy(cut, LAB, [3728, 9756, 1]);
      leaveGate(cut);
      if (stageOf(player) < STAGE.KROY_DEAD) {
        cut.data.actors.kroy = cut.actor(KROY_FIGHT_ID, [3728, 9758, 1], [3728, 9757]);
        song(player, SONG_BAIT);
      }
    });
    cut.later(3, () => {
      cut.release();
      cut.fadeIn();
      closeBox(player);
      cut.data.actors.kroy?.getCombat().attack(player);
    });
  }

  function kroyState(npc) {
    let state = kroys.get(npc);
    if (!state) kroys.set(npc, state = { attacks: 0, style: null });
    return state;
  }

  /** The vial: thrown at the tile the player is on a tick later, three ticks in the air. */
  function throwVial(npc, player) {
    const cut = sceneOf(player);
    animate(npc, SEQ_KROY_THROW);
    npc.performGraphic(Graphic.atHeight(GFX_KROY_VIAL, 96));
    sound(player, SOUND_KROY_VIAL);
    cut?.later(1, () => {
      if (!npc.isRegistered() || npc.getHitpoints() <= 0) return;
      const target = player.getLocation().clone();
      new Projectile(npc.getLocation().clone(), target, null, PROJECTILE_KROY_VIAL, 0, 90, 163 / 4, 10 / 4,
        npc.getPrivateArea()).withAngle(15).withProgress(32).sendProjectile();
      cut.later(3, () => {
        if (stageOf(player) !== STAGE.KROY_FIGHT || !player.getLocation().equals(target)) return;
        weaken(cut);
      });
    });
  }

  function weaken(cut) {
    const { player } = cut;
    const weakened = cut.data.weakened = {};
    player.sendMessage(WEAKENED_MESSAGE);
    sound(player, SOUND_WEAKENED);
    cut.later(WEAKENED_TICKS, () => {
      if (cut.data.weakened !== weakened) return;
      cut.data.weakened = null;
      player.sendMessage(WORN_OFF_MESSAGE);
    });
  }

  /** Magic or melee, whichever the player is not praying against; the vial in between. */
  class KroyCombat extends CombatMethod {
    constructor(npc) {
      super();
      this.npc = npc;
    }

    type() {
      return kroyState(this.npc).style ?? CombatType.MAGIC;
    }

    attackSpeed() {
      return KROY_ATTACK_SPEED;
    }

    /** He opens from range and otherwise closes in, unless the player is praying melee. */
    attackDistance(npc) {
      const state = kroyState(npc);
      if (state.style === CombatType.MELEE) return 1;
      const target = npc.getCombat().getTarget();
      const protectMelee = target?.getPrayerActive?.()?.[PrayerHandler.PROTECT_FROM_MELEE] === true;
      return state.attacks === 0 || protectMelee ? KROY_CAST_RANGE : 1;
    }

    playsOwnAttackSound() {
      return kroyState(this.npc).style !== CombatType.MELEE;
    }

    start(npc, target) {
      const state = kroyState(npc);
      state.attacks++;
      state.vial = state.attacks >= VIAL_FIRST && (state.attacks - VIAL_FIRST) % VIAL_EVERY === 0;
      if (state.vial) {
        throwVial(npc, target);
        return;
      }
      const prayers = target.getPrayerActive?.() ?? [];
      const inReach = api.core.CombatRange.canReach(npc, api.core.CombatFactory.MELEE_COMBAT, target);
      const melee = inReach && (prayers[PrayerHandler.PROTECT_FROM_MAGIC] === true
        || (prayers[PrayerHandler.PROTECT_FROM_MELEE] !== true && Misc.randomInclusive(0, 1) === 0));
      state.style = melee ? CombatType.MELEE : CombatType.MAGIC;
      animate(npc, melee ? SEQ_KROY_MELEE : SEQ_KROY_MAGIC);
      if (melee) return;
      const from = npc.getLocation();
      const to = target.getLocation();
      // Captured: lands at cycle 66 next to him and 76 two tiles off.
      state.landing = 56 + 10 * Math.max(Math.abs(from.getX() - to.getX()), Math.abs(from.getY() - to.getY()));
      new Projectile(from.clone(), to.clone(), target, PROJECTILE_KROY_SPELL, 51, state.landing, 158 / 4, 124 / 4,
        npc.getPrivateArea()).withAngle(12).withProgress(32).sendProjectile();
      target.performGraphic(Graphic.delayed(GFX_KROY_SPELL_HIT, state.landing, 124));
      sound(target, SOUND_KROY_CAST, 10);
      sound(target, SOUND_KROY_SPELL_HIT, state.landing);
    }

    hits(npc, target) {
      const state = kroyState(npc);
      if (state.vial) return [];
      const delay = state.style === CombatType.MAGIC ? Projectile.ticksToLand(state.landing) : 0;
      const hit = new PendingHit(npc, target, this, delay);
      hit.setTotalDamage(Math.min(KROY_MAX_HIT, hit.getTotalDamage()));
      return [hit];
    }

    finished() {
      kroyState(this.npc).style = null;
    }
  }

  function weakenedDamage({ attacker, target, damage }) {
    if (!damage || !attacker?.isPlayer?.()) return;
    const cut = sceneOf(attacker);
    if (!cut?.data.weakened || cut.data.actors.kroy !== target) return;
    damage.setDamage(Math.floor(damage.getDamage() * WEAKENED_DAMAGE_QUARTERS / 4));
  }

  // ---------------------------------------------------------------------------
  // The tables and the way out
  // ---------------------------------------------------------------------------

  /** The anim, and the table breaks a tick later (1140 ticks 18328-18329). */
  function destroyLabTable(event) {
    const { player } = event;
    const smashing = () => stageOf(player) >= STAGE.KROY_DEAD && stageOf(player) < STAGE.LAB_DESTROYED;
    const clicked = event.location ?? event.object?.getLocation?.();
    if (!smashing() || !clicked) return false;
    const location = new Location(clicked.x ?? clicked.getX(), clicked.y ?? clicked.getY(), clicked.z ?? clicked.getZ());
    const source = sceneOf(player)?.scene ? Scenes.toSource(player, location) : location;
    const index = LAB_TABLES.findIndex(([x, y, z]) => x === source.getX() && y === source.getY() && z === source.getZ());
    if (index < 0) return false;
    event.handled = true;
    const bit = tableBits[index];
    if (hasBit(player, bit)) return true;
    animate(player, SEQ_SMASH_TABLE);
    later(player, 1, () => {
      if (!smashing() || hasBit(player, bit)) return;
      setBit(player, bit);
      syncVisuals(player);
      if (!tableBits.every((entry) => hasBit(player, entry))) return;
      advance(player, STAGE.LAB_DESTROYED);
      play(player, CARL_TALK_ID, "plague-s-end-after-destroying-the-lab-tables");
    });
    return true;
  }

  /** Gate, Leave: up to the church (1140 ticks 18343-18347). */
  function leaveLab(event) {
    const { player } = event;
    const cut = sceneOf(player);
    if (!cut?.released || cut.data.map !== LAB) return false;
    event.handled = true;
    holdStill(player);
    cut.later(1, () => Scenes.controls(player, true));
    cut.leave({ to: CHURCH_EXIT, alpha: 200, backAt: 2, fadeInAfter: 2, onBack: () => {
      Scenes.controls(player, true);
      later(player, 2, () => {
        Scenes.controls(player, false);
        song(player, SONG_LEAVING);
      });
    } });
    return true;
  }

  // ---------------------------------------------------------------------------
  // Dialogue
  // ---------------------------------------------------------------------------

  const ACTIONS = {
    DxNRst: barrelScene,
    bsrbMj: followScene,
    OynlZA: churchScene,
    _jSa1A: labScene,
    a7Vn2Y: nobleScene,
    pIepOm: confrontScene,
    "5Nx48P": fightScene,
  };

  function handleAction(event) {
    if (event.player) ACTIONS[event.stepId]?.(event);
  }

  /** The 99 coin Bloody Bracer (Wiki; the transcript's "Thanks, Carl." branch). */
  function buyBracer(player) {
    const inventory = player.getInventory();
    const coins = inventory.getAmount(COINS_ID);
    if (coins < BRACER_PRICE) return;
    // Paying all of them frees their slot.
    if (coins > BRACER_PRICE && inventory.getFreeSlots() < 1) {
      player.sendMessage("You don't have enough inventory space.");
      return;
    }
    inventory.deleteNumber(COINS_ID, BRACER_PRICE);
    inventory.adds(BRACER_ID, 1);
  }

  function handleLine(event) {
    const { player, step } = event;
    if (!player || !step) return;
    if (step.player === BRACER_BOUGHT && event.npcId === CARL_TALK_ID) {
      event.before = () => buyBracer(player);
      return;
    }
    const cut = sceneOf(player);
    if (!cut) return;
    const text = String(event.text ?? "");
    if (BARREL_LINE.test(text)) barrelLine(event, cut);
    else if (VANSTROM_STEPS_UP.test(text)) {
      event.after = () => walk(cut, cut.data.actors?.vanstrom, [[3728, 9761, 1]]);
    }
  }

  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("ladders:climb", handleClimbRequest);
  api.onObjectInteraction("Gate", { Leave: leaveLab });
  api.registerNpcCombatMethodProvider([KROY_FIGHT_ID], KroyCombat, { singleton: false });
  api.onCombatHitDamage(weakenedDamage);

  return { handleBarrel, destroyLabTable };
};
module.exports.CARL_ROUTE = CARL_ROUTE;
