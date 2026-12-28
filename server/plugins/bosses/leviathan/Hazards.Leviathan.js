const Common = require("./Common.Leviathan");
const Model = require("./Model.Leviathan");
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
const ADJACENT = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, -1], [-1, 1]];
/**
 * Where a roar's rock shoves a player: south-west (rsprox, 18 of 18), or west with a rock lying south-west (2 of 2).
 * No recording has both taken: the order after them is ours.
 */
const SHOVES = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];

class Hazards {
  constructor(fight) {
    this.fight = fight;
    this.session = fight.session;
    this.blockers = new Set();
    /** The tick each tile's last thrown roar rock lands. */
    this.falling = new Map();
    this.smokeCover = new Set();
    this.objects = new Map();
    this.originalClip = new Map();
    /** Every tile of the arena a player can stand on. */
    this.floor = this.walkable();
    /**
     * Where a rock falls that isn't aimed: no further than ten tiles from the centre, the arena's edges included. All
     * 303 of these tiles got one of the 17,976 recorded rocks, and no other tile did (rsprox 100, 550, 555, 788, 1703,
     * 1750, 1751, 1754, 3285).
     */
    const { centre, looseRocks } = Common.data.arena, none = new Set(looseRocks.none.map(Model.key));
    this.looseRockTiles = [...this.floor].filter(key => !none.has(key)).map(key => key.split(',').map(Number))
      .filter(at => Model.distance(at, centre) <= looseRocks.reach);
    this.pathfinder = null;
    this.tornado = null;
    this.pathCentre = null;
    this.pathNext = null;
    this.firstRoar = true;
  }
  /** The tiles a player's own steps can take them to from where they climb in, west to east. Open tiles nobody can reach lie out in the water. */
  walkable() {
    const { west, east, south, north } = Common.data.arena, { RegionManager } = Common.core;
    const start = Common.data.site.arenaArrival.slice(0, 2), reached = new Set([Model.key(start)]), todo = [start];
    for (const at of todo) for (const [dx, dy] of ADJACENT) {
      const next = [at[0] + dx, at[1] + dy], key = Model.key(next);
      if (reached.has(key) || next[0] < west || next[0] > east || next[1] < south || next[1] > north) continue;
      if (!RegionManager.canMovestart(this.session.tile(at), this.session.tile(next), 1, 1, this.session.area)) continue;
      reached.add(key);
      todo.push(next);
    }
    return new Set(todo.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(Model.key));
  }
  playerTile() { return this.session.sourceTile(this.fight.player.getLocation()).slice(0, 2); }
  open(tile) { return this.floor.has(Model.key(tile)) && !this.blockers.has(Model.key(tile)); }
  /** A roar rock is on its way to this tile, the tick it lands included. */
  coming(tile) { return this.falling.get(Model.key(tile)) >= this.fight.tick; }
  /** Live throws no rock at a tile that holds one or has one coming (none of 16,909: rsprox 100, 550, 555, 1750, 1751, 1754). */
  taken(tile) { return this.blockers.has(Model.key(tile)) || this.coming(tile); }
  nearPool(at = this.playerTile()) {
    return Model.distance(at, Common.data.arena.centre) <= 6 && ADJACENT.some(([dx, dy]) =>
      !this.floor.has(Model.key([at[0] + dx, at[1] + dy])));
  }
  graphic(tile, name) { Common.tileGraphic(this.fight.player, this.session.area, tile, name); }
  place(tile, rotation = 0) {
    const key = Model.key(tile);
    if (!this.floor.has(key) || this.blockers.has(key)) return false;
    const { GameObject, ObjectManager, RegionManager } = Common.core;
    const at = this.session.tile(tile);
    const before = this.session.area.getClip(at);
    this.originalClip.set(key, before);
    const object = new GameObject(Common.ids.locs.debris, at, 10, rotation, this.session.area);
    ObjectManager.register(object, true);
    RegionManager.addClipping(at.getX(), at.getY(), at.getZ(), RegionManager.BLOCKED_TILE, this.session.area);
    this.objects.set(key, object);
    this.blockers.add(key);
    return true;
  }
  drop(tile, permanent = true, delay = Common.data.inferred.debrisFlightTicks) {
    if (!this.floor.has(Model.key(tile))) return;
    const target = [...tile];
    const smokeRock = permanent && !this.fight.awakened;
    if (!this.fight.awakened) Common.tileProjectile(this.fight, target, delay, smokeRock ? 'smokeBoulder' : 'debris');
    else this.graphic(target, "debris");
    this.fight.at(delay, () => {
      if (!this.fight.alive()) return;
      this.graphic(target, smokeRock ? 'smokeBoulderImpact' : this.fight.awakened ? 'debrisImpact' : 'lightning');
      if (Model.key(this.playerTile()) === Model.key(target)) Common.damage(this.fight, Common.random(0, Common.data.damage.debris));
      if (permanent && this.place(target)) this.smokeCover.add(Model.key(target));
    });
  }
  dropRoar(tile) {
    if (!this.floor.has(Model.key(tile))) return;
    const target = [...tile], rotation = Common.random(0, 3);
    // The falling-stay animation includes its own impact. Its variant matches
    // the permanent rubble rotation; roar rocks are not smoke-bomb projectiles.
    Common.tileGraphic(this.fight.player, this.session.area, target, `roarRubble${rotation}`, Common.data.roar.graphicDelayCycles);
    this.falling.set(Model.key(target), this.fight.tick + Common.data.roar.flightTicks);
    this.fight.at(Common.data.roar.flightTicks, () => {
      if (!this.fight.alive()) return;
      this.rockSounds(target);
      this.strike(Model.key(target));
      this.place(target, rotation);
    });
  }
  /**
   * The rocks that shatter as they land, all over the arena (2475/2476 at 20, 50 or 80 client cycles) beside
   * the rocks that stay. Only the staying ones block and shove; both hurt who stands under them. The awakened
   * boss drops as many as in one of its 38 recorded falls, each as likely: 9 to 32, 19.4 on average (rsprox 100,
   * 788, 1751, 3285). The ordinary boss and the quest's drop 11 to 30, narrower than the 7 to 38 recorded in the
   * ordinary boss's 763 falls; 720 of those lie within 11 to 30.
   */
  fallingBreaks() {
    const { min, max, delays } = Common.data.roar.fallingBreaks, recorded = this.fight.stats.fallingBreakCounts;
    const tiles = this.looseRockTiles.filter(at => !this.taken(at)).map(Model.key);
    for (let n = recorded ? Common.pick(recorded) : Common.random(min, max); n > 0 && tiles.length; n--) {
      const [key] = tiles.splice(Common.random(0, tiles.length - 1), 1), delay = Common.pick(delays);
      Common.tileGraphic(this.fight.player, this.session.area, key.split(',').map(Number), `fallingBreak${Common.random(0, 1)}`, delay);
      this.breakOver(key, delay);
    }
  }
  /** Every rock that lands while the boss lives is heard (rsprox 1703, 222 of 222; the boss after the quest: six recordings, 12,065). */
  rockSounds(tile) {
    for (const name of ["rockLandRumble", "rockLand"])
      Common.areaSound(this.fight.player, this.session.area, tile, name, Common.data.sounds.rockLandRadius);
  }
  /** A shattering rock's landing: seven ticks for the recorded delay of 50, a tick either way for the other two. */
  breakOver(key, delay) {
    const { flightTicks, graphicDelayCycles } = Common.data.roar;
    const ticks = flightTicks + Math.round((delay - graphicDelayCycles) / 30);
    this.falling.set(key, this.fight.tick + ticks);
    this.fight.at(ticks, () => {
      if (!this.fight.alive()) return;
      this.rockSounds(key.split(',').map(Number));
      this.strike(key);
    });
  }
  /**
   * A roar's rock lands on `key`: it hits a player who stood there when the tick began, not one who steps on as it
   * lands (rsprox 100, 550, 555, 1750, 1751 and 1754: 31 of 31 and 0 of 2). Both kinds deal 17 to 22 there (29 of
   * 31, the other two to a player on 1 hitpoint); the quest's one recorded hit is 18 (rsprox 1703, tick 8576).
   */
  strike(key) {
    if (Model.key(this.playerTile()) !== key) return;
    const [min, max] = this.fight.stats.rockHit ?? [0, Common.data.damage.debris];
    Common.sound(this.fight.player, "rubbleImpact", Common.data.sounds.rubbleImpactDelay);
    Common.damage(this.fight, Common.random(min, max), true, "You took damage from the falling rubble.");
  }
  /**
   * Nobody is left standing in a rock: once a tick's rocks are down, a player on a tile one took slides off it and
   * drops their target (rsprox, 20 of 20). The Wiki has the smoke attack's boulders do it too, "into a random valid tile
   * surrounding it". The quest's recording never shows one landing on the player, so its fight leaves them there.
   *
   * Rocks can close off a tile. Only those with the most room are taken, which is ours: all 20 recorded shoves went where
   * nothing was closed off.
   */
  shove() {
    const { player, quest } = this.fight, from = this.playerTile(), key = Model.key(from);
    if (quest || !this.blockers.has(key)) return;
    const free = SHOVES.filter(([dx, dy]) => this.open([from[0] + dx, from[1] + dy]));
    if (!free.length) return;
    const rooms = free.map(([dx, dy]) => this.room([from[0] + dx, from[1] + dy])), most = Math.max(...rooms);
    const best = free.filter((_, i) => rooms[i] === most);
    Common.shove(player, this.smokeCover.has(key) ? Common.pick(best) : best[0], from);
  }
  /** How many tiles a player can walk to from this one, past the rocks. */
  room(from) {
    const seen = new Set([Model.key(from)]), tiles = [from];
    for (const [x, y] of tiles) for (const [dx, dy] of ADJACENT) {
      const to = [x + dx, y + dy];
      if (seen.has(Model.key(to)) || !this.open(to) || dx && dy && !(this.open([x + dx, y]) && this.open([x, y + dy]))) continue;
      seen.add(Model.key(to));
      tiles.push(to);
    }
    return seen.size;
  }
  roar() {
    const tile = this.playerTile();
    // Two players still stand on a rock's tile, the quest's and one with rocks all round. It doesn't spare them the next.
    if (!this.coming(tile)) this.dropRoar(tile);
    if (this.fight.awakened) for (const [dx, dy] of ADJACENT.slice(0, 4)) {
      const side = [tile[0] + dx, tile[1] + dy];
      if (!this.taken(side)) this.dropRoar(side);
    }
    // The first roar's side debris previews which alternating special comes first.
    if (this.firstRoar) {
      this.firstRoar = false;
      for (const [west, south, east, north] of Common.data.roar.tellRegions[this.fight.nextSpecial]) {
        const free = [];
        for (let x = west; x <= east; x++) for (let y = south; y <= north; y++) if (!this.taken([x, y])) free.push([x, y]);
        if (free.length) this.dropRoar(Common.pick(free));
      }
    }
    this.fallingBreaks();
  }
  lightning() {
    const fight = this.fight, { inferred } = Common.data;
    // Normal Wiki and 2024 footage measure this envelope from the applied rear
    // punishment, where beginSpecial is called. Frame-derived boundaries retain
    // a one-tick uncertainty; see the evidence ledger, not packet-exact claims.
    const schedule = fight.awakened ? {
      firstWarningTicks: 1, pulses: inferred.lightningDurationTicks,
      endAnimationTicks: inferred.lightningDurationTicks + inferred.lightningDelayTicks + 1,
      endTicks: inferred.lightningDurationTicks + inferred.lightningDelayTicks + 1,
    } : Common.data.normalLightning;
    Common.animate(fight.boss, "lightning");
    if (schedule.loopStartTicks) fight.at(schedule.loopStartTicks, () => {
      if (fight.alive() && fight.special === 'lightning') Common.animate(fight.boss, 'lightningLoop');
    });
    for (let pulse = 0; pulse < schedule.pulses; pulse++) fight.at(schedule.firstWarningTicks + pulse, () => {
      if (!fight.alive() || fight.special !== "lightning") return;
      const target = this.playerTile();
      this.graphic(target, "lightningGround");
      const delay = fight.player.getHitpoints() <= 25 ? Math.max(1, inferred.lightningDelayTicks - 1) : inferred.lightningDelayTicks;
      fight.at(delay, () => {
        if (!fight.alive()) return;
        this.graphic(target, "lightning");
        if (Model.key(this.playerTile()) === Model.key(target)) Common.damage(fight, Common.random(0, Common.data.damage.lightning));
      });
      if (fight.awakened) {
        const tiles = this.looseRockTiles.filter(at => Model.distance(at, Common.data.arena.centre) > 6);
        if (tiles.length) this.drop(Common.pick(tiles), false, delay);
      }
    });
    if (!fight.awakened) {
      // Ordinary clips show five separated cyan trajectories per repeated
      // burst, with an approximately six-tick cadence/eight-tick flight. The
      // filmed boundary uncertainty and unmeasured arc are in the ledger.
      for (let tick = schedule.firstWarningTicks; tick < schedule.firstWarningTicks + schedule.pulses; tick += schedule.sideIntervalTicks)
        fight.at(tick, () => {
          if (!fight.alive() || fight.special !== 'lightning') return;
          const tiles = this.looseRockTiles.filter(at => !this.nearPool(at));
          if (tiles.length) for (let orb = 0; orb < schedule.sideOrbs; orb++)
            this.drop(Common.pick(tiles), false, schedule.sideFlightTicks);
        });
    }
    fight.at(schedule.endAnimationTicks, () => {
      if (fight.alive() && fight.special === "lightning") Common.animate(fight.boss, "lightningEnd");
    });
    fight.at(schedule.endTicks, () => {
      if (fight.alive() && fight.special === "lightning") fight.endSpecial();
    });
  }
  smoke() {
    const fight = this.fight;
    // Only rocks landed during this rain shelter the subsequent blast. Roar
    // rubble and previous smoke waves remain collision blockers, not cover.
    this.smokeCover.clear();
    const schedule = fight.awakened ? {
      startTicks: 0, firstThrowTicks: 1, chargeTicks: 13, blastTicks: 13, endTicks: 13,
    } : Common.data.normalSmoke;
    if (schedule.startTicks) {
      Common.animate(fight.boss, 'roar');
      fight.at(schedule.startTicks, () => {
        if (fight.alive() && fight.special === 'smoke') Common.animate(fight.boss, 'smoke');
      });
    } else Common.animate(fight.boss, 'smoke');
    // Ten aimed rocks, one per tick, taking two ticks to reach the marked tile.
    for (let rock = 0; rock < 10; rock++) fight.at(schedule.firstThrowTicks + rock, () => {
      if (fight.alive() && fight.special === 'smoke') { Common.animate(fight.boss, "smokeLoop"); this.drop(this.playerTile()); }
    });
    // The five-tick explosion sequence charges before the visible blast and
    // finishes afterward. Starting it on the damage tick cut off both stages.
    fight.at(schedule.chargeTicks, () => {
      if (fight.alive() && fight.special === 'smoke') Common.animate(fight.boss, 'smokeBlast');
    });
    fight.at(schedule.blastTicks, () => {
      if (!fight.alive() || fight.special !== 'smoke') return;
      this.graphic(Common.data.arena.centre, "smoke");
      if (!Model.covered(Common.data.arena.centre, this.playerTile(), fight.awakened ? this.blockers : this.smokeCover))
        Common.damage(fight, Common.random(0, fight.stats.smokeMax));
    });
    fight.at(schedule.endTicks, () => {
      if (fight.alive() && fight.special === 'smoke') fight.endSpecial();
    });
  }
  choosePathCorner() {
    const corners = Common.data.arena.pathCorners;
    let index = corners.findIndex(([cx, cy]) => {
      // The registered normal actor can overlap neighboring rubble. Only its
      // centre tile selects another corner (Wiki test and original packets).
      if (!this.fight.awakened) return this.open([cx, cy]);
      for (let x = cx - 1; x <= cx + 1; x++) for (let y = cy - 1; y <= cy + 1; y++)
        if (!this.open([x, y])) return false;
      return true;
    });
    return index < 0 ? 0 : index;
  }
  /**
   * rsprox 227 (287/287 kills): with the enrage roar, spotanim 2298 at height 124 on the spawn
   * corner's centre and its four neighbours, at 0/30/60/90 cycles, three ticks before the actor.
   */
  telegraphPathfinder() {
    this.telegraphed = this.choosePathCorner();
    const [cx, cy] = Common.data.arena.pathCorners[this.telegraphed];
    const { height, delays } = Common.data.pathfinder.telegraph;
    for (const delay of delays) for (const [dx, dy] of [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0]])
      Common.tileGraphic(this.fight.player, this.session.area, [cx + dx, cy + dy], "aura", delay, height);
  }
  spawnPathfinder() {
    const corners = Common.data.arena.pathCorners;
    this.pathIndex = this.telegraphed ?? this.choosePathCorner();
    this.telegraphed = null;
    this.pathCentre = [...corners[this.pathIndex]];
    this.pathfinder = this.session.spawn(Common.ids.npcs.pathfinder, [this.pathCentre[0] - 1, this.pathCentre[1] - 1]);
    this.pathfinder?.setScriptedMovement(true);
    this.pathfinder?.setFlag(Common.core.NPC.WALK_THROUGH_ENTITIES_FLAG, true);
    this.pathNext = this.fight.tick + Common.data.pathfinder.spawnDelayTicks;
    this.pathfinder?.setFlag(IGNORE_CLIPPING_FLAG, true);
    this.pathDestination = (this.pathIndex + 1) % corners.length;
    if (this.pathfinder) Common.animate(this.pathfinder, 'pathfinderSpawn');
  }
  pathReady() { return !!this.pathfinder?.isRegistered?.(); }
  pathfinderCentre() {
    const origin = this.session.sourceTile(this.pathfinder.getLocation());
    return [origin[0] + 1, origin[1] + 1];
  }
  inAura() { return this.pathReady() && Model.inAura(this.pathfinderCentre(), this.playerTile(), this.fight.awakened); }
  // Awakened entry remains disabled: preserve its previous provisional pursuit.
  stepTornadoToward(from, to) {
    const dx = Math.sign(to[0] - from[0]), dy = Math.sign(to[1] - from[1]);
    const candidates = [[dx, dy], [dx, 0], [0, dy], ...ADJACENT].filter(([x, y]) => x || y)
      .map(([x, y]) => [from[0] + x, from[1] + y]);
    return candidates.find(at => this.open(at) && Model.distance(at, to) < Model.distance(from, to)) ?? from;
  }
  spawnTornado() {
    if (this.tornado) return;
    this.tornadoTile = [...Common.data.arena.tornadoSpawn];
    this.tornado = this.session.spawn(Common.ids.npcs.tornado, this.tornadoTile);
    this.tornado?.setScriptedMovement(true);
    this.tornado?.performGraphic(Common.graphic("tornado"));
    this.tornadoNext = this.fight.tick + Common.data.inferred.tornadoStepTicks;
    this.tornadoHitAt = 0;
  }
  process() {
    const fight = this.fight;
    // Native packets refresh a thirty-client-cycle tint while the player is
    // inside the registered actor's actual aura. Leaving simply lets it expire.
    if (this.inAura()) fight.player.tint(Common.data.pathfinder.auraTint);
    if (this.pathReady() && fight.tick >= this.pathNext) {
      this.pathCentre = this.pathfinderCentre();
      const corners = Common.data.arena.pathCorners;
      if (Model.key(this.pathCentre) === Model.key(corners[this.pathDestination]))
        this.pathDestination = (this.pathDestination + 1) % corners.length;
      const target = corners[this.pathDestination];
      // RSProx shows cardinal walk steps along this rectangle, including through
      // debris. Keep the ordinary walk update instead of an exact-move mask.
      const next = [this.pathCentre[0] + Math.sign(target[0] - this.pathCentre[0]),
        this.pathCentre[1] + Math.sign(target[1] - this.pathCentre[1])];
      const movement = this.pathfinder.getMovementQueue();
      movement.reset();
      movement.addSteps(this.session.tile([next[0] - 1, next[1] - 1]));
      this.pathCentre = next;
      this.pathNext = fight.tick + Common.data.pathfinder.stepTicks;
    }
    if (fight.awakened && fight.boss.getHitpoints() <= fight.stats.hitpoints / 2) this.spawnTornado();
    if (this.tornado && fight.tick >= this.tornadoNext) {
      this.tornadoTile = this.stepTornadoToward(this.tornadoTile, this.playerTile());
      this.tornado.exactMove(this.session.tile(this.tornadoTile));
      this.tornadoNext = fight.tick + Common.data.inferred.tornadoStepTicks;
    }
    if (this.tornado && Model.key(this.tornadoTile) === Model.key(this.playerTile()) && fight.tick >= this.tornadoHitAt) {
      Common.damage(fight, Common.data.damage.tornado);
      this.tornadoHitAt = fight.tick + Common.data.inferred.tornadoStepTicks;
    }
  }
  /**
   * After the kill, every rock crumbles where it lay: rsprox 227 (286/287 kills) swaps each rubble
   * loc for an invisible one with spotanim 2474 a tick after the boss is gone.
   */
  crumble() {
    const tiles = [...this.objects.keys()].map(key => key.split(',').map(Number));
    this.clearRubble();
    for (const at of tiles) Common.tileGraphic(this.fight.player, this.session.area, at, "rubbleCrumble");
  }
  clearRubble() {
    for (const [key, object] of this.objects) {
      Common.core.ObjectManager.deregister(object, true);
      this.session.area.setClip(object.getLocation(), this.originalClip.get(key));
    }
    this.objects.clear(); this.originalClip.clear(); this.blockers.clear(); this.smokeCover.clear();
  }
  clear() {
    this.clearRubble();
    this.clearActors();
  }
  clearActors() {
    for (const npc of [this.pathfinder, this.tornado]) if (npc) {
      if (npc.getPrivateArea() === this.session.area) this.session.area.remove(npc);
      Common.api.removeNpc(npc);
    }
    this.pathfinder = null; this.pathCentre = null; this.tornado = null;
    this.pathNext = null;
  }
}
module.exports = { Hazards };
