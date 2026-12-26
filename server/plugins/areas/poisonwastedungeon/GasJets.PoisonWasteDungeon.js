"use strict";

/**
 * The Poison Waste Dungeon's gas jets (the map's pog_cave_gas_jet), as rsprox.net 1694 (revision 226, normal world 367,
 * ticks 3929-4067) has them: every 15 ticks all of them blow at once, each turning into pog_cave_gas_jet_anim (its own
 * animation; it blocks the tile) with the area sound pog_gas_jet at it, and three ticks later they go back without a sound.
 * Somebody standing on a jet as it blows, where they ended the tick before, is hit (tick 3989: they run off it that tick
 * and are hit all the same): "A jet of hot and sulphurous gas blasts into your face!", "Ouch!", pog_sulphur_jet and a hit
 * with their own hurt voice. Standing beside one is safe (tick 4004). The Wiki (The Path of Glouphrie, Trivia) has the
 * jets damaging players in Old School.
 *
 * Ours: the jets blow while anybody is in the dungeon, the first 15 ticks after the first comes in (live's phase is not
 * recorded); every burst hits 19, the one recorded hit (on 95 of 99 Hitpoints), the formula being unknown; and somebody put
 * onto a jet while it is still blowing (only a teleport can: the blowing jet blocks its tile) is hit too, once a burst.
 */
const PlayerHitSounds = require("../../combat/PlayerHitSounds.plugin");

const JET = 49761; // pog_cave_gas_jet
const BLOWING_JET = 49762; // pog_cave_gas_jet_anim
const JET_PLANE = 1;
const CYCLE_TICKS = 15;
const BLOW_TICKS = 3;
const GAS_AREA_SOUND = 7507; // pog_gas_jet
const GAS_AREA_SOUND_RADIUS = 5;
const BLAST_SOUND = 7492; // pog_sulphur_jet
const DAMAGE = 19;
const MESSAGE = "<col=e00a19>A jet of hot and sulphurous gas blasts into your face!";
const OUCH = "Ouch!";

let core = null;
/** The jets' tiles ("x,y") and the loc now standing on each, found once the dungeon's map is loaded. */
let jets = null;
let cycle = null;

const tileKey = (location) => `${location.getX()},${location.getY()}`;

/** The map's jets in the dungeon's squares. */
function findJets(squares) {
  const found = new Map();
  for (const [x, y] of squares) {
    core.RegionManager.loadMapFiles(x * 64, y * 64, false);
    for (const object of core.MapObjects.mapObjects.inArea(x * 64, y * 64, x * 64 + 63, y * 64 + 63, JET_PLANE)) {
      if (object.getId() === JET && object.getPrivateArea() == null && object.getOwner() == null) {
        found.set(tileKey(object.getLocation()), object);
      }
    }
  }
  return found;
}

/** One loc_add_change for the players who see the tile, as live sends it. */
function swapAll(id, sound) {
  for (const [key, object] of jets) {
    const at = object.getLocation();
    const next = new core.GameObject(id, at, object.getType(), object.getFace(), null);
    core.ObjectManager.replaceInPlace(object, next);
    jets.set(key, next);
    if (sound) {
      core.Sounds.playAreaSound({ soundId: sound, x: at.getX(), y: at.getY(), level: JET_PLANE, loops: 1, radius: GAS_AREA_SOUND_RADIUS });
    }
  }
}

function scald(player) {
  player.sendMessage(MESSAGE);
  player.forceChat(OUCH);
  player.getPacketSender().sendSound(BLAST_SOUND, 1, 0);
  const hit = new core.HitDamage(DAMAGE, core.HitMask.RED).onApplied((taken) => {
    if (taken > 0) PlayerHitSounds.playOwnHurtSound(player);
  });
  player.getCombat().getHitQueue().addPendingDamage([hit]);
}

/** Every 15 ticks the jets blow for three; it ends once nobody is left in the dungeon and the jets are still. */
function createCycle(area) {
  return new (class GasJetCycle extends core.Task {
    constructor() {
      super(1, false);
      this.ticks = 0;
      this.scalded = new Set();
    }

    execute() {
      const phase = ++this.ticks % CYCLE_TICKS;
      if (phase === 0) {
        this.scalded.clear();
        swapAll(BLOWING_JET, GAS_AREA_SOUND);
      } else if (phase === BLOW_TICKS) {
        swapAll(JET, null);
      }
      // Before anybody moves this tick, so where they stood as the jet blew.
      if (phase < BLOW_TICKS && this.ticks >= CYCLE_TICKS) {
        for (const player of area.getPlayers()) {
          const at = player.getLocation();
          if (!player.isRegistered() || player.getHitpoints() <= 0 || player.getPrivateArea() != null
            || at.getZ() !== JET_PLANE || !jets.has(tileKey(at)) || this.scalded.has(player)) continue;
          this.scalded.add(player);
          scald(player);
        }
      } else if (area.getPlayers().length === 0) {
        this.stop();
      }
    }

    stop() {
      super.stop();
      if (cycle === this) cycle = null;
    }
  })();
}

/** Called as somebody comes into the dungeon: the jets start blowing if they were not already. */
function start(area, squares) {
  if (cycle) return;
  if (!jets) {
    const found = findJets(squares);
    if (found.size === 0) return;
    jets = found;
  }
  cycle = createCycle(area);
  core.TaskManager.submit(cycle);
}

function attach(api) {
  core = api.core;
}

module.exports = { attach, start };
