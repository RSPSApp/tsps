/**
 * The Great Brain Robbery: the player's own copy of the monastery for the fight. The Wiki has it as an instance with
 * only Mi-Gor inside, and the Quest Helper guide knows its last fight steps by the instance.
 *
 * The recording is in one as well (RSProx 20261225T122747-4522a0d, ticks 3479-3630). Ours: the copy is the whole map square
 * (59, 44) around the monastery.
 */
const CHUNKS = 8; // a map square a side
const SOURCE = { x: 3776, y: 2816 };
/** The wall between the nave and the library (multilocs 22100-22102, varbit 3404), which the Barrelchest comes through. */
const WALL = [[3817, 2843], [3817, 2844], [3817, 2845]];

/** Every instance is far past the real map's last tile. */
const INSTANCES_FROM_X = 8192;

/**
 * The area class. `owner` is the player; `fighting()` says whether the Barrelchest is out: he then waits for a player
 * who steps out ("simply exit and then re-enter the monastery after the fight begins", Wiki). `ready()` says whether anybody
 * may attack yet: he stands there for some ticks while Mi-Gor still talks. `left(logout)` runs whenever the
 * player is out of the copy, by a teleport, a death or a logout too, and `closed()` when it goes, with everything in it.
 */
function defineMonastery({ TemplatedInstanceArea, Location }) {
  return class GreatBrainRobberyMonastery extends TemplatedInstanceArea {
    constructor({ owner, fighting, ready, left, closed }) {
      super(CHUNKS, CHUNKS);
      this.owner = owner;
      this.fighting = fighting;
      this.ready = ready;
      this.left = left;
      this.closed = closed;
      for (let plane = 0; plane < 4; plane++) {
        for (let x = 0; x < CHUNKS; x++) {
          for (let y = 0; y < CHUNKS; y++) {
            this.setChunk(plane, x, y, { sourceChunkX: SOURCE.x / 8 + x, sourceChunkY: SOURCE.y / 8 + y, sourcePlane: plane, rotation: 0 });
          }
        }
      }
    }

    getName() {
      return "Harmony Island monastery (The Great Brain Robbery)";
    }

    canAttack() {
      return this.ready() ? null : false;
    }

    /** Broken, it no longer stops anybody: he walks out of it (3522). */
    breakWall() {
      for (const [x, y] of WALL) this.setClip(this.fromMap(new Location(x, y, 0)), 0);
    }

    /** The copy's tile for one of the real monastery. */
    fromMap(location) {
      return this.tile(location.getX() - SOURCE.x, location.getY() - SOURCE.y, location.getZ());
    }

    /** Whether a tile is in this copy. */
    holds(location) {
      const x = location.getX() - this.getBaseX(), y = location.getY() - this.getBaseY();
      return x >= 0 && y >= 0 && x < CHUNKS * 8 && y < CHUNKS * 8;
    }

    /** The real monastery's tile for one of the copy. */
    toMap(location) {
      return new Location(location.getX() - this.getBaseX() + SOURCE.x, location.getY() - this.getBaseY() + SOURCE.y, location.getZ());
    }

    postLeave(mobile, logout) {
      if (mobile === this.owner) this.left(logout);
      if (mobile === this.owner && !logout && this.fighting()) this.remove(mobile);
      else super.postLeave(mobile, logout);
    }

    destroy() {
      if (this.isDestroyed()) return;
      super.destroy();
      this.closed();
    }
  };
}

module.exports = { defineMonastery, INSTANCES_FROM_X };
