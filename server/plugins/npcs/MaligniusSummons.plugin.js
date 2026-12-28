"use strict";

/**
 * Malignius Mortifer raises the dead by his four wizards, west of Port Sarim, whether or not somebody talks to him.
 *
 * Source: 42 recordings, among them rsprox 243/976020 ticks 4124-4152 (a skeleton) and 4225-4228 (a fungus), 233/466 ticks 43-70,
 * 144-171, 245-272 and 346-374, and 223/1364 ticks 67, 168, 269, 370, 471 and 572. Ticks from his cast, which comes every 101:
 * - 0: his words, the cast and a bolt of fire at a tile two or three away (never one beside him). He walks on if he was walking.
 * - 3: the bolt lands. About half the time it is a fungus, and he curses; otherwise a zombie, a skeleton, a ghost or a skeleton
 *   mage, evenly, which says its own words.
 * - 6: the creature turns to him and walks along with him.
 * - 24: it falls apart, still walking with him; 27: it, or the fungus, is gone, and the creature leaves a puff of smoke a tick later.
 *
 * Not built: he turns away from whoever he faces two ticks before the cast. Ours: which of the seen tiles, evenly, out of those
 * nothing stands on; and he casts nothing while he isn't there.
 */
const HOME = [2991, 3269, 0];
/** How far from his spawn tile he is looked for: his wander radius (6) and some. */
const FIND_RADIUS = 10;
const CAST_EVERY = 101;
const LAND_AT = 3, FOLLOW_AT = 6, FALL_AT = 24, GONE_AT = 27, SMOKE_AT = 28;

const CHANTS = ["Da mihi potentiam!", "Veni, cohortes malefici!"];
const CURSES = ["Curses - more fungi!", "Blast - fungi again!"];
const CAST_ANIMATION = 811; // human_casting
const CAST_GRAPHIC = 99, CAST_GRAPHIC_HEIGHT = 92; // firestrike_casting
const FLAME_SOUND = 229; // zamorak_flame
/** firestrike_travel. It lands sooner the nearer the tile; its heights are the packet's 140 and 5, in fours. */
const BOLT = { id: 100, start: 50, end: { 2: 76, 3: 86 }, startHeight: 35, endHeight: 1.25 };
const LANDING_GRAPHIC = 78; // zamorak_flame
const FUNGUS = { type: 10, rotation: 1, sound: 2581 }; // summoned_nastyfungus, pick
const SMOKE = { graphic: 188, sound: 1930 }; // smokepuff_large, smokepuff
const SOUND_RADIUS = 5;
/** The creatures by name in NpcIdentifiers: their words, the sound they come with, and the animation they fall apart with. */
const CREATURES = [
  { npc: "ZOMBIE_45", says: "DUUUHHH", sound: 905, fall: 5587 },
  { npc: "SKELETON_21", says: "Krrrrsssss", sound: 902, fall: 5527 },
  { npc: "GHOST_15", says: "OooOOOooooOOOOooo", sound: 903, fall: 5546 },
  { npc: "SKELETON_MAGE_2", says: "Krrrrsssss", sound: 904, fall: 5527 },
];

/** Every tile he was seen to cast at, from his own. */
const OFFSETS = [];
for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++) if (Math.max(Math.abs(x), Math.abs(y)) >= 2) OFFSETS.push([x, y]);

let api = null, core = null;

const pick = (list, random) => list[Math.floor(random() * list.length)];

function soundAt(soundId, tile) {
  core.Sounds.playAreaSound({ soundId, x: tile.getX(), y: tile.getY(), level: tile.getZ(), radius: SOUND_RADIUS });
}

function graphicAt(id, tile) {
  const graphic = new core.Graphic(id);
  core.World.forEachNetworkPlayer((viewer) => {
    if (viewer.getPrivateArea() === null && tile.isViewableFromWithin(viewer.getLocation(), 15)) viewer.getPacketSender().sendGraphic(graphic, tile);
  });
}

function findMalignius() {
  const { Location, NpcIdentifiers, World } = core;
  return World.getNpcsNear(new Location(...HOME), FIND_RADIUS).find((npc) => npc.getId() === NpcIdentifiers.MALIGNIUS_MORTIFER) ?? null;
}

/** Casts at a tile near him: what is under way until it is all gone, or null. `random`: 0 up to 1. */
function cast(random) {
  const malignius = findMalignius();
  if (!malignius) return null;
  const from = malignius.getLocation().clone();
  const tiles = OFFSETS.map(([x, y]) => from.transform(x, y))
    .filter((tile) => !core.RegionManager.blocked(tile, null) && !core.ObjectManager.existsLocation(tile));
  if (!tiles.length) return null;
  const tile = pick(tiles, random);
  malignius.forceChat(pick(CHANTS, random));
  malignius.performAnimation(new core.Animation(CAST_ANIMATION));
  malignius.performGraphic(core.Graphic.atHeight(CAST_GRAPHIC, CAST_GRAPHIC_HEIGHT));
  malignius.setPositionToFace(tile);
  soundAt(FLAME_SOUND, from);
  new core.Projectile(from, tile, null, BOLT.id, BOLT.start, BOLT.end[from.getDistance(tile)], BOLT.startHeight, BOLT.endHeight, null)
    .withAngle(0).withProgress(0).sendProjectile();
  return { malignius, tile, age: 0, creature: null, npc: null, fungus: null };
}

function land(summons, random) {
  const { malignius, tile } = summons;
  graphicAt(LANDING_GRAPHIC, tile);
  // Asked again as it lands: a fungus would take away a fire lit there since the cast.
  if (random() < 0.5 && !core.ObjectManager.existsLocation(tile)) {
    summons.fungus = new core.GameObject(core.ObjectIdentifiers.FUNGUS_4, tile.clone(), FUNGUS.type, FUNGUS.rotation, null);
    core.ObjectManager.register(summons.fungus, true);
    soundAt(FUNGUS.sound, tile);
    malignius.forceChat(pick(CURSES, random));
    return;
  }
  summons.creature = pick(CREATURES, random);
  summons.npc = api.spawnNpc({ id: core.NpcIdentifiers[summons.creature.npc], x: tile.getX(), y: tile.getY(), z: tile.getZ(), wanderRadius: 0 });
  if (summons.npc) {
    summons.npc.__skipDefaultRespawn = true; // nobody can attack it; one killed some other way stays gone
    summons.npc.forceChat(summons.creature.says);
  }
  soundAt(summons.creature.sound, tile);
}

/** A tick of what he summoned; false once nothing of it is left to do. */
function step(summons, random) {
  const { npc, creature, fungus } = summons;
  switch (++summons.age) {
    case LAND_AT:
      land(summons, random);
      break;
    case FOLLOW_AT:
      npc?.setFollowing(summons.malignius);
      break;
    case FALL_AT:
      if (!npc) break;
      npc.performAnimation(new core.Animation(creature.fall));
      break;
    case GONE_AT:
      if (fungus) core.ObjectManager.deregister(fungus, true);
      if (!npc) return false;
      summons.tile = npc.getLocation().clone();
      api.removeNpc(npc);
      break;
    case SMOKE_AT:
      graphicAt(SMOKE.graphic, summons.tile);
      soundAt(SMOKE.sound, summons.tile);
      return false;
  }
  return true;
}

/** His round, a call a tick: a cast every CAST_EVERY of them. */
function createRound(random) {
  let clock = 0, summons = null;
  return () => {
    if (summons && !step(summons, random)) summons = null;
    if (++clock % CAST_EVERY === 0) summons = cast(random);
  };
}

function start() {
  const { Task, TaskManager } = core;
  const round = createRound(Math.random);
  TaskManager.submit(new (class SummoningTask extends Task {
    constructor() {
      super(1, null, false);
    }
    execute() {
      round();
    }
  })());
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  api.onServerStartup(start);
}

module.exports = {
  name: "MaligniusSummons",
  description: "Malignius Mortifer raises creatures and fungi by his wizards west of Port Sarim.",
  members: false,
  register: attach,
  _test: { createRound, findMalignius, CAST_EVERY, OFFSETS, CREATURES, CHANTS, CURSES },
};
