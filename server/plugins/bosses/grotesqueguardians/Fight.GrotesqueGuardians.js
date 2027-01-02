/**
 * One Grotesque Guardians fight (Wiki: Grotesque Guardians/Strategies, Dusk, Dawn):
 * - phase 1: only Dawn can be hurt; Dusk, defensive, takes nothing. At half health (225) Dawn
 *   flies up and off the roof;
 * - phase 2: Dusk alone, rocks falling from Dawn in the sky every 15 to 30 ticks (3x3, up to 22,
 *   a direct hit stuns for 10 ticks; 6 to 9 ticks to land); at half health Dusk turns defensive
 *   again and Dawn comes down;
 * - phase 3: lightning across the roof (5-10 a vortex, one always on the player), then Dawn sends
 *   three energy spheres that heal her 90 each unless the player walks into them;
 * - phase 4, once Dawn is finished with a hammer: Dusk takes in her essence and fights alone,
 *   now and then throwing the player across the roof into a cell of fire - one gap out, up to 65 on
 *   whoever is still inside when it closes, healing Dusk (who can't be hurt until he has risen, after the first one);
 * - standing under Dusk while he fights alone (phases 2 and 4) gets the player trampled for 30-40;
 * - both are finished with a rock hammer at 9 hitpoints or below (Finishers.Slayer.js).
 * Combat.GrotesqueGuardians.js picks each attack; this runs the phases and the roof's hazards.
 */
const Common = require("./Common.GrotesqueGuardians");
const CombatAchievements = require("./CombatAchievements.GrotesqueGuardians");

class Fight {
  constructor(roof, dusk, dawn, random = Math.random) {
    this.roof = roof;
    this.dusk = dusk;
    this.dawn = dawn;
    this.random = random;
    this.phase = 1;
    this.tickCount = 0;
    this.rocks = [];
    /** Phase 2: the ticks Dawn took off and of the next rockfall. */
    this.dawnLeft = 0;
    this.nextRockfall = Infinity;
    this.vortices = [];
    this.spheres = [];
    this.prison = null;
    this.prisons = 0;
    /** While Dusk takes in Dawn's essence: { since }, the tick it began (tickEnrage). */
    this.enraging = null;
    /** A later prison being wound up: { at, target }, the tick he throws (windUp). */
    this.winding = null;
    /** The tick from which Dusk's next attack is another prison. */
    this.nextPrison = Infinity;
    this.lightningUntil = 0;
    /** The tick of the fight Dusk first walks on (data.bell). */
    this.duskWalks = 0;
    this.stopped = false;
    this.attacks = { dusk: 0, dawn: 0 };
    this.lastTrample = -Infinity;
    /** Ticks from the statues coming down to Dusk finished (Kills.GrotesqueGuardians.js). */
    this.duration = -1;
    /** What CombatAchievements.GrotesqueGuardians.js holds against this fight, and the tasks already told lost. */
    this.specialsLanded = new Set();
    this.toldLost = new Set();
    dusk.__ggFight = this;
    dawn.__ggFight = this;
    this.shelter();
  }

  // --- Who can be hurt

  /** Whether a hit on this guardian lands at all (before the weapon rules). */
  vulnerable(npc) {
    if (npc === this.dawn) return this.phase === 1 || (this.phase === 3 && this.tickCount >= this.lightningUntil);
    if (npc === this.dusk) return this.phase === 2 || (this.phase === 4 && !this.enraging);
    return false;
  }

  /**
   * A Guardian that can't be hurt takes nothing - recoil, vengeance and thralls included, which no
   * roll decides (guardianImmune, Roof.GrotesqueGuardians.js) - but what was already on its way.
   */
  shelter() {
    for (const npc of [this.dusk, this.dawn]) npc.setTakesNoDamage?.(!this.stopped && !this.vulnerable(npc));
  }

  // --- Phases

  /** Called after hits: Dawn flying off at half health, then Dusk turning defensive. */
  checkPhase() {
    const { ids, data } = Common;
    if (this.phase === 1 && this.dawn.getHitpoints() <= this.phaseThreshold(this.dawn)) {
      this.phase = 2;
      this.dawnLeft = this.tickCount;
      this.nextRockfall = this.tickCount + data.rockfall.firstAfter;
      this.dawn.getCombat?.().reset?.();
      this.changeForm(this.dawn, "dawnFlying");
      this.changeForm(this.dusk, "duskPhase2");
      return true;
    }
    if (this.phase === 2 && this.dusk.getHitpoints() <= this.phaseThreshold(this.dusk)) {
      this.phase = 3;
      this.rocks = [];
      this.changeForm(this.dusk, "duskPhase3");
      this.changeForm(this.dawn, "dawnPhase3");
      this.landDawn();
      this.dawn.performAnimation(new Common.core.Animation(ids.seqs.dawnFlyDown));
      this.lightningUntil = this.tickCount + data.lightning.ticks;
      return true;
    }
    return false;
  }

  phaseThreshold(npc) { return Common.data.phases[npc === this.dawn ? "dawnFliesBelow" : "dawnReturnsBelow"]; }
  changeForm(npc, ordinary) {
    npc.setNpcTransformationId(Common.ids.npcs[ordinary]);
  }

  /**
   * Phase 2: Dawn climbs into the sky and is gone from the roof until she comes back. Nobody attacks her from the
   * start of it (flownOff, Roof), but what was on its way still reaches her (rsprox_transcripts/228/02202.txt).
   */
  tickDawnFlight() {
    if (this.phase !== 2) return;
    const { upAfter, goneAfter } = Common.data.dawnFlight;
    const since = this.tickCount - this.dawnLeft;
    if (since === upAfter) this.dawn.performAnimation(new Common.core.Animation(Common.ids.seqs.dawnFlyUp));
    if (since === goneAfter) {
      this.dawn.setVisible?.(false);
      this.dawn.setUntargetable?.(true);
    }
  }

  /** Back down on the spot she took off from, in view and open to attack again. */
  landDawn() {
    this.dawn.moveTo?.(Common.toLocation(Common.data.roof.dawnPerch));
    this.dawn.setVisible?.(true);
    this.dawn.setUntargetable?.(false);
  }

  /** Dawn finished: Dusk takes in her essence and fights alone, opening with a prison (tickEnrage). */
  dawnDied() {
    if (this.phase >= 4) return;
    this.phase = 4;
    this.enraging = { since: null };
    this.vortices = [];
    this.spheres = [];
    this.changeForm(this.dusk, "duskToPhase4");
  }

  /** Dusk taking in her essence, by ticks from Dawn finished (_enrage). He neither attacks nor walks meanwhile. */
  tickEnrage(players) {
    if (!this.enraging) return;
    const { Animation } = Common.core;
    const { enrage } = Common.data;
    const { seqs } = Common.ids;
    if (this.enraging.since === null) {
      this.enraging.since = this.tickCount;
      this.dusk.getCombat().setAttackDelay(enrage.attacks);
      this.holdDusk();
    }
    const ticks = this.tickCount - this.enraging.since;
    if (ticks === enrage.starts) this.dusk.performAnimation(new Animation(seqs.duskEnrage));
    if (ticks === enrage.grows) {
      this.changeForm(this.dusk, "duskPhase4Spawn");
      this.settleDusk();
      this.dusk.performAnimation(new Animation(seqs.duskEnrageSpawn));
    }
    if (ticks === enrage.prison && players[0]) this.imprison(players[0]);
    if (ticks === enrage.stands) {
      this.changeForm(this.dusk, "duskPhase4");
      this.enraging = null;
      this.holdDusk();
    }
  }

  /** He stays where he is as he wakes, while he takes in her essence and while a cell stands (_bell, _enrage, _prison). */
  holdDusk() {
    this.dusk.getMovementQueue?.().setBlockMovement?.(Boolean(this.tickCount < this.duskWalks || this.enraging || this.prison || this.winding));
  }

  /** Two tiles wider from here on, Dusk grows about his middle and stays on the roof (_duskGrows). */
  settleDusk() {
    const [minX, maxX, minY, maxY] = Common.data.roof.floor;
    const at = this.dusk.getLocation();
    const size = Math.max(1, this.dusk.getSize?.() ?? 1);
    const fit = (value, min, max) => Math.max(min, Math.min(max - size + 1, value - 1));
    this.dusk.moveTo?.(Common.toLocation([fit(at.getX(), minX, maxX), fit(at.getY(), minY, maxY), at.getZ()]));
  }

  // --- A tick

  tick(players) {
    if (this.stopped) return;
    this.tickCount += 1;
    if (this.tickCount === this.duskWalks) this.holdDusk();
    this.checkPhase();
    // Dawn finished, whoever is credited with her death (Kills.GrotesqueGuardians.js also calls it);
    // at 0 hitpoints she waits for the rock hammer first.
    if (this.phase === 3 && this.dawn.getHitpoints() <= 0 && (this.dawn.isDyingFunction?.() || this.dawn.isRegistered?.() === false)) this.dawnDied();
    this.tickEnrage(players);
    this.tickWindUp(players);
    this.tickDawnFlight();
    if (this.phase === 2 && this.tickCount >= this.nextRockfall && players[0]) {
      this.nextRockfall = this.tickCount + Common.randomInt(...Common.data.rockfall.every);
      this.dropRocks(players[0]);
    }
    if (this.phase === 3) this.tickLightning(players);
    this.tickRocks(players);
    this.tickTrample(players);
    this.tickVortices(players);
    this.tickSpheres(players);
    this.tickPrison(players);
    this.shelter();
  }

  // --- Phase 2: rockfall

  /** A few rocks near the player, the rest anywhere on the roof; none is aimed at their tile. */
  dropRocks(target) {
    const { rockfall, roof } = Common.data;
    const base = target.getLocation();
    const [minX, maxX, minY, maxY] = roof.floor;
    const tiles = new Map();
    const fill = (count, pick) => {
      for (let attempt = 0; tiles.size < count && attempt < 60; attempt++) {
        const tile = pick();
        if (this.roof.contains(tile)) tiles.set(`${tile.getX()},${tile.getY()}`, tile);
      }
    };
    const near = () => Common.randomInt(-rockfall.aimedRange, rockfall.aimedRange);
    fill(rockfall.aimed, () => base.transform(near(), near()));
    fill(Common.randomInt(...rockfall.rocks), () => base.transform(
      Common.randomInt(minX, maxX) - base.getX(), Common.randomInt(minY, maxY) - base.getY()));
    for (const tile of tiles.values()) this.throwRock(tile, rockfall.speeds[Common.randomInt(0, rockfall.speeds.length - 1)]);
  }

  /** The shadow and sound on the tile, and the rock falling onto it. */
  throwRock(tile, speed) {
    const { rockfall } = Common.data;
    const { ids } = Common;
    const { Projectile } = Common.core;
    const start = Common.randomInt(...rockfall.startCycles);
    const players = this.roof.players();
    Common.tileGraphic(players, tile, ids.spotanims[speed.shadow], start - rockfall.startCycles[0]);
    for (const player of players) {
      player.getPacketSender().sendAreaSound(rockfall.sound, tile.getX(), tile.getY(), tile.getZ(), 1, speed.soundDelay, rockfall.soundRadius);
    }
    // It comes in from the tile to the south-west, as recorded.
    new Projectile(tile.transform(-1, -1), tile, null, ids.spotanims.falling, start, speed.endCycles,
      rockfall.startHeight, rockfall.endHeight, this.roof.area ?? null).withAngle(0).withProgress(0).sendProjectile();
    this.rocks.push({ tile, lands: this.tickCount + speed.ticks });
  }

  tickRocks(players) {
    if (this.rocks.length === 0) return;
    const { rockfall } = Common.data;
    const landing = this.rocks.filter((rock) => rock.lands <= this.tickCount);
    for (const rock of landing) {
      for (const player of players) {
        const distance = Common.chebyshev(player.getLocation(), rock.tile);
        if (distance > 1) continue;
        if (Common.hurtPlayer(player, Common.randomInt(0, rockfall.max)) > 0) CombatAchievements.specialLanded(this, "rockfall");
        if (distance === 0) knockOut(player);
      }
    }
    this.rocks = this.rocks.filter((rock) => rock.lands > this.tickCount);
  }

  // --- Dusk alone: the trample

  /** Under Dusk's body while he fights alone: trampled (Wiki), now and then while it lasts. */
  tickTrample(players) {
    if (this.phase !== 2 && this.phase !== 4) return;
    const { trample } = Common.data;
    if (this.tickCount - this.lastTrample < trample.every || this.dusk.getHitpoints() <= 0) return;
    const base = this.dusk.getLocation();
    const size = Math.max(1, this.dusk.getSize?.() ?? 1);
    for (const player of players) {
      const at = player.getLocation();
      const under = at.getX() >= base.getX() && at.getX() < base.getX() + size && at.getY() >= base.getY() && at.getY() < base.getY() + size;
      if (!under) continue;
      this.lastTrample = this.tickCount;
      Common.hurtPlayer(player, Common.randomInt(trample.min, trample.max));
      player.sendMessage(Common.message("trampled"));
    }
  }

  // --- Phase 3: lightning, then the spheres

  tickLightning(players) {
    const { lightning } = Common.data;
    if (this.tickCount < this.lightningUntil) {
      if (this.tickCount % 2 === 0 && players[0]) {
        const base = players[0].getLocation();
        const lands = this.tickCount + lightning.warnTicks;
        // Vortices do not stack on each other (Wiki, Strategies Phase 3): one per tile per batch.
        const batch = [{ tile: base, lands }];
        const taken = (tile) => batch.some((v) => v.tile.getX() === tile.getX() && v.tile.getY() === tile.getY())
          || this.vortices.some((v) => v.lands === lands && v.tile.getX() === tile.getX() && v.tile.getY() === tile.getY());
        for (let i = 1; i < lightning.vortices; i++) {
          const tile = base.transform(Common.randomInt(-6, 6), Common.randomInt(-6, 6));
          if (this.roof.contains(tile) && !taken(tile)) batch.push({ tile, lands });
        }
        this.vortices.push(...batch);
      }
      return;
    }
    if (this.tickCount === this.lightningUntil) this.sendSpheres();
  }

  tickVortices(players) {
    if (this.vortices.length === 0) return;
    const { lightning } = Common.data;
    const landed = this.vortices.filter((v) => v.lands <= this.tickCount);
    const hitByTick = new Map();
    for (const vortex of landed) {
      Common.tileGraphic(players, vortex.tile, Common.ids.spotanims.lightning);
      // At most one damage roll per player per landing tick, however many vortices cover them.
      let hit = hitByTick.get(vortex.lands);
      if (!hit) hitByTick.set(vortex.lands, (hit = new Set()));
      for (const player of players) {
        if (hit.has(player) || Common.chebyshev(player.getLocation(), vortex.tile) > 1) continue;
        hit.add(player);
        Common.hurtPlayer(player, Common.randomInt(lightning.min, lightning.max));
        CombatAchievements.specialLanded(this, "lightning");
      }
    }
    this.vortices = this.vortices.filter((v) => v.lands > this.tickCount);
  }

  sendSpheres() {
    const { spheres } = Common.data;
    const centre = this.dawn.getLocation().transform(2, 2);
    this.spheres = [];
    for (let i = 0; i < spheres.count; i++) {
      const tile = centre.transform(Common.randomInt(-6, 6), Common.randomInt(-6, 6));
      if (!this.roof.contains(tile)) { i--; continue; }
      this.spheres.push({ tile, arrives: this.tickCount + spheres.ticks });
    }
    for (const sphere of this.spheres) Common.tileGraphic(this.roof.players(), sphere.tile, Common.ids.spotanims.sphere);
  }

  /** Walking into a sphere takes it; one left alone reaches Dawn and heals her. */
  tickSpheres(players) {
    if (this.spheres.length === 0) return;
    const left = [];
    for (const sphere of this.spheres) {
      const taker = players.find((player) => Common.chebyshev(player.getLocation(), sphere.tile) === 0);
      if (taker) {
        Common.tileGraphic(players, sphere.tile, Common.ids.spotanims.sphereImpact);
        taker.sendMessage(Common.message("sphere"));
        continue;
      }
      if (this.tickCount >= sphere.arrives) {
        if (this.dawn.getHitpoints() > 0) {
          const max = this.dawn.getMaxHitpoints?.() ?? 450;
          this.dawn.setHitpoints(Math.min(max, this.dawn.getHitpoints() + Common.data.spheres.heal));
          CombatAchievements.specialLanded(this, "spheres");
        }
        continue;
      }
      left.push(sphere);
    }
    this.spheres = left;
  }

  // --- Phase 4: the prison

  /** Every tile a cell can be centred on for a player at `from`: another tile, all of its 5x5 on the roof and clear of Dusk (_prison). */
  cellCentres(from) {
    const [minX, maxX, minY, maxY] = Common.data.prison.centres;
    const dusk = this.dusk.getLocation();
    const size = Math.max(1, this.dusk.getSize?.() ?? 1);
    const beside = (centre, base) => centre + 2 < base || centre - 2 >= base + size;
    const centres = [];
    for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) {
      if (x === from.getX() && y === from.getY()) continue;
      if (beside(x, dusk.getX()) || beside(y, dusk.getY())) centres.push([x, y, dusk.getZ()]);
    }
    return centres;
  }

  /**
   * A later prison: his special animation, the throw 3 ticks on, and his next attack 15 ticks after the throw
   * (_prison, rsprox 228/02215 to 02217). The first one is thrown at once, by tickEnrage.
   */
  windUp(target) {
    const { prison } = Common.data;
    if (this.winding || this.prison) return;
    // His swing starts ahead of this tick's fight tick, so the throw is windUp + 1 fight ticks on.
    this.winding = { at: this.tickCount + 1 + prison.windUp, target };
    this.dusk.performAnimation(new Common.core.Animation(Common.ids.seqs.enragedSpecial));
    this.dusk.getCombat().setAttackDelay(prison.windUp + prison.pause);
    this.holdDusk();
  }

  /** The throw, unless he or the player is gone from the fight meanwhile. */
  tickWindUp(players) {
    const wind = this.winding;
    if (!wind || this.tickCount < wind.at) return;
    this.winding = null;
    if (this.dusk.getHitpoints() > 0 && wind.target.getHitpoints() > 0 && players.includes(wind.target)) this.imprison(wind.target);
    else this.holdDusk();
  }

  /** The player is thrown to a cell's middle; its 5x5 wall of fire, one tile open, is up as they land. */
  imprison(target) {
    const { prison } = Common.data;
    const pick = (list) => list[Math.floor(this.random() * list.length)];
    const centre = Common.toLocation(pick(this.cellCentres(target.getLocation())));
    const ring = [];
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) if (Math.max(Math.abs(dx), Math.abs(dy)) === 2) ring.push([dx, dy]);
    // Never a corner.
    const gap = pick(ring.filter(([dx, dy]) => Math.abs(dx) !== Math.abs(dy)));
    this.prisons += 1;
    this.nextPrison = this.tickCount + Common.randomInt(...(this.prisons === 1 ? prison.second : prison.later));
    if (this.prisons === 2) CombatAchievements.specialLanded(this, "secondPrison");
    const lands = this.tickCount + prison.throwTicks;
    this.prison = {
      centre, gap: centre.transform(gap[0], gap[1]), lands, closes: lands + prison.escapeTicks, target,
      wall: ring.filter((tile) => tile !== gap).map(([dx, dy]) => centre.transform(dx, dy)),
    };
    this.holdDusk();
    this.throwTo(target, centre);
  }

  /**
   * The way the thrown player faces (ForceMovement: 0 north, 1 east, 2 south, 3 west): away from Dusk's tile plus
   * half his size, along the axis they are further from it on. As far on both: south on his south-east side, west on
   * his north-west side. All 105 recorded throws agree (rsprox 227/01754 to 237/01150). Ours: no throw is recorded
   * from the other two diagonals; east of him then goes south too, west of him west.
   */
  throwFacing(from) {
    const middle = Math.max(1, this.dusk.getSize()) / 2;
    const at = this.dusk.getLocation();
    const dx = from.getX() - at.getX() - middle;
    const dy = from.getY() - at.getY() - middle;
    if (Math.abs(dx) === Math.abs(dy)) return dx > 0 ? 2 : 3;
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 1 : 3;
    return dy > 0 ? 0 : 2;
  }

  /** Through the air and down on `centre`, unless something else has moved the player meanwhile. */
  throwTo(player, centre) {
    const { ForceMovement } = Common.core;
    const { prison, trample } = Common.data;
    const from = player.getLocation().clone();
    const delta = Common.toLocation([centre.getX() - from.getX(), centre.getY() - from.getY()]);
    player.getCombat().reset();
    player.getMovementQueue().reset();
    const flight = new ForceMovement(from, delta, 0, prison.throwCycles, this.throwFacing(from), Common.ids.seqs.flyback);
    player.setForceMovement(flight);
    Common.later(prison.throwTicks, () => {
      if (player.getForceMovement() !== flight) return;
      player.setForceMovement(null);
      if (!this.stopped && player.getLocation().equals(from)) player.moveTo(centre);
    });
    player.forceChat?.(prison.throwSay);
    player.getPacketSender().sendSound(prison.throwSound, 1, 0);
    // Not trampled in the air.
    this.lastTrample = Math.max(this.lastTrample, this.tickCount + prison.throwTicks - trample.every);
  }

  /** The flames: nobody walks through them until they are out (_prison). */
  raiseFlames() {
    const { GameObject, ObjectManager } = Common.core;
    const { wall } = this.prison;
    this.prison.flames = wall.map((tile) => {
      Common.tileGraphic(this.roof.players(), tile, Common.ids.spotanims.enragedLightning);
      const flame = new GameObject(Common.ids.locs.flame, tile, Common.data.prison.flameShape, 0, this.roof.area);
      ObjectManager.register(flame, true);
      return flame;
    });
  }

  endPrison() {
    for (const flame of this.prison?.flames ?? []) Common.core.ObjectManager.deregister(flame, true);
    this.prison = null;
    this.holdDusk();
  }

  /** Still inside when it closes: the hit heals Dusk. The opening itself is safe, even by a wall. */
  tickPrison() {
    const prison = this.prison;
    if (!prison) return;
    if (this.tickCount === prison.lands) this.raiseFlames();
    if (this.tickCount < prison.closes) return;
    this.endPrison();
    const at = prison.target.getLocation();
    if (Common.chebyshev(at, prison.centre) > 2 || (at.getX() === prison.gap.getX() && at.getY() === prison.gap.getY())) return;
    const damage = Common.hurtPlayer(prison.target, Common.randomInt(0, Common.data.prison.max));
    if (damage > 0) CombatAchievements.specialLanded(this, "prison");
    // Down to the hammer, he takes nothing back.
    if (this.dusk.getHitpoints() <= 0) return;
    const max = this.dusk.getMaxHitpoints?.() ?? 450;
    this.dusk.setHitpoints(Math.min(max, this.dusk.getHitpoints() + damage));
  }

  stop() {
    this.stopped = true;
    this.rocks = [];
    this.vortices = [];
    this.spheres = [];
    this.enraging = null;
    this.winding = null;
    this.endPrison();
    this.shelter();
    if (this.dusk.__ggFight === this) this.dusk.__ggFight = null;
    if (this.dawn.__ggFight === this) this.dawn.__ggFight = null;
  }
}

/** A direct rock: stunned, with the circling stars, the block animation and the sound. */
function knockOut(player, ticks = Common.data.rockfall.stunTicks) {
  const { Animation, Graphic } = Common.core;
  const { rockfall } = Common.data;
  bind(player, ticks);
  player.performGraphic(Graphic.delayed(Common.ids.spotanims.stunned, 0, rockfall.stunHeight));
  const block = player.getBlockAnim();
  if (block >= 0) player.performAnimation(new Animation(block));
  player.getPacketSender().sendSound(rockfall.stunSound, 1, 0);
  player.sendMessage(Common.message("knockedOut"));
}

/**
 * A stun or freeze: the player can't move for `ticks`. One that ends later takes over the release;
 * one ending sooner leaves it to the longer one. Counted in game ticks, never wall time.
 */
function bind(player, ticks) {
  const queue = player.getMovementQueue?.();
  if (!queue) return;
  const until = Common.core.World.getProcessCycle() + ticks;
  queue.reset?.();
  queue.setBlockMovement?.(true);
  if ((player.__ggBound?.until ?? -1) >= until) return;
  const bound = { until };
  player.__ggBound = bound;
  Common.later(ticks, () => {
    if (player.__ggBound !== bound) return;
    player.__ggBound = null;
    if (player.getHitpoints?.() <= 0) return;
    queue.setBlockMovement?.(false);
  });
}

module.exports = { Fight, bind, knockOut };
