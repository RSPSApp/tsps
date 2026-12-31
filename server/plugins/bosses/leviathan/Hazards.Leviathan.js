const Common = require("./Common.Leviathan");
const Model = require("./Model.Leviathan");
const IGNORE_CLIPPING_FLAG = "movement:ignore-clipping";
const ADJACENT = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, -1], [-1, 1]];
/**
 * Where a roar's rock shoves a player: south-west (rsprox, 18 of 18), or west with a rock lying south-west (2 of 2).
 * No recording has both taken: the order after them is ours.
 */
const SHOVES = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
/**
 * Smoke blast explosion octant from the centre (dx,dy): 1 E, 2 SE, 3 S, 4 SW, 5 W, 6 NW, 7 N, 8 NE.
 * Matches all 309 recorded blast tiles; boundaries are the diagonal tile ratios 2:1 with the one-sided
 * inclusion live shows (e.g. (4,2) east but (4,-2) south-east).
 */
function blastOctant(dx, dy) {
  if (dx > 0 && dy >= 0) return dx >= 2 * dy ? 1 : dy > 2 * dx ? 7 : 8;
  if (dx > 0 && dy < 0) { const b = -dy; return dx > 2 * b ? 1 : b >= 2 * dx ? 3 : 2; }
  if (dx < 0 && dy > 0) { const a = -dx; return a > 2 * dy ? 5 : dy >= 2 * a ? 7 : 6; }
  if (dx < 0 && dy < 0) { const a = -dx, b = -dy; return a >= 2 * b ? 5 : b > 2 * a ? 3 : 4; }
  if (dx === 0) return dy > 0 ? 7 : 3;
  return dx > 0 ? 1 : 5;
}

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
    this.tornadoTile = null;
    this.tornadoNext = 0;
    this.tornadoHidden = false;
    this.tornadoModel = null;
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
  graphic(tile, name, delay = 0) { Common.tileGraphic(this.fight.player, this.session.area, tile, name, delay); }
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
  showTransientLoc(object, id) {
    // Packet-only: no world/area registration and no clipping mutation. The following real rubble
    // packet replaces this transient in the client's tile/shape/rotation slot.
    const transient = new Common.core.GameObject(id, object.getLocation(), object.getType(), 0, null);
    for (const player of this.session.area.getPlayers()) player.getPacketSender().sendObject(transient);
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
  /** Lightning Barrage: 10285 at +3, 35 pulses from +7 with the beam, 10287 at +42, next attack +48 (rsprox 243). */
  lightning() {
    const fight = this.fight;
    // The same captured timeline and cache animations run in every fight, ordinary or awakened
    // (no public awakened special was recorded).
    const s = Common.data.normalLightning;
    this.spinTile = null; this.beamFacing = null;
    fight.at(s.startTicks, () => {
      if (!fight.alive() || fight.special !== 'lightning') return;
      // 10285 carries a one-tick sequence delay and the boss turns to the player's tile for the spin
      // (rsprox 243: 10285 delay=30 in 14 of 14 specials; the facing comes with it in 10 and a tick
      // later in 4, on the same tile. We always send it here).
      Common.animate(fight.boss, 'lightning', undefined, 30);
      Common.sound(fight.player, 'beamStart', s.beamStartDelay);
      this.spinTile = this.playerTile();
      this.holdTileFacing();
      // Face coords go in the same (area instance) coordinate space as the NPC, not the source tile:
      // live's spin face coord is the player's instanced tile (rsprox 243: 13818,6468 for the player
      // shown at 2074,6372). Source coords would point the client at a far-away direction.
      fight.boss.faceTile(fight.session.tile([this.spinTile[0], this.spinTile[1], fight.boss.getLocation().getZ()]));
    });
    // The 7 February 2024 change: it launches a tick earlier below 26 hitpoints (above it the
    // recorded +7; rsprox 243, all four lightning specials).
    const first = fight.player.getHitpoints() <= 25 ? s.loopStartTicks - 1 : s.loopStartTicks;
    for (let pulse = 0; pulse < s.loopTicks; pulse++) fight.at(first + pulse, () => {
      if (!fight.alive() || fight.special !== 'lightning' || fight.enrageDue()) return;
      this.lightningPulse(pulse);
    });
    fight.at(s.endTicks, () => {
      if (fight.alive() && fight.special === 'lightning') Common.animate(fight.boss, 'lightningEnd');
    });
    // The boss turns back to the player as an entity the tick after 360_end (rsprox 243: 509 -> 510,
    // 843 -> 844; 3 of 3 specials in each recording).
    fight.at(s.endTicks + 1, () => {
      if (fight.alive() && fight.special === 'lightning') fight.facePlayer();
    });
    fight.at(s.finishTicks, () => {
      if (fight.alive() && fight.special === 'lightning') fight.endSpecial();
    });
  }
  /** Tile facing lasts only while no entity interaction overrides it on the client's next tick. */
  holdTileFacing() {
    const boss = this.fight.boss;
    this.fight.holdFacing('lightning');
    boss?.setMobileInteraction(null);
  }
  /** The bearing of a tile from the pool centre, degrees clockwise from north. */
  bearingTo(tile) {
    const [cx, cy] = Common.data.arena.centre;
    return (Math.atan2(tile[0] - cx, tile[1] - cy) * 180 / Math.PI + 360) % 360;
  }
  /**
   * One pulse of the barrage (rsprox 243, 14 recorded specials, 463/463 pulses fit):
   * - the first beam is the grid direction just behind the spin facing (14/14); each next beam is the previous
   *   pulse's facing packet;
   * - the boss turns one 18-degree grid step toward the player's start-of-tick tile (ties to the lower
   *   bearing) and sends that facing; a hold when already on the nearest direction;
   * - the ground cone is the beam burning this tick with delay 2 * Chebyshev distance from the centre
   *   (463/463 cones exact, 0 delay mismatches);
   * - a spoke direction (index % 4 === 0) throws an orb burst (120 of 121 recorded spoke pulses).
   */
  lightningPulse(pulse) {
    const fight = this.fight, { centre } = Common.data.arena, [ax, ay] = Common.data.lightning.ringAnchor;
    const ring = Common.data.lightning.ring, tile = this.playerTile();
    const ground = pulse === 0
      ? Model.beamFirstIndex(this.bearingTo(this.spinTile ?? tile))
      : this.beamFacing ?? Model.beamFirstIndex(this.bearingTo(tile));
    const cone = Common.data.lightning.cones[ring[ground].join(',')];
    for (const [x, y] of cone)
      Common.tileGraphic(fight.player, this.session.area, [x, y], 'lightningGround',
        2 * Math.max(Math.abs(x - centre[0]), Math.abs(y - centre[1])));
    if (cone.some(([x, y]) => x === tile[0] && y === tile[1])) {
      const [min, max] = fight.stats.lightningHit ?? Common.data.damage.lightningHit;
      Common.damage(fight, Common.random(min, max));
    }
    const facing = Model.turnBeam(ground, Model.beamNearestIndex(this.bearingTo(tile)));
    this.beamFacing = facing;
    this.holdTileFacing();
    Common.animate(fight.boss, 'lightningLoop');
    fight.boss.performGraphic(Common.graphic('beam'));
    Common.sound(fight.player, 'lightningLoop', Common.data.normalLightning.loopSoundDelay);
    // The ring anchor is a source tile (2078,6369); translate the ring target into the area's instance
    // coordinates as live does (rsprox 243: raw face coords 13806,6465 for NPC 13822,6465, shown as
    // 2062,6369 and 2078,6369). Sending source coords made the client turn to a wild direction.
    fight.boss.faceTile(fight.session.tile([ax + ring[facing][0], ay + ring[facing][1], fight.boss.getLocation().getZ()]));
    if (ground % 4 === 0) this.lightningOrbs();
  }
  /** A burst of 1 to 14 lightning orbs from the pool centre to random rim tiles (28 tiles, flights 4/5/6). */
  lightningOrbs() {
    const fight = this.fight, { centre } = Common.data.arena;
    const targets = Common.data.lightning.orbTargets;
    const count = Common.weightedPick(Common.data.lightning.burstWeights) + 1;
    for (let n = count; n > 0; n--) {
      const target = Common.pick(targets);
      const [start, end] = Common.pick([[20, 120], [40, 150], [60, 180]]);
      Common.mapProjectile(fight, centre, target, 'debris', start, end, 200, 0, 3, 200);
      fight.at(end / 30, () => {
        if (!fight.alive()) return;
        this.graphic(target, 'lightning');
        Common.areaSound(fight.player, this.session.area, target, 'lightningImpact', Common.data.sounds.lightningImpactRadius);
        if (Model.key(this.playerTile()) === Model.key(target)) {
          Common.damage(fight, Common.data.damage.lightningOrbHit);
        }
      });
    }
  }
  /**
   * Smoke Blast: 10288 at +3, ten boulders thrown at +4..+13 (2-tick flight), explosion_start at +13,
   * blast (10287, explode_02, 7045, damage, visuals) at +16, next attack +24 (rsprox 243, 18 samples, 9 of them with a next attack).
   */
  smoke() {
    const fight = this.fight;
    // smokeCover marks the boulders of this special (for their shove). Any rubble shelters from the blast,
    // whenever it fell (Model.covered), not only the boulders of this attack as the Wiki has it.
    this.smokeCover.clear();
    // The same captured timeline, animations and boulders run in every fight, ordinary or awakened
    // (no public awakened special was recorded).
    const s = Common.data.normalSmoke;
    fight.at(s.startTicks, () => {
      if (!fight.alive() || fight.special !== 'smoke') return;
      Common.animate(fight.boss, 'smoke');
      Common.sound(fight.player, 'spitStart', s.startSoundDelay);
    });
    for (let rock = 0; rock < s.throws; rock++) fight.at(s.firstThrowTicks + rock, () => {
      if (!fight.alive() || fight.special !== 'smoke') return;
      Common.animate(fight.boss, 'smokeLoop');
      Common.sound(fight.player, 'spitShot', s.throwSoundDelay);
      this.smokeBoulder(this.playerTile());
    });
    fight.at(s.chargeTicks, () => {
      if (!fight.alive() || fight.special !== 'smoke') return;
      Common.animate(fight.boss, 'smokeBlast');
      fight.boss.performGraphic(Common.graphic('smoke'));
      Common.sound(fight.player, 'explosionStart', s.chargeSoundDelay);
    });
    fight.at(s.blastTicks, () => {
      if (!fight.alive() || fight.special !== 'smoke') return;
      fight.boss.performGraphic(Common.graphic('smokeBlast2'));
      Common.animate(fight.boss, 'lightningEnd');
      Common.sound(fight.player, 'explosion');
      this.smokeBlastVisuals();
      if (!Model.covered(Common.data.arena.centre, this.playerTile(), this.blockers)) {
        // The ordinary boss: 51 to 60 (rsprox 243, 11 of 11 hits that left the player alive). No awakened
        // or quest blast is recorded: those keep the Wiki's maximum over an unmeasured minimum.
        const [min, max] = fight.stats.smokeHit;
        Common.damage(fight, Common.random(min, max));
      }
    });
    fight.at(s.endTicks, () => {
      if (fight.alive() && fight.special === 'smoke') fight.endSpecial();
    });
  }
  /** One aimed smoke boulder: thrown from the mouth at the player's start tile, landing two ticks later. */
  smokeBoulder(target) {
    const fight = this.fight;
    Common.mapProjectile(fight, Common.mouthFor(target), target, 'smokeBoulder', 0, 60, 150, 25, 40, 80);
    fight.at(2, () => {
      if (!fight.alive()) return;
      const key = Model.key(target);
      // A tile that already holds rubble gets no second rock: no loc, impact, sound or hit.
      if (this.blockers.has(key)) return;
      if (this.place(target)) {
        // Live's landing is rubble -> invisible blocking -> impact/sounds -> rubble, all shape
        // 10/rotation 0. Only the first and last packets change the registered rubble's presentation;
        // the intermediate blocker is packet-only, so server collision never flickers.
        const object = this.objects.get(key);
        this.showTransientLoc(object, Common.ids.locs.smokeBlocker);
        this.graphic(target, 'smokeBoulderImpact');
        this.rockSounds(target);
        if (Model.key(this.playerTile()) === key) {
          Common.sound(fight.player, 'rubbleImpact', Common.data.sounds.rubbleImpactDelay);
          Common.damage(fight, Common.random(0, Common.data.damage.debris), true, 'You took damage from the falling rubble.');
        }
        for (const player of this.session.area.getPlayers()) player.getPacketSender().sendObject(object);
        this.smokeCover.add(key);
      }
    });
  }
  /** The pool's unwalkable interior tiles: flood from the centre within the arena bounds. */
  poolTiles() {
    if (this.pool) return this.pool;
    const { west, east, south, north, centre } = Common.data.arena;
    const seen = new Set(), todo = [[centre[0], centre[1]]];
    while (todo.length) {
      const [x, y] = todo.pop(), key = Model.key([x, y]);
      if (seen.has(key) || this.floor.has(key) || x < west || x > east || y < south || y > north) continue;
      seen.add(key);
      for (const [dx, dy] of ADJACENT) todo.push([x + dx, y + dy]);
    }
    this.pool = seen;
    return seen;
  }
  /**
   * The blast's map graphics: the eight vfx_leviathan_explosion_01..08 octants (g1 E, g2 SE, ... g8 NE,
   * 309 of 309 tiles in rsprox 243), in a radius-9 square around the centre minus the 45-tile central
   * blob, clipped to the platform, with delay 3*(|dx|+|dy|-2) cycles. The tiles rubble
   * shelters get none (Model.covered).
   */
  smokeBlastVisuals() {
    const { centre } = Common.data.arena, [cx, cy] = centre;
    const pool = this.poolTiles();
    for (let x = cx - 9; x <= cx + 9; x++) for (let y = cy - 9; y <= cy + 9; y++) {
      const dx = x - cx, dy = y - cy, a = Math.abs(dx), b = Math.abs(dy);
      if (a <= 3 && b <= 3 && a + b <= 5) continue; // 7x7 minus its corners
      const key = Model.key([x, y]);
      if (!this.floor.has(key) && !pool.has(key)) continue;
      if (Model.covered(centre, [x, y], this.blockers)) continue;
      this.graphic([x, y], `explosion${blastOctant(dx, dy)}`, 3 * (a + b - 2));
    }
  }
  choosePathCorner() {
    const corners = Common.data.arena.pathCorners;
    // Only the corner's centre tile selects another corner: normal recordings and the
    // five public awakened enrages agree (rubble one tile from a centre leaves it chosen).
    const index = corners.findIndex(([cx, cy]) => this.open([cx, cy]));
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
    if (this.pathfinder) {
      // Live spawns the pathfinder facing east: spawnangle=east and face_coord 20 tiles east, 1 north
      // of its own tile (rsprox 100, 550, 555, 1703, 1750, 1751, 1754, 788, 3285: 305 adds at
      // (2074,6377)->(2094,6378), 7 at (2086,6377)->(2106,6378)).
      const at = this.pathfinder.getLocation();
      this.pathfinder.setFace(Common.core.Direction.EAST);
      this.pathfinder.faceTile(new Common.core.Location(at.getX() + 20, at.getY() + 1, at.getZ()));
      Common.animate(this.pathfinder, 'pathfinderSpawn');
    }
  }
  pathReady() { return !!this.pathfinder?.isRegistered?.(); }
  pathfinderCentre() {
    const origin = this.session.sourceTile(this.pathfinder.getLocation());
    return [origin[0] + 1, origin[1] + 1];
  }
  inAura() { return this.pathReady() && Model.inAura(this.pathfinderCentre(), this.playerTile(), this.fight.awakened); }
  /** The player's tint/glow is 5x5 in both modes; the awakened prayer-block aura is the separate 7x7. */
  inGlow() { return this.pathReady() && Model.inGlow(this.pathfinderCentre(), this.playerTile()); }
  /**
   * Public awakened tornado (7 fights, 79 moves): one tile per tick toward the player's
   * start-of-tick tile; diagonal when the shorter axis is over half the longer, straight
   * otherwise; an exact-half tie is diagonal on NW/SE when x is longer and NE/SW when y is.
   * It crosses rubble and the pool rim, so no collision check applies.
   */
  stepTornadoToward(from, to) {
    const dx = to[0] - from[0], dy = to[1] - from[1];
    if (!dx && !dy) return [...from];
    const sx = Math.sign(dx), sy = Math.sign(dy), ax = Math.abs(dx), ay = Math.abs(dy);
    if (ax > ay) {
      if (2 * ay > ax || 2 * ay === ax && dx * dy < 0) return [from[0] + sx, from[1] + sy];
      return [from[0] + sx, from[1]];
    }
    if (2 * ax > ay || 2 * ax === ay && dx * dy > 0) return [from[0] + sx, from[1] + sy];
    return [from[0], from[1] + sy];
  }
  tornadoModelId() {
    if (this.tornadoModel === null)
      this.tornadoModel = Common.core.CacheDefinitions.getNpc(Common.ids.npcs.tornado)?.modelIds?.[0] ?? null;
    return this.tornadoModel;
  }
  hideTornado() {
    this.tornadoHidden = true;
    // Live hides the whole type with signed body/type customisation, not a slot model override.
    this.tornado?.setTypeCustomisation?.({ models: [-1] });
  }
  showTornado() {
    this.tornadoHidden = false;
    const model = this.tornadoModelId();
    if (model !== null) this.tornado?.setTypeCustomisation?.({ models: [model] });
    else this.tornado?.setTypeCustomisation?.(null);
  }
  spawnTornado() {
    if (this.tornado) return;
    // Public tornadoes spawned on seven distinct walkable floor tiles; the exact distribution is
    // open, so pick any arena floor tile rather than the refuted fixed provisional tile.
    const tile = Common.pick([...this.floor].map(key => key.split(",").map(Number)));
    this.tornadoTile = [...tile];
    this.tornado = this.session.spawn(Common.ids.npcs.tornado, this.tornadoTile);
    this.tornado?.setScriptedMovement(true);
    this.tornadoNext = this.fight.tick + 1;
    this.tornadoHidden = false;
  }
  maybeSpawnTornado() {
    const fight = this.fight;
    if (!fight.awakened || this.tornado) return;
    const hp = fight.boss.getHitpoints();
    if (hp > 0 && hp <= fight.stats.hitpoints / 2) this.spawnTornado();
  }
  /**
   * A contact hit, one tick after the tornado lands on the player: 2507 on the player in
   * slot 4, the tornado's model hidden (-1), and a seven-tick pause. Re-hits keep it hidden.
   */
  tornadoHit() {
    const fight = this.fight;
    if (!fight.alive() || !this.tornado) return;
    this.hideTornado();
    fight.player.performGraphicInSlot?.(4, Common.graphic("tornado"));
    Common.damage(fight, Common.data.damage.tornado);
    this.tornadoNext = fight.tick + 7;
  }
  /** Checked after the player's movement: contact is the tornado ending on their end tile. */
  checkTornadoContact() {
    const fight = this.fight;
    if (!fight.alive() || !this.tornado || this.tornadoHidden) return;
    if (Model.key(this.tornadoTile) !== Model.key(this.playerTile())) return;
    fight.at(1, () => { if (this.fight.alive() && this.tornado && !this.tornadoHidden) this.tornadoHit(); });
  }
  process() {
    const fight = this.fight;
    // Native packets refresh a thirty-client-cycle tint while the player is
    // inside the registered actor's actual aura. Leaving simply lets it expire.
    if (this.inGlow()) fight.player.tint(Common.data.pathfinder.auraTint);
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
    this.maybeSpawnTornado();
    if (this.tornado) {
      if (this.tornadoHidden) {
        if (fight.tick >= this.tornadoNext) {
          if (Model.key(this.tornadoTile) === Model.key(this.playerTile())) {
            // The player is still there seven ticks after a hit: hit again, still hidden.
            this.tornadoHit();
          } else {
            this.showTornado();
            this.tornadoTile = this.stepTornadoToward(this.tornadoTile, this.playerTile());
            this.tornado.exactMove(this.session.tile(this.tornadoTile));
            fight.settle(() => this.checkTornadoContact());
          }
        }
      } else {
        if (fight.tick >= this.tornadoNext) {
          this.tornadoTile = this.stepTornadoToward(this.tornadoTile, this.playerTile());
          this.tornado.exactMove(this.session.tile(this.tornadoTile));
        }
        fight.settle(() => this.checkTornadoContact());
      }
    }
  }
  /**
   * After the kill, every rock crumbles where it lay: rsprox 227 (286/287 kills) swaps each rubble
   * loc for invisible_type8_nonblocking (29733, shape 10, rotation 0) with spotanim 2474 a tick
   * after the boss is gone (00550 tick 297: loc_add_change 29733 then map_anim 2474, tile by tile).
   */
  crumble() {
    const { GameObject, ObjectManager } = Common.core, clearedId = Common.ids.locs.rubbleCleared;
    for (const [key, object] of this.objects) {
      const cleared = new GameObject(clearedId, object.getLocation(), 10, 0, this.session.area);
      ObjectManager.replaceInPlace(object, cleared);
      this.session.area.setClip(object.getLocation(), this.originalClip.get(key));
      Common.tileGraphic(this.fight.player, this.session.area, key.split(',').map(Number), "rubbleCrumble");
    }
    this.objects.clear(); this.originalClip.clear(); this.blockers.clear(); this.smokeCover.clear();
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
    this.tornadoTile = null; this.tornadoNext = 0; this.tornadoHidden = false;
    this.pathNext = null;
  }
}
module.exports = { Hazards };
