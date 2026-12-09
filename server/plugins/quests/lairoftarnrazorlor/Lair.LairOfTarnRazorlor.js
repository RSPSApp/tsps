"use strict";

/**
 * Tarn Razorlor's lair: the Passageway (20539) into his instanced room, the cutscene, the fight, the cage door to his
 * bedroom, the diary on the floor, the way out and the lair's prayer drain.
 *
 * Captured (the user's RSProx capture LairOfTarnRazorlor.bin, revision 239, ticks from the Passageway's handler, T):
 * - T: rebuild_region of source chunks 3168-3199 x 4608-4647, planes 0-2; the player at 3186,4613 facing 3186,4623;
 *   the two terror dog statues (6471) at 3183,4621 and 3188,4621 and Tarn (6475) at 3186,4623, all facing south;
 *   songs lotr_jingle_3 (215) then silence (147), jingle lotr_jingle_1 (238). T+1 busy, camera; T+2 the slow pan.
 * - T+16 Tarn's line (chat_left, chathead anim 615); T+17 song 215. From the player's continue (C): the scene of
 *   `SCENE` below (Tarn's summon at the west statue, both statues bursting into terror dogs, Tarn turning mutant,
 *   the camera tour, the dogs and Tarn closing in); C+58 `lotr_instance_entered` 1, cam_reset, the attack;
 *   C+62 busy off and "The inherent evil of the area rapidly drains your Prayer points!".
 * - The mutant (6477) casts every 4 ticks from where it stands, adjacent or not: seq 5613 with spotanim 1002
 *   (height 92), projectile 1013 in the legacy magic shape (51, 46 + 10 a tile, 172 to 124), firestrike's impact
 *   (101) or the splash (85) at height 124. Two of its casts (ticks 670 and 682) were summons instead: spotanim 999,
 *   projectile 1000 to an armour pile (15547), which turns to its reform loc (15548), plays 5603 and goes, and an
 *   animated steel armour (6438) stands up there.
 * - The mutant's death: seq 5619 and area sound 3332; 7 ticks later the ghost (6476), at full health.
 * - The ghost's death: the Slayer message and 5,000 Slayer XP, stage 2, the cage door (15772, 3186,4627) plays 5599
 *   and becomes 15774, song undead dungeon (214), sound 3321.
 * - Through it: the bedroom at 3186,4632 a tick later, Tarn's diary (10587) on the floor at 3184,4634 for the player.
 * - Its Take: stage 3 that tick, the camera on the fight room's bars; T+9 the bars (16027, 3179,4621) play 5599 and
 *   become 16030 with sound 3321; T+12 cam_reset; T+13 pickup animation 9401, sound 2582, the diary, busy off.
 * - The bedroom's Passageway (16130, 3186,4631) leads to the terror dog cave at 3149,4658.
 * - Prayer drains 1 point every 2 ticks, prayers on or off, from the fight's start (paused while the diary scene played).
 *
 * The Wiki (Lair of Tarn Razorlor; Tarn Razorlor): Slayer 40 for the Passageway, and the refusal for less; leaving or
 * dying means fighting Tarn again. The Wiki's "uses solely melee if approached" takes precedence over the old
 * capture interpretation: touching the mutant's footprint uses melee (seq 5617), otherwise magic.
 *
 * Not captured, inferred: re-entering mid-fight starts the fight without the cutscene (as the Wiki's "fight him again");
 * the summon happens on every third cast while fewer than two armours stand (the capture's casts 4 and 7) and only from
 * a pile still on the floor; the way back out of the fight room (15770, 3186,4611) leads to 3185,4601, the tile before
 * the Passageway.
 */

const SOURCE_CHUNK = [396, 576];
const COPY_SIZE = [4, 5];
const BOUNDS = [[3168, 3199, 4608, 4647, 0], [3168, 3199, 4608, 4647, 1], [3168, 3199, 4608, 4647, 2]];
const ENTRY_TILE = [3186, 4613, 0];
const OUTSIDE = [3185, 4601, 0];
const DOG_CAVE = [3149, 4658, 0];
const DOG_ROOM_ENTRY = [3149, 4644, 0];
const BEDROOM = [3186, 4632, 0];
const DIARY_TILE = [3184, 4634, 0];
const CAGE_DOOR = { x: 3186, y: 4627, type: 10, face: 3 };
const BARS = { x: 3179, y: 4621, type: 10, face: 0 };
const PILES = [[3185, 4618], [3185, 4621], [3189, 4619]];
const PILE_FACE = 2;
const STATUES = [[3183, 4621], [3188, 4621]];
const TARN_TILE = [3186, 4623];
const SLAYER_LEVEL = 40;
const SLAYER_XP = 5000;

const LOW_SLAYER = "An overwhelming aura of evil emantes from this doorway and you realise that some terrible, ancient evil " +
  "lurks inside awaiting those not who have not progressed high enough in the ancient art of the slayer master! " +
  "Cleverly you decide to return when your slayer skill is level 40 or higher.";
const TARN_LINE = "Who? How did you get here? Never mind. I'll deal with you myself!";
const DRAIN_MESSAGE = "The inherent evil of the area rapidly drains your Prayer points!";
const MUTANT_DEATH_LINE = "Ha! I can't be slain that easily, fool!";
const KILL_MESSAGE = "Killing Tarn Razorlor has greatly improved your Slayer knowledge. You gain 5000 Slayer XP.";
const NO_ROOM = "You don't have enough inventory space to hold that item.";

const SONG = { tarn: 215, silence: 147, undead: 214 };
const JINGLE = { entry: 238, summon: 239 };
const BUSY_VARBIT = 12393;
const TARN_CHATHEAD = 615;
const DRAIN_EVERY = 2;
const CAST_SPEED = 4;
const CAST_DISTANCE = 10;
const SUMMON_EVERY = 3;
const MAX_ARMOURS = 2;
const GHOST_DELAY = 7;

/** The cutscene from the continue: [tick, kind, ...args], all as captured. */
const SCENE = [
  [1, "spot", "tarn", 999, 30], [1, "seq", "tarn", 5608], [1, "summon-proj", 0],
  [1, "song", SONG.silence], [1, "jingle", JINGLE.summon], [1, "sound", 3344, 0],
  [3, "spot", "west", 1001, 100], [3, "cam", [3188, 4620, 350], [3182, 4622, 300], 10, 50],
  [6, "spot", "west", 1005, 100], [6, "transform", "west", "lotr_terror_dog_statue_cut"], [6, "seq", "west", 5629],
  [6, "sound", 3329, 0],
  [7, "transform", "west", "lotr_terror_dog_large"], [7, "transform", "east", "lotr_terror_dog_large"],
  [7, "cam", [3186, 4618, 500], [3186, 4622, 300], 10, 10],
  [10, "spot", "tarn", 1004, 0], [10, "seq", "tarn", 5611],
  [10, "sound", 3346, 0], [10, "sound", 3335, 150], [10, "sound", 3336, 270], [10, "sound", 3337, 330],
  [17, "transform", "tarn", "lotr_tran_razorlor_mutant"],
  [23, "cam", [3187, 4621, 500], [3186, 4623, 300], 100, 100], [23, "sound", 3337, 0], [23, "sound", 3338, 75],
  [27, "cam", [3189, 4621, 350], [3186, 4623, 300], 100, 100],
  ...[[3339, 0], [3340, 65], [3341, 130], [3342, 195], [3343, 260], [3335, 325], [3336, 380], [3338, 445], [3339, 510],
    [3340, 575], [3341, 640]].map(([id, delay]) => [27, "sound", id, delay]),
  [31, "cam", [3186, 4621, 300], [3186, 4623, 300], 100, 100],
  [35, "cam", [3185, 4621, 300], [3186, 4623, 300], 100, 100],
  [39, "cam", [3185, 4616, 325], [3186, 4623, 275], 10, 10],
  ...[[3342, 295], [3337, 365], [3345, 400], [3343, 500], [3335, 530]].map(([id, delay]) => [41, "sound", id, delay]),
  [44, "walk", "west", [3184, 4613]],
  [47, "song", SONG.tarn],
  [52, "walk", "east", [3186, 4614]], [52, "walk", "tarn", [3186, 4621]],
  [58, "fight"],
  [62, "release"],
];

module.exports = function createLair(api, { quest, Scenes, STAGE }) {
  const {
    ActionDialogue, Animation, CacheDefinitions, CombatMethod, CombatType, DialogueChainBuilder, GameObject, Graphic,
    GraphicHeight, Item, ItemOnGroundManager, Location, MagicCombatMethod, NpcDialogue, PendingHit, Projectile, Skill,
  } = api.core;

  const named = (lookup, name) => {
    const id = CacheDefinitions[lookup](name);
    if (!Number.isInteger(id)) throw new Error(`Lair of Tarn Razorlor: cache has no ${lookup} "${name}"`);
    return id;
  };
  const NPC = {
    statue: named("getNpcId", "lotr_terror_dog_statue"),
    tarn: named("getNpcId", "lotr_tran_razorlor"),
    mutant: named("getNpcId", "lotr_tran_razorlor_mutant"),
    ghost: named("getNpcId", "lotr_tran_razorlor_ghost"),
    dog: named("getNpcId", "lotr_terror_dog_large"),
    armour: named("getNpcId", "lotr_steel_armour"),
  };
  const LOC = {
    entrance: named("getLocId", "lotr_ruins_door_30"),
    exit: named("getLocId", "lotr_ruins_door_boss_exit"),
    cageClosed: named("getLocId", "lotr_ruins_tran_door_closed"),
    cageOpen: named("getLocId", "lotr_ruins_tran_door_open"),
    bedroomExit: named("getLocId", "lotr_ruins_door_no_water"),
    pile: named("getLocId", "lotr_armour_ground"),
    pileReform: named("getLocId", "lotr_armour_ground_reform"),
    barsOpen: named("getLocId", "lotr_ruins_cage_door_open"),
  };
  const DIARY = named("getObjId", "lotr_diary");
  const SEQ = {
    melee: 5617, cast: 5613, mutantDeath: 5619, reform: 5603, door: 5599, pickup: 9401,
  };
  const SPOT = { cast: 1002, summon: 999, impact: 101, splash: 85 };
  const PROJ = { bolt: 1013, summon: 1000 };
  const SOUND = { mutantDeath: 3332, door: 3321, pickup: 2582, cast: 3322, impact: 3327, splash: 227, summon: 3325 };

  /** Fights in progress, by player: { scene, actors: { tarn, west, east }, armours, casts, piles, drainTick, ... }. */
  const fights = new Map();

  const stageOf = (player) => quest.getStage(player);
  const runOf = (mobile) => {
    const owner = mobile?.isPlayer?.() ? mobile : mobile?.__questSceneOwner;
    return owner ? fights.get(owner) ?? null : null;
  };
  const sourceOf = (player, location) => Scenes.toSource(player, location);
  const sameTile = (location, [x, y]) => location.getX() === x && location.getY() === y;

  function later(run, ticks, callback) {
    Scenes.later(run.scene, ticks, () => {
      if (fights.get(run.player) === run) callback();
    });
  }

  function sound(player, id, delay = 0) {
    player.getPacketSender().sendSound(id, 1, delay);
  }

  /** An area sound at a mobile's tile (radius 10), as live plays Tarn's casts and their landing. */
  function areaSound(player, id, at) {
    player.getPacketSender().sendAreaSound(id, at.getX(), at.getY(), at.getZ(), 1, 0, 10);
  }

  function setBusy(player, on) {
    player.getPacketSender().sendVarbit(BUSY_VARBIT, on ? 1 : 0);
  }

  function camera(player, move, look, rate, rate2) {
    Scenes.camera(player, move, look, { rate, rate2 });
  }

  // ---------------------------------------------------------------------------------------------- the way in

  function enter(event) {
    const { player } = event;
    // 40 Slayer, not boostable (Wiki: Tarn's Lair, Lair of Tarn Razorlor): the base level, so a boost can't get in
    // and a drain doesn't keep a player out.
    if (player.getSkillManager().getMaxLevel(Skill.SLAYER) < SLAYER_LEVEL) {
      player.sendMessage(LOW_SLAYER);
      return true;
    }
    if (stageOf(player) >= STAGE.COMPLETE) {
      // After the miniquest the Passageway leads to the terror dogs' cave, on the real map (captures 3068, 3085).
      player.moveTo(new Location(...DOG_ROOM_ENTRY));
      return true;
    }
    const scene = Scenes.open(player, "lair-of-tarn-razorlor", BOUNDS, rules(), {
      instance: { sourceChunk: SOURCE_CHUNK, size: COPY_SIZE },
      at: ENTRY_TILE,
      exit: OUTSIDE,
    });
    const run = {
      player, scene, actors: {}, armours: new Set(), casts: 0, piles: PILES.map((tile) => tile.slice()),
      draining: false, drainTicks: 0, waitingChat: false, diaryItem: null,
    };
    fights.set(player, run);
    Scenes.face(player, [ENTRY_TILE[0], ENTRY_TILE[1] + 10]);
    api.emitCustomEvent("music:unlock-track", { player, trackId: SONG.tarn });
    const stage = stageOf(player);
    if (stage >= STAGE.KILLED) {
      openCage(run, false);
      startDrain(run);
      return true;
    }
    if (stage >= STAGE.STARTED) {
      refight(run);
      return true;
    }
    cutscene(run);
    return true;
  }

  /** The scene's rules: a multi-way copy of the room, aggression and teleports as the real map has them. */
  function rules() {
    return {
      multi: true,
      canTeleport: () => null,
      npcAggression: () => null,
      process: (mobile) => {
        if (mobile?.isPlayer?.()) tick(mobile);
      },
    };
  }

  // ---------------------------------------------------------------------------------------------- the cutscene

  function cutscene(run) {
    const { player, scene } = run;
    const sender = player.getPacketSender();
    run.actors.west = Scenes.actor(scene, NPC.statue, [...STATUES[0], 0], [STATUES[0][0], STATUES[0][1] - 1]);
    run.actors.east = Scenes.actor(scene, NPC.statue, [...STATUES[1], 0], [STATUES[1][0], STATUES[1][1] - 1]);
    run.actors.tarn = Scenes.actor(scene, NPC.tarn, [...TARN_TILE, 0], [TARN_TILE[0], TARN_TILE[1] - 1]);
    sender.sendSong(SONG.tarn);
    sender.sendSong(SONG.silence);
    sender.sendJingle(JINGLE.entry);
    Scenes.controls(player, true, true);
    later(run, 1, () => {
      setBusy(player, true);
      camera(player, [3186, 4620, 500], [3186, 4612, 300], 100, 100);
    });
    later(run, 2, () => camera(player, [3186, 4612, 500], [3186, 4622, 300], 2, 2));
    later(run, 16, () => {
      const tarn = run.actors.tarn;
      if (tarn) {
        Scenes.face(tarn, player.getLocation());
        Scenes.face(player, tarn.getLocation());
      }
      tarnSpeaks(run);
    });
    later(run, 17, () => sender.sendSong(SONG.tarn));
  }

  function tarnSpeaks(run) {
    run.waitingChat = true;
    run.player.getDialogueManager().startDialogues(new DialogueChainBuilder()
      .add(new NpcDialogue(0, NPC.tarn, TARN_LINE, "Tarn", TARN_CHATHEAD))
      .add(new ActionDialogue(1, { execute: () => afterLine(run) })));
  }

  /** The continue (or a chatbox closed some other way: the scene has no other way on). */
  function afterLine(run) {
    if (!run.waitingChat) return;
    run.waitingChat = false;
    run.player.getPacketSender().sendInterfaceRemoval?.();
    for (const [at, ...event] of SCENE) later(run, at, () => play(run, event));
  }

  function play(run, [kind, ...args]) {
    const { player } = run;
    const sender = player.getPacketSender();
    switch (kind) {
      case "song": return sender.sendSong(args[0]);
      case "jingle": return sender.sendJingle(args[0]);
      case "sound": return sound(player, args[0], args[1]);
      case "cam": return camera(player, args[0], args[1], args[2], args[3]);
      case "summon-proj": return summonProjectile(run, run.actors.tarn, STATUES[0], 90, 180, 255, 100, 25, 25);
      case "fight": return startFight(run);
      case "release": return release(run);
      default: break;
    }
    const npc = run.actors[args[0]];
    if (!npc?.isRegistered?.()) return;
    switch (kind) {
      case "spot": return npc.performGraphic(Graphic.atHeight(args[1], args[2]));
      case "seq": return npc.performAnimation(new Animation(args[1]));
      case "transform": {
        const id = named("getNpcId", args[1]);
        if (npc === run.actors.tarn) return transformTarn(npc, id);
        return npc.setNpcTransformationId(id);
      }
      case "walk": return Scenes.walk(npc, [...args[1], 0]);
      default: return undefined;
    }
  }

  /** Tarn's summoning bolt to a tile (the cutscene's statue, a fight's armour pile). */
  function summonProjectile(run, from, [x, y], delay, end, angle, progress, startHeight, endHeight) {
    if (!from?.isRegistered?.()) return;
    const target = Scenes.tileFor(run.player, [x, y, 0]);
    run.player.getPacketSender().sendProjectile(
      from.getLocation(), target, 0, end, PROJ.summon, startHeight, endHeight, 0, delay, angle, progress, from,
    );
  }

  function readyFighter(npc) {
    if (!npc?.isRegistered?.()) return;
    npc.setHitpoints?.(npc.getCurrentDefinition?.()?.getHitpoints?.() ?? npc.getHitpoints());
    npc.getMovementCoordinator?.()?.setRadius?.(0);
  }

  /** C+58: the quest starts and the three of them attack. */
  function startFight(run) {
    const { player } = run;
    if (stageOf(player) < STAGE.STARTED) quest.setStage(player, STAGE.STARTED);
    player.getPacketSender().sendCameraReset();
    player.setUntargetable(false);
    for (const npc of [run.actors.west, run.actors.east, run.actors.tarn]) {
      readyFighter(npc);
      if (npc?.isRegistered?.()) npc.getCombat().attack(player);
    }
  }

  function release(run) {
    const { player } = run;
    Scenes.controls(player, false);
    setBusy(player, false);
    player.sendMessage(DRAIN_MESSAGE);
    startDrain(run);
  }

  /** Back in after leaving or dying mid-fight: the dogs and the mutant as the cutscene left them, no cutscene. */
  function refight(run) {
    const { player, scene } = run;
    run.actors.west = Scenes.actor(scene, NPC.dog, [3184, 4614, 0]);
    run.actors.east = Scenes.actor(scene, NPC.dog, [3187, 4615, 0]);
    run.actors.tarn = Scenes.actor(scene, NPC.tarn, [3186, 4621, 0]);
    run.actors.tarn?.setNpcTransformationId(NPC.mutant);
    player.getPacketSender().sendSong(SONG.tarn);
    for (const npc of [run.actors.west, run.actors.east, run.actors.tarn]) {
      readyFighter(npc);
      if (npc?.isRegistered?.()) npc.getCombat().attack(player);
    }
    player.sendMessage(DRAIN_MESSAGE);
    startDrain(run);
  }

  // ---------------------------------------------------------------------------------------------- the prayer drain

  function startDrain(run) {
    run.draining = true;
    run.drainTicks = 0;
  }

  function drainPrayer(player) {
    const skills = player.getSkillManager();
    if (skills.getCurrentLevel(Skill.PRAYER) <= 0) return;
    skills.decreaseCurrentLevel(Skill.PRAYER, 1, 0);
  }

  function tick(player) {
    const run = fights.get(player);
    if (!run) return;
    if (run.waitingChat && !Scenes.chatOpen(player)) {
      // A chatbox closed without its continue (the scene's own way on is the continue).
      afterLine(run);
    }
    if (!run.draining || run.diaryScene) return;
    if (++run.drainTicks % DRAIN_EVERY === 0) drainPrayer(player);
  }

  // ---------------------------------------------------------------------------------------------- the mutant

  // A type change uses the NPC's south-west anchor. Keep the visual centre fixed
  // when the human (1x1), mutant (3x3) and ghost (1x1) replace one another.
  function transformTarn(npc, id) {
    const oldSize = npc.getSize();
    const at = npc.getLocation().clone();
    npc.setNpcTransformationId(id);
    const offset = (oldSize - npc.getSize()) / 2;
    if (offset !== 0) npc.moveTo(new Location(at.getX() + offset, at.getY() + offset, at.getZ()));
    npc.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
  }

  function inMeleeRange(npc, target) {
    if (!npc || !target || npc.getLocation().getZ() !== target.getLocation().getZ()) return false;
    const a = npc.getLocation(), b = target.getLocation();
    const dx = Math.max(a.getX() - (b.getX() + target.getSize() - 1), b.getX() - (a.getX() + npc.getSize() - 1), 0);
    const dy = Math.max(a.getY() - (b.getY() + target.getSize() - 1), b.getY() - (a.getY() + npc.getSize() - 1), 0);
    return dx + dy === 1; // touching edges, neither underneath nor diagonally across a corner
  }

  class MutantMethod extends CombatMethod {
    constructor(npc) {
      super();
      this.npc = npc;
      this.attackType = null;
    }
    type() {
      return this.attackType ?? (inMeleeRange(this.npc, this.npc?.getCombat().getTarget()) ? CombatType.MELEE : CombatType.MAGIC);
    }
    attackDistance() { return CAST_DISTANCE; }
    attackSpeed() { return CAST_SPEED; }
    start(npc, target) {
      this.attackType = inMeleeRange(npc, target) ? CombatType.MELEE : CombatType.MAGIC;
      const run = runOf(npc);
      if (run) run.casts += 1;
      if (run && summonDue(run)) {
        npc.__lotrSummoning = true;
        npc.performAnimation(new Animation(SEQ.cast));
        summon(run, npc);
        return;
      }
      npc.__lotrSummoning = false;
      npc.performAnimation(new Animation(this.type() === CombatType.MELEE ? SEQ.melee : SEQ.cast));
      if (this.type() === CombatType.MELEE) return;
      npc.performGraphic(Graphic.atHeight(SPOT.cast, 92));
      if (run) areaSound(run.player, SOUND.cast, npc.getLocation());
      Projectile.createProjectile(npc, target, PROJ.bolt, 0, 20, 43, 31).sendProjectile();
    }
    hits(npc, target) {
      if (npc.__lotrSummoning) return [];
      if (this.type() === CombatType.MELEE) return [new PendingHit(npc, target, this)];
      const delay = Projectile.arrivalTicks(npc, target, Projectile.LEGACY_MAGIC_END_BASE);
      return [new PendingHit(npc, target, this, delay)];
    }
    handleAfterHitEffects(hit) {
      if (this.type() !== CombatType.MAGIC) return;
      const target = hit.getTarget?.();
      if (!target) return;
      const accurate = hit.isAccurate();
      target.performGraphic(accurate ? Graphic.atHeight(SPOT.impact, 124) : MagicCombatMethod.SPLASH_GRAPHIC);
      if (target.isPlayer?.()) {
        if (accurate) areaSound(target, SOUND.impact, target.getLocation());
        else sound(target, SOUND.splash);
      }
    }
  }

  function summonDue(run) {
    const standing = [...run.armours].filter((npc) => npc?.isRegistered?.() && !npc.isDying?.()).length;
    return run.casts % SUMMON_EVERY === 1 && run.casts > 1 && standing < MAX_ARMOURS && run.piles.length > 0;
  }

  /** A pile of armour stands up: Tarn's bolt to it, the pile reforms and goes, the armour attacks. */
  function summon(run, npc) {
    const { player, scene } = run;
    const index = Math.floor(Math.random() * run.piles.length);
    const [x, y] = run.piles.splice(index, 1)[0];
    npc.performGraphic(Graphic.atHeight(SPOT.summon, 92));
    areaSound(player, SOUND.summon, npc.getLocation());
    summonProjectile(run, npc, [x, y], 32, 56, 100, 10, 31, 13);
    const pile = new GameObject(LOC.pileReform, Scenes.tileFor(player, [x, y, 0]), 10, PILE_FACE, scene.area);
    const sender = player.getPacketSender();
    sender.sendObject(pile);
    sender.sendObjectAnimation(pile, new Animation(SEQ.reform));
    sender.sendObjectRemoval(pile);
    const armour = Scenes.actor(scene, NPC.armour, [x, y, 0]);
    if (!armour) return;
    run.armours.add(armour);
    armour.getCombat().attack(player);
  }

  // ---------------------------------------------------------------------------------------------- Tarn's deaths

  function beforeDeath(event) {
    const npc = event.npc;
    const run = runOf(npc);
    if (!run || npc !== run.actors.tarn || npc.getId() !== NPC.mutant) return;
    event.preventDeath = true;
    npc.setHitpoints(1);
    // Poison and hits already queued still land while he changes: they keep him at 1 and change nothing else.
    if (run.changing) return;
    run.changing = true;
    npc.setUntargetable(true);
    npc.getCombat().reset?.();
    npc.getMovementQueue().reset();
    npc.performAnimation(new Animation(SEQ.mutantDeath));
    npc.forceChat(MUTANT_DEATH_LINE);
    areaSound(run.player, SOUND.mutantDeath, npc.getLocation());
    later(run, GHOST_DELAY, () => {
      run.changing = false;
      if (!npc.isRegistered()) return;
      transformTarn(npc, NPC.ghost);
      readyFighter(npc);
      npc.setUntargetable(false);
      npc.getCombat().attack(run.player);
    });
  }

  function death(event) {
    const npc = event.npc;
    const run = runOf(npc);
    if (!run) return;
    run.armours.delete(npc);
    if (npc !== run.actors.tarn || event.npcId !== NPC.ghost) return;
    run.actors.tarn = null;
    const { player } = run;
    player.sendMessage(KILL_MESSAGE);
    player.getSkillManager().addExperiences(Skill.SLAYER, SLAYER_XP);
    if (stageOf(player) < STAGE.KILLED) quest.setStage(player, STAGE.KILLED);
    openCage(run, true);
    player.getPacketSender().sendSong(SONG.undead);
    sound(player, SOUND.door);
  }

  /** The cage door to the bedroom: animated open on the kill, already open on a later visit. */
  function openCage(run, animate) {
    const { player, scene } = run;
    if (animate) {
      const closed = new GameObject(LOC.cageClosed, Scenes.tileFor(player, [CAGE_DOOR.x, CAGE_DOOR.y, 0]), CAGE_DOOR.type,
        CAGE_DOOR.face, scene.area);
      player.getPacketSender().sendObjectAnimation(closed, new Animation(SEQ.door));
    }
    Scenes.loc(scene, { id: LOC.cageOpen, x: CAGE_DOOR.x, y: CAGE_DOOR.y, type: CAGE_DOOR.type, face: CAGE_DOOR.face });
    run.cageOpen = true;
  }

  // ---------------------------------------------------------------------------------------------- inside the copy

  function passage(event) {
    const { player, objectId } = event;
    const run = fights.get(player);
    if (!run || !event.object) return false;
    const at = sourceOf(player, event.object.getLocation());
    if (objectId === LOC.cageOpen && sameTile(at, [CAGE_DOOR.x, CAGE_DOOR.y])) {
      Scenes.later(player, 1, () => {
        if (fights.get(player) !== run) return;
        Scenes.place(player, BEDROOM);
        placeDiary(run);
      });
      return true;
    }
    if (objectId === LOC.cageClosed && sameTile(at, [CAGE_DOOR.x, CAGE_DOOR.y])) {
      if (!run.cageOpen) return true;
      return false;
    }
    if (objectId === LOC.exit) {
      leave(run, OUTSIDE);
      return true;
    }
    if (objectId === LOC.bedroomExit) {
      leave(run, DOG_CAVE);
      return true;
    }
    return false;
  }

  function leave(run, [x, y, z]) {
    const { player } = run;
    Scenes.end(player, false);
    player.moveTo(new Location(x, y, z));
  }

  function holdsDiary(player) {
    if (player.getInventory().contains(DIARY)) return true;
    return player.getBanks?.().some((bank) => bank?.contains?.(DIARY)) === true;
  }

  /** Tarn's diary, the player's own, on the bedroom floor until it is taken (again, after a destroy). */
  function placeDiary(run) {
    const { player, scene } = run;
    if (run.diaryItem?.isRegistered?.() || run.diaryPlaced) return;
    if (stageOf(player) >= STAGE.COMPLETE && holdsDiary(player)) return;
    run.diaryItem = ItemOnGroundManager.registerLocation(player, new Item(DIARY, 1),
      Scenes.tileFor(player, DIARY_TILE), scene.area, { goesGlobal: false });
    run.diaryPlaced = true;
  }

  function takeDiary(event) {
    const { player, groundItem } = event;
    const run = fights.get(player);
    if (!run || event.groundItemId !== DIARY || groundItem !== run.diaryItem) return;
    event.handled = true;
    // Refused before anything changes: the diary is handed over 13 ticks later, and a full pack lost it for good.
    if (player.getInventory().getFreeSlots() === 0) {
      player.sendMessage(NO_ROOM);
      return;
    }
    ItemOnGroundManager.deregister(groundItem);
    run.diaryItem = null;
    if (stageOf(player) >= STAGE.COMPLETE) {
      player.getInventory().add(new Item(DIARY, 1));
      return;
    }
    // Live sets the stage on the take's tick and hands the diary over after the bars' scene.
    quest.complete(player, { scroll: false, announce: false });
    // Saved with the stage: the house bookcase gives the diary back after the miniquest (Wiki: Tarn's diary), so a
    // diary still owed when the scene is cut short (a crash in these 13 ticks) can be had there.
    api.emitCustomEvent("bookcase:book-found", { player, itemId: DIARY, amount: 1 });
    run.diaryScene = true;
    Scenes.controls(player, true, true);
    // Establish the camera above the bedroom before crossing its north wall.
    // 1000 is a conservative clearance, not a captured retail camera height.
    camera(player, [3187, 4632, 1000], [3179, 4621, 275], 0, 100);
    later(run, 1, () => camera(player, [3187, 4621, 1000], [3179, 4621, 275], 4, 4));
    later(run, 1, () => setBusy(player, true));
    later(run, 9, () => {
      const bars = new GameObject(-1, Scenes.tileFor(player, [BARS.x, BARS.y, 0]), BARS.type, BARS.face, run.scene.area);
      player.getPacketSender().sendObjectAnimation(bars, new Animation(SEQ.door));
      Scenes.loc(run.scene, { id: LOC.barsOpen, x: BARS.x, y: BARS.y, type: BARS.type, face: BARS.face });
      sound(player, SOUND.door);
    });
    later(run, 12, () => player.getPacketSender().sendCameraReset());
    later(run, 13, () => {
      player.performAnimation(new Animation(SEQ.pickup));
      sound(player, SOUND.pickup);
      player.getInventory().add(new Item(DIARY, 1));
      Scenes.controls(player, false);
      setBusy(player, false);
      run.diaryScene = false;
    });
  }

  function onEnd(player) {
    const run = fights.get(player);
    if (!run) return;
    fights.delete(player);
    if (run.diaryItem && api.core.World.getItems().includes(run.diaryItem)) ItemOnGroundManager.deregister(run.diaryItem);
    // A diary scene cut short still hands the diary over (the stage is already set).
    if (run.diaryScene && !holdsDiary(player) && player.getInventory().getFreeSlots() > 0) {
      player.getInventory().add(new Item(DIARY, 1));
    }
    setBusy(player, false);
  }

  function attach() {
    api.registerNpcCombatMethodProvider([NPC.mutant], MutantMethod, { singleton: false });
    api.onNpcBeforeDeath(beforeDeath);
    api.onNpcDeath(death);
    api.onGroundItemPickup(takeDiary);
    api.onObjectInteraction((event) => {
      if (event.handled) return;
      if (event.objectId === LOC.entrance && event.clickType === 1 && !fights.has(event.player)) {
        if (enter(event)) event.handled = true;
        return;
      }
      if (event.clickType === 1 && passage(event)) event.handled = true;
    });
  }

  return { attach, onEnd, fights, NPC, LOC, DIARY, SLAYER_LEVEL, LOW_SLAYER, MutantMethod, _test: { summonDue, enter, death, takeDiary, transformTarn, inMeleeRange } };
};
