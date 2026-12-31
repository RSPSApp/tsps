const Common = require('./Common.Leviathan');
const { Fight } = require('./Fight.Leviathan');

/**
 * One player's visit to a copy of the island: its tiles, its tails and the fight with its clock. The
 * boss's own island (Site) and Desert Treasure II's lair (Quest) are both one.
 */
class Encounter {
  constructor(player, area) {
    this.player = player; this.area = area;
    this.awakened = false; this.ended = false; this.fight = null;
    this.previousNpcViewDistance = player.getNpcViewDistance();
    player.setNpcViewDistance(Math.max(this.previousNpcViewDistance, Common.data.npcViewDistance));
    this.tails = [];
  }
  tile(tile) { return Common.tile(this.area, tile); }
  sourceTile(tile) { return Common.sourceTile(this.area, tile); }
  spawn(id, tile) {
    const at = this.tile(tile), npc = Common.api.spawnNpc({ id, x: at.getX(), y: at.getY(), z: at.getZ(), owner: this.player, ownerOnly: true, wanderRadius: 0 });
    if (npc) { npc.__skipDefaultRespawn = true; this.area.add(npc); }
    return npc;
  }
  /** The tails round the island, those this copy has the water for. */
  spawnTails() {
    this.tails = Common.data.tails.filter(({ tile }) => this.area.contains(this.tile(tile))).map(({ npc, tile, face }) => {
      const tail = this.spawn(Common.ids.npcs[npc], tile);
      if (tail) {
        tail.setScriptedMovement(true);
        tail.getMovementQueue().setBlockMovement(true);
        tail.setFace(Common.core.Direction[face]);
      }
      return tail;
    }).filter(Boolean);
  }
  biteTails() {
    for (const tail of this.tails) {
      const entry = Common.data.tails.find(entry => Common.ids.npcs[entry.npc] === tail.getId());
      if (tail.isRegistered() && entry) Common.animate(tail, entry.bite);
    }
  }
  /** The tails rear up with the boss's stun/roar on every wound-hit special (seq 10304/10305/10306). */
  stunTails() {
    for (const tail of this.tails) {
      const entry = Common.data.tails.find(entry => Common.ids.npcs[entry.npc] === tail.getId());
      if (tail.isRegistered() && entry) Common.animate(tail, entry.stun);
    }
  }
  start() {
    if (this.ended || this.fight && !this.fight.over) return;
    this.fight?.stop();
    const fight = new Fight(this); this.fight = fight; fight.start();
    const { Task, TaskManager } = Common.core;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, null, false); }
      execute() {
        if (fight.stopped || fight.session.ended || fight.session.fight !== fight) { this.stop(); return; }
        fight.process();
      }
    })());
  }
}
module.exports = { Encounter };
