/**
 * The Sand Snake's chamber under the Crabclaw Caves: the player's own copy of the map, with Artur and the snake in it.
 *
 * rsprox.com d174517363d44f45a4cc72e23763a6b9 ticks 2267-2400 and 8d60194028b5415c94bb8c95f77d07ad ticks 1067-1195: planes 0-2 of
 * 1664-1727 by 9728-9775 are copied (`rebuild_region`), the player lands on 1677,9747, Artur (7899) is on 1681,9752 and the
 * snake (7903) on 1696,9754. Both wander. The snake lets a player west of the rocks be, six tiles from it, and comes for one
 * who has climbed over them, whatever their combat level (92 against its 36). It is gone, and the quest moves on, two ticks
 * after its death animation. A teleport leaves the copy.
 *
 * Ours, for want of a public recording: a player who logs out or dies there is put, or has their grave, by the tunnel
 * entrance above; and one who comes back finds a new snake, unhurt, until it has been killed for Artur. Both recordings speak to
 * him before they climb the rocks, so what a player who goes on without him meets is not known: here nothing stops them, but
 * the quest does not move for that kill, and there is a snake again once he has asked (`needSnake`).
 */
const CHUNK = 8;
const SOURCE = { x: 1664, y: 9728, chunksX: 8, chunksY: 6, planes: 3 };
const LANDING = [1677, 9747];
const ARTUR = { tile: [1681, 9752], wanderRadius: 2 };
const SNAKE = { tile: [1696, 9754], wanderRadius: 7 };
/** The first column past the rocks at 1687,9755. */
const PAST_THE_ROCKS_X = 1688;
const SUBTERRANEA = 517;

module.exports = function createChamber(api, { arturId, snakeId, top, inhabitants, onSnakeDead }) {
  const { TemplatedInstanceArea } = api.core;
  /** Player -> the chamber they are in. */
  const chambers = new Map();

  class SandSnakeChamber extends TemplatedInstanceArea {
    constructor(owner) {
      super(SOURCE.chunksX, SOURCE.chunksY);
      this.owner = owner;
      this.artur = null;
      this.snake = null;
      for (let plane = 0; plane < SOURCE.planes; plane++) {
        for (let x = 0; x < SOURCE.chunksX; x++) {
          for (let y = 0; y < SOURCE.chunksY; y++) {
            this.setChunk(plane, x, y, { sourceChunkX: SOURCE.x / CHUNK + x, sourceChunkY: SOURCE.y / CHUNK + y, sourcePlane: plane, rotation: 0 });
          }
        }
      }
    }

    getName() { return "Crabclaw Caves"; }

    /** The cave's own track goes on (d1745173 tick 2267). */
    getMusicTrack() { return SUBTERRANEA; }

    /** The copy of a tile of the caves. */
    copyOf([x, y]) { return this.tile(x - SOURCE.x, y - SOURCE.y, 0); }

    /** The snake hunts by its own rule below, from nine tiles off, not by the usual range, sight and combat level. */
    npcAggression() { return false; }

    process(mobile) {
      if (mobile !== this.owner || !this.snake) return;
      // A death the engine credits to nobody has no death event: the snake is gone all the same.
      if (this.snake.getHitpoints() <= 0) {
        if (!this.snake.isRegistered()) snakeDied(this);
        return;
      }
      const pastTheRocks = mobile.getLocation().getX() - this.getBaseX() + SOURCE.x >= PAST_THE_ROCKS_X;
      if (pastTheRocks && mobile.getHitpoints() > 0 && !this.snake.getCombat().getTarget()) this.snake.getCombat().attack(mobile);
    }

    postLeave(mobile, logout) {
      if (mobile === this.owner) {
        chambers.delete(mobile);
        // Before the save: the copy is gone by the next login.
        if (logout) mobile.setLocation(top.clone());
      }
      super.postLeave(mobile, logout);
    }
  }

  function snakeDied(chamber) {
    chamber.snake = null;
    onSnakeDead(chamber.owner);
  }

  function place(chamber, id, { tile, wanderRadius }) {
    const at = chamber.copyOf(tile);
    const npc = api.spawnNpc({ id, x: at.getX(), y: at.getY(), z: 0, wanderRadius, owner: chamber.owner, ownerOnly: true });
    if (npc) chamber.add(npc);
    return npc;
  }

  /** Down the rope: into a copy of their own. */
  function enter(player) {
    const chamber = new SandSnakeChamber(player);
    chamber.enter(player);
    player.moveTo(chamber.copyOf(LANDING));
    chambers.set(player, chamber);
    const { artur, snake } = inhabitants(player);
    if (artur) chamber.artur = place(chamber, arturId, ARTUR);
    if (snake) chamber.snake = place(chamber, snakeId, SNAKE);
  }

  /** Artur has asked for the snake: a new one, if the player has killed it already. */
  function needSnake(player) {
    const chamber = chambers.get(player);
    if (chamber && !(chamber.snake?.getHitpoints() > 0)) chamber.snake = place(chamber, snakeId, SNAKE);
  }

  /** However it dies, a ring of recoil included (Wiki, 16 November 2017), it is the owner's kill: nobody else can be there. */
  function handleNpcDeath({ npc }) {
    for (const chamber of chambers.values()) {
      if (chamber.snake === npc) return snakeDied(chamber);
    }
  }

  function graveAbove(request) {
    if (chambers.has(request.player)) request.tile = { x: top.getX(), y: top.getY(), z: top.getZ() };
  }

  /** A save from before the chamber was a copy: its place on the map is nobody's now. */
  function recover({ player }) {
    const at = player.getLocation();
    if (at.getX() >= 1672 && at.getX() <= 1703 && at.getY() >= 9742 && at.getY() <= 9764 && !player.getPrivateArea()) player.moveTo(top.clone());
  }

  return {
    enter, needSnake, handleNpcDeath, graveAbove, recover,
    isIn: (player) => chambers.has(player),
    /** Whether `npc` is the Artur of the player's chamber. */
    isArtur: (player, npc) => npc != null && chambers.get(player)?.artur === npc,
  };
};
