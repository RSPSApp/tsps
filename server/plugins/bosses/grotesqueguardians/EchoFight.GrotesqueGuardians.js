"use strict";
/**
 * The Echo of the Grotesque Guardians (Wiki: Grotesque Guardians (Echo)), as Leagues VI plays it, with
 * the Wiki's thresholds and phase-2 damage
 * (data/grotesque-guardians.json `echo`; the facts and recordings in docs/echo-grotesque-guardians.md):
 * - Dusk (Echo) waits in the roof's middle and attacks every 6 ticks from 6 after the player
 *   arrives: beside one of his sides, a cone of flame in front of them (a fan out of the corner
 *   when they stand at one), up to 32 that prayer does not stop; anywhere else two orbs of up to
 *   21 (12 with Protect from Missiles), the first at its maximum when it hits.
 * - Below 90% Dawn flies in from the east: three stone blasts every 12 ticks, one on the player's
 *   tile and two near it, up to 12 (1 with Protect from Missiles) and frozen for 4 ticks; a kick
 *   beside her. Below 60% Definitely Not Dusk jumps in from the west: debris every 12 ticks, each
 *   rock on one tile, 10-17 and knocked out for 12.
 * - On the hit that takes him below 30% Dusk jumps 3 tiles south and flings the player against
 *   the bell. From then on his cone hits three times (25-34 each) and every attack also sends
 *   echoing flames toward the player: a line of fire that stays 15 ticks, four hits of up to 20 for
 *   a player on it; Dawn and Definitely Not Dusk attack every 6 ticks.
 * - Standing under Dusk tramples. Killing Dusk ends the encounter: the other two die a tick after
 *   him and, 7 ticks after his death, the kill is counted and the loot drops on his middle tile.
 * It runs on the roof's tick (Roof.GrotesqueGuardians.js), not the combat engine's attack turn:
 * their combat methods (Combat.GrotesqueGuardians.js) give the Echo gargoyles no attack of their own.
 */
const Common = require("./Common.GrotesqueGuardians");
const { bind, knockOut } = require("./Fight.GrotesqueGuardians");

const BOSS = "grotesque-guardians";
const echo = () => Common.data.echo;
/** Recorded projectile heights are wire values; the engine's projectiles multiply by 4. */
const engineHeight = (wire) => Math.round(wire / 4);
const key = (x, y) => `${x},${y}`;
const CYCLES_PER_TICK = 30;
/**
 * The world drains its NPC removals at the start of the next tick, so a body taken out a tick
 * before the recorded tick leaves the client on that tick, not a tick after its death has played.
 */
const REMOVAL_LEAD = 1;

let rangedMethod = null;
/** The orbs' hit style (they are not combat-engine attacks). */
function ranged() {
  if (!rangedMethod) {
    const { CombatMethod, CombatType } = Common.core;
    rangedMethod = new (class extends CombatMethod {
      type() { return CombatType.RANGED; }
      hits() { return []; }
    })();
  }
  return rangedMethod;
}

/** An NPC's footprint: its south-west tile and size. */
function footprint(npc) {
  const at = npc.getLocation();
  return { x: at.getX(), y: at.getY(), size: Math.max(1, npc.getSize?.() ?? 1) };
}

/** A tile against a footprint: how far outside it on each axis (0 within its span), and the Chebyshev distance. */
function offset(fp, x, y) {
  const along = (value, low) => (value < low ? value - low : value > low + fp.size - 1 ? value - (low + fp.size - 1) : 0);
  const dx = along(x, fp.x);
  const dy = along(y, fp.y);
  return { dx, dy, distance: Math.max(Math.abs(dx), Math.abs(dy)) };
}

/** Beside one of the footprint's sides (not diagonal): where Dusk uses the cone. */
function besideSide(fp, x, y) {
  const { dx, dy, distance } = offset(fp, x, y);
  return distance === 1 && (dx === 0 || dy === 0);
}

/**
 * The cone's tiles for a player beside a side at (px, py), each with its delay in cycles: a row of
 * 3 then a row of 5 centred on them; from a corner tile's side, a fan of 2, 3 and 4 tiles out of
 * that corner.
 */
function coneTiles(fp, px, py, rowDelay = echo().dusk.cone.rowDelay) {
  const { dx, dy } = offset(fp, px, py);
  const nx = Math.sign(dx);
  const ny = Math.sign(dy);
  const horizontal = ny !== 0;
  const along = horizontal ? px : py;
  const low = horizontal ? fp.x : fp.y;
  const high = low + fp.size - 1;
  const outside = (side, base, out) => (side < 0 ? base - out : base + fp.size - 1 + out);
  const tiles = [];
  if (along > low && along < high) {
    for (const [out, half] of [[1, 1], [2, 2]]) {
      for (let a = along - half; a <= along + half; a++) {
        const tile = horizontal ? { x: a, y: outside(ny, fp.y, out) } : { x: outside(nx, fp.x, out), y: a };
        tiles.push({ ...tile, delay: rowDelay * out });
      }
    }
    return tiles;
  }
  const cornerX = horizontal ? along : (nx < 0 ? fp.x : fp.x + fp.size - 1);
  const cornerY = horizontal ? (ny < 0 ? fp.y : fp.y + fp.size - 1) : along;
  const sx = horizontal ? (along === low ? -1 : 1) : nx;
  const sy = horizontal ? ny : (along === low ? -1 : 1);
  for (let ring = 1; ring <= 3; ring++) {
    for (let i = 0; i <= ring; i++) tiles.push({ x: cornerX + sx * i, y: cornerY + sy * (ring - i), delay: rowDelay * ring });
  }
  return tiles;
}

/**
 * Phase 2's echoing flames: from the middle tile of Dusk nearest the player toward them, every tile
 * within `width` of that ray up to `length` steps out, each timed by its Chebyshev distance from
 * the start (10 cycles a step), so a diagonal line is two or three tiles wide.
 */
function lineTiles(fp, px, py, { length, width, stepDelay } = echo().dusk.line) {
  const middle = Math.floor((fp.size - 1) / 2);
  const sx = fp.x + (px - fp.x <= middle ? middle : middle + 1);
  const sy = fp.y + (py - fp.y <= middle ? middle : middle + 1);
  const dx = px - sx;
  const dy = py - sy;
  const span = Math.hypot(dx, dy) || 1;
  const ux = dx / span;
  const uy = dy / span;
  const tiles = [];
  for (let rx = -length; rx <= length; rx++) {
    for (let ry = -length; ry <= length; ry++) {
      const steps = Math.max(Math.abs(rx), Math.abs(ry));
      if (steps >= length || rx * ux + ry * uy < 0 || Math.abs(ry * ux - rx * uy) > width) continue;
      tiles.push({ x: sx + rx, y: sy + ry, delay: stepDelay * steps });
    }
  }
  return tiles.sort((a, b) => a.delay - b.delay);
}

/** The shortest recorded shadow that lasts until a blast landing at `end` cycles. */
function blastShadow(end) {
  const shadows = echo().dawn.shadows;
  const [, name] = shadows.find(([cycles]) => cycles >= end) ?? shadows[shadows.length - 1];
  return name;
}

class EchoFight {
  constructor(roof, dusk, random = Math.random) {
    this.roof = roof;
    this.dusk = dusk;
    this.dawn = null;
    this.dnd = null;
    this.random = random;
    this.phase = 1;
    this.tickCount = 0;
    this.events = [];
    this.stopped = false;
    /** Dusk is down: no more attacks, only the death and the reward to come. */
    this.over = false;
    this.nextDuskAttack = echo().dusk.firstAttackTicks;
    this.lastTrample = -Infinity;
    /** The fire on the roof by tile: { object, rose }. */
    this.fires = new Map();
    /** The player's tile at the end of the last tick: what Dusk decides his attack from. */
    this.lastTile = null;
    dusk.__ggFight = this;
    dusk.__ggEcho = true;
    dusk.__ggActive = true;
  }

  /**
   * Runs `action` `ticks` from now, unless the fight has stopped. From outside the fight's own tick
   * (a hit's death, before this server tick's fight tick has run) "now" is the coming fight tick.
   */
  at(ticks, action) {
    this.events.push({ tick: this.tickCount + Math.max(0, ticks) + (this.inTick ? 0 : 1), action });
  }

  /** Whether a hit on this gargoyle lands: any of them once it can be attacked, until Dusk is down. */
  vulnerable(npc) {
    return !this.stopped && !this.over && [this.dusk, this.dawn, this.dnd].includes(npc) && npc.__ggActive === true;
  }

  player() {
    return this.roof.players()[0] ?? null;
  }

  // ------------------------------------------------------------------ the tick

  tick(players) {
    if (this.stopped) return;
    this.tickCount += 1;
    this.inTick = true;
    try {
      this.runTick(players);
    } finally {
      this.inTick = false;
    }
  }

  runTick(players) {
    const player = players[0] ?? null;
    if (!this.over && this.dusk.getHitpoints() <= 0) this.duskDown();
    this.runEvents();
    if (this.stopped) return;
    if (this.tickCount === 1) {
      // Held for his arrival only: a held angle would override facing the player every tick.
      this.dusk.setFaceAngle?.(null);
      if (player) this.dusk.setMobileInteraction?.(player);
    }
    if (!this.over && player) {
      this.checkPhases();
      if (this.tickCount >= this.nextDuskAttack) {
        this.nextDuskAttack = this.tickCount + echo().dusk.attackTicks;
        this.duskAttack(player);
      }
      this.minionAttack(this.dawn, player, () => this.dawnAttack(player));
      this.minionAttack(this.dnd, player, () => this.dndAttack(player));
      this.tickTrample(player);
    }
    this.lastTile = player ? player.getLocation().clone() : null;
  }

  runEvents() {
    for (;;) {
      const due = this.events.filter((event) => event.tick <= this.tickCount);
      if (due.length === 0) return;
      this.events = this.events.filter((event) => event.tick > this.tickCount);
      for (const event of due) {
        if (this.stopped) return;
        event.action();
      }
    }
  }

  // ------------------------------------------------------------------ phases

  fraction() {
    return this.dusk.getHitpoints() / Math.max(1, this.dusk.getMaxHitpoints());
  }

  checkPhases() {
    const { phases } = echo();
    const left = this.fraction();
    if (!this.dawn && left < phases.dawnBelow) this.dawn = this.bringIn("dawn");
    if (!this.dnd && left < phases.dndBelow) this.dnd = this.bringIn("definitely-not-dusk");
    if (this.phase === 1 && left < phases.phase2Below) this.beginPhase2();
  }

  /**
   * Dawn or Definitely Not Dusk appears on the far side of their perch with their statue gone,
   * steps onto it a tile a tick, and can be attacked once they land.
   */
  bringIn(role) {
    const { Animation } = Common.core;
    const { arena } = echo();
    const ids = Common.echoIds;
    const dawn = role === "dawn";
    const settings = dawn ? echo().dawn : echo().dnd;
    const [x, y] = dawn ? arena.dawnSpawn : arena.dndSpawn;
    const npc = this.roof.spawn(dawn ? ids.npcs.dawnSpawn : ids.npcs.dndSpawn, [x, y], role);
    npc.__ggFight = this;
    npc.__ggEcho = true;
    npc.__ggActive = false;
    npc.setUntargetable?.(true);
    npc.getMovementQueue?.().setBlockMovement?.(true);
    // Added already turned toward their perch (live's spawn angle), then held at the recorded angle.
    npc.setFace?.(Common.core.Direction[dawn ? arena.dawnSpawnFace : arena.dndSpawnFace]);
    npc.setFaceAngle?.(dawn ? arena.dawnFaceAngle : arena.dndFaceAngle);
    npc.performAnimation(new Animation(dawn ? ids.seqs.dawnSpawn : ids.seqs.dndSpawn));
    const statue = dawn ? Common.ids.varbits.dawnStatueHidden : Common.ids.varbits.duskStatueHidden;
    this.roof.player.getPacketSender().sendVarbit(statue, 1);
    const step = dawn ? -1 : 1;
    const moveAt = dawn ? settings.flyAfterTicks : settings.jumpAfterTicks;
    // Live moves them a tile a tick without the jump flag (to the tile beside the plinth they were
    // added on) while the jump or flight plays. That sequence delays a walk until it ends, so
    // clients that queue those moves as walks hold them on the plinth and the jump lands inside it.
    // One exact move over the same ticks carries them off it as the sequence plays, at their angle.
    this.at(moveAt, () => {
      npc.performAnimation(new Animation(dawn ? ids.seqs.dawnFly : ids.seqs.dndJump));
      const to = npc.getLocation().transform(step * arena.perchSteps, 0);
      if (npc.exactMove) {
        npc.exactMove(to, { endCycles: arena.perchSteps * CYCLES_PER_TICK, angle: dawn ? arena.dawnFaceAngle : arena.dndFaceAngle });
      } else {
        npc.moveTo(to);
      }
    });
    this.at(settings.activeTicks, () => {
      if (npc.getHitpoints() <= 0) return;
      npc.setNpcTransformationId(dawn ? ids.npcs.dawn : ids.npcs.dnd);
      npc.setFaceAngle?.(null);
      npc.setUntargetable?.(false);
      npc.__ggActive = true;
      const player = this.player();
      if (player) npc.setMobileInteraction?.(player);
      npc.__ggNextAttack = this.tickCount + settings.firstAttackTicks;
    });
    return npc;
  }

  /** Below 30%: Dusk leaps south and the player is flung against the bell, which swings. */
  beginPhase2() {
    if (this.over || this.phase === 2) return;
    const { Animation, ForceMovement, ForceMovementTask, Location, TaskManager } = Common.core;
    const { arena, dusk } = echo();
    const ids = Common.echoIds;
    const p2 = dusk.phase2;
    this.phase = 2;
    this.dusk.exactMove?.(Common.toLocation(arena.duskPhase2), { endCycles: p2.seqCycles });
    this.dusk.performAnimation(new Animation(ids.seqs.special));
    this.nextDuskAttack = this.tickCount + dusk.afterPhase2Ticks;
    // No trample while the player is in the air.
    this.lastTrample = this.tickCount + p2.flungTicks - echo().trample.every;
    const player = this.player();
    if (!player) return;
    const from = player.getLocation().clone?.() ?? player.getLocation();
    const [tx, ty] = arena.flungTo;
    const delta = new Location(tx - from.getX(), ty - from.getY(), 0);
    if (delta.getX() !== 0 || delta.getY() !== 0) {
      TaskManager.submit(new ForceMovementTask(player, p2.flungTicks, new ForceMovement(from, delta, 0, p2.flungCycles, 0, ids.seqs.flyback)));
    }
    player.forceChat?.(p2.flungSay);
    for (const [sound, delay] of p2.flungSounds) player.getPacketSender().sendSound(sound, 1, delay);
    this.at(p2.bellAfterTicks, () => {
      const bell = this.roof.bell;
      if (bell) player.getPacketSender().sendObjectAnimation(bell, new Animation(ids.seqs.bell));
    });
  }

  // ------------------------------------------------------------------ Dusk (Echo)

  duskAttack(player) {
    const fp = footprint(this.dusk);
    const tile = this.lastTile ?? player.getLocation();
    this.dusk.setMobileInteraction?.(player);
    if (besideSide(fp, tile.getX(), tile.getY())) this.cone(player, fp, tile);
    else this.orbs(player, fp);
    if (this.phase === 2) this.line(player, fp, tile);
  }

  cone(player, fp, tile) {
    const { Animation } = Common.core;
    const { cone, seqDelay } = echo().dusk;
    const ids = Common.echoIds;
    this.dusk.performAnimation(new Animation(ids.seqs.slash, seqDelay));
    const tiles = coneTiles(fp, tile.getX(), tile.getY()).filter((t) => this.onRoof(t.x, t.y));
    for (const t of tiles) this.tileGraphic(ids.spotanims.cone, t.x, t.y, t.delay);
    for (const [sound, delay] of cone.sounds) player.getPacketSender().sendSound(sound, 1, delay);
    // From phase 2 it hits three times, each up to the phase-2 maximum (Wiki).
    const hits = this.phase === 2 ? cone.phase2.hits : 1;
    const max = this.phase === 2 ? cone.phase2.max : cone.max;
    this.hitIfStill(player, tiles, () => {
      for (let i = 0; i < hits; i++) Common.hurtPlayer(player, Common.randomInt(cone.min, max));
    });
  }

  /**
   * A player still on one of `tiles` at the end of the tick after the attack is hit the tick
   * after that: queued now, the hit queue (which runs before movement) shows it next tick.
   */
  hitIfStill(player, tiles, hit) {
    const lit = new Set(tiles.map((t) => key(t.x, t.y)));
    this.at(1, () => {
      if (this.over || !this.present(player)) return;
      const at = player.getLocation();
      if (lit.has(key(at.getX(), at.getY()))) hit();
    });
  }

  orbs(player, fp) {
    const { Animation, Projectile, PendingHit, World } = Common.core;
    const { orbs } = echo().dusk;
    const ids = Common.echoIds;
    this.dusk.performAnimation(new Animation(ids.seqs.ranged));
    const from = Projectile.centreOf(this.dusk);
    const distance = offset(fp, player.getLocation().getX(), player.getLocation().getY()).distance;
    orbs.starts.forEach((start, index) => {
      const end = start + orbs.flightBase + orbs.flightPerTile * distance;
      new Projectile(from, player.getLocation(), player, ids.spotanims.orb, start, end,
        engineHeight(orbs.startHeight), engineHeight(orbs.endHeight), this.roof.area ?? null).withAngle(0).withProgress(0).sendProjectile();
      this.at(Projectile.ticksToLand(end), () => {
        if (this.over || !this.present(player)) return;
        const hit = new PendingHit(this.dusk, player, ranged(), { delay: 0 });
        if (hit.isAccurate()) {
          const { PrayerHandler } = Common.core;
          const max = PrayerHandler.isActivated(player, PrayerHandler.PROTECT_FROM_MISSILES) ? orbs.protectedMax : orbs.max;
          const damage = index === 0 ? max : Common.randomInt(0, max);
          hit.markProtectionBypassed();
          hit.getHits()[0].setDamage(Math.min(damage, player.getHitpoints()));
          hit.updateTotalDamage();
        }
        player.getCombat().getHitQueue().addPendingHit(hit, World.getProcessCycle());
      });
    });
  }

  /** Phase 2: the echoing flames toward the player, the fire rising behind them tile by tile. */
  line(player, fp, tile) {
    const { line } = echo().dusk;
    const ids = Common.echoIds;
    const tiles = lineTiles(fp, tile.getX(), tile.getY()).filter((t) => this.onRoof(t.x, t.y));
    this.hitIfStill(player, tiles, () => {
      for (let i = 0; i < line.hits; i++) Common.hurtPlayer(player, Common.randomInt(line.min, line.max));
    });
    for (const t of tiles) {
      this.tileGraphic(ids.spotanims.line, t.x, t.y, t.delay);
      this.at(1 + Math.floor(t.delay / CYCLES_PER_TICK), () => this.raiseFire(t.x, t.y));
    }
    const sounded = tiles.find((t) => t.delay === line.stepDelay * line.soundStep) ?? tiles[tiles.length - 1];
    if (sounded) player.getPacketSender().sendAreaSound(line.sound, sounded.x, sounded.y, 0, 1, sounded.delay, line.soundRange);
  }

  raiseFire(x, y) {
    const { GameObject, ObjectManager, Animation } = Common.core;
    const { line } = echo().dusk;
    const ids = Common.echoIds;
    const old = this.fires.get(key(x, y));
    if (old) ObjectManager.deregister(old.object, true);
    const object = new GameObject(ids.locs.fire, Common.toLocation([x, y, 0]), line.fireShape, line.fireRotation, this.roof.area ?? null);
    ObjectManager.register(object, true);
    const fire = { object, rose: this.tickCount };
    this.fires.set(key(x, y), fire);
    this.at(line.fireTicks - 1, () => {
      if (this.fires.get(key(x, y)) !== fire) return;
      this.roof.player.getPacketSender().sendObjectAnimation(object, new Animation(ids.seqs.fireEnd));
    });
    this.at(line.fireTicks, () => this.putOut(x, y, fire));
  }

  putOut(x, y, fire) {
    if (this.fires.get(key(x, y)) !== fire) return;
    this.fires.delete(key(x, y));
    Common.core.ObjectManager.deregister(fire.object, true);
  }

  /** Under Dusk's body: trampled, now and then while the player stays. */
  tickTrample(player) {
    const { trample } = echo();
    if (this.tickCount - this.lastTrample < trample.every) return;
    const at = player.getLocation();
    if (offset(footprint(this.dusk), at.getX(), at.getY()).distance !== 0) return;
    this.lastTrample = this.tickCount;
    Common.hurtPlayer(player, Common.randomInt(trample.min, trample.max));
    player.sendMessage(Common.message("trampled"));
  }

  // ------------------------------------------------------------------ Dawn and Definitely Not Dusk

  minionAttack(npc, player, attack) {
    if (!npc || npc.__ggDown || npc.__ggActive !== true || npc.getHitpoints() <= 0 || this.tickCount < npc.__ggNextAttack) return;
    const settings = npc === this.dawn ? echo().dawn : echo().dnd;
    npc.__ggNextAttack = this.tickCount + (this.phase === 2 ? settings.phase2Ticks : settings.phase1Ticks);
    attack();
  }

  /** Beside her, a kick; otherwise three stone blasts, one on the player's tile. */
  dawnAttack(player) {
    const { Animation, Graphic, Projectile, PrayerHandler } = Common.core;
    const settings = echo().dawn;
    const ids = Common.echoIds;
    const dawn = this.dawn;
    if (offset(footprint(dawn), player.getLocation().getX(), player.getLocation().getY()).distance === 1) {
      dawn.performAnimation(new Animation(ids.seqs.dawnKick));
      this.at(1, () => {
        if (this.over || !this.present(player) || dawn.getHitpoints() <= 0) return;
        Common.hurtPlayer(player, Common.randomInt(0, settings.kickMax));
      });
      return;
    }
    dawn.performAnimation(new Animation(ids.seqs.dawnStun));
    // One on the tile the player stood on at the end of the last tick.
    const centre = this.lastTile ?? player.getLocation();
    const targets = [centre];
    for (let attempt = 0; targets.length < settings.blasts && attempt < 40; attempt++) {
      const r = settings.blastRange;
      const tile = centre.transform(Common.randomInt(-r, r), Common.randomInt(-r, r));
      if (!this.onRoof(tile.getX(), tile.getY()) || targets.some((t) => t.getX() === tile.getX() && t.getY() === tile.getY())) continue;
      targets.push(tile);
    }
    const from = Projectile.centreOf(dawn);
    for (const tile of targets) {
      const distance = Math.max(Math.abs(tile.getX() - from.getX()), Math.abs(tile.getY() - from.getY()));
      const end = settings.flightBase + settings.flightPerTile * distance;
      this.tileGraphic(ids.spotanims[blastShadow(end)], tile.getX(), tile.getY(), 0);
      this.tileGraphic(ids.spotanims.blastImpact, tile.getX(), tile.getY(), end, settings.impactHeight);
      player.getPacketSender().sendAreaSound(settings.sound, tile.getX(), tile.getY(), tile.getZ(), 1, end, settings.soundRange);
      new Projectile(from, tile, null, ids.spotanims.blast, settings.launch, end, engineHeight(settings.startHeight), engineHeight(settings.endHeight),
        this.roof.area ?? null).withAngle(0).withProgress(0).sendProjectile();
      // Live traps the player on its tile at the end of the tick before it lands and still there
      // as it lands (17 of 19; none of 6 who stepped off, none of 4 who stepped on).
      const lands = Projectile.ticksToLand(end);
      const onTile = () => {
        const at = player.getLocation();
        return at.getX() === tile.getX() && at.getY() === tile.getY();
      };
      let before = lands <= 1 && onTile();
      if (lands > 1) this.at(lands - 1, () => { before = onTile(); });
      this.at(lands, () => {
        if (this.over || !this.present(player) || !before || !onTile()) return;
        const protect = PrayerHandler.isActivated(player, PrayerHandler.PROTECT_FROM_MISSILES);
        Common.hurtPlayer(player, protect ? settings.protectedMax : Common.randomInt(0, settings.max));
        bind(player, settings.freezeTicks);
        player.sendMessage(Common.message("stoned"));
        player.performGraphic(new Graphic(ids.spotanims.stoned));
      });
    }
  }

  /** Debris across the roof, a few rocks within 3 tiles of the player (their own tile now and then), as the normal rockfall falls. */
  dndAttack(player) {
    const { Animation, Projectile } = Common.core;
    const { rockfall, roof } = Common.data;
    const settings = echo().dnd;
    const ids = Common.ids;
    this.dnd.performAnimation(new Animation(Common.echoIds.seqs.dndDebris));
    const base = player.getLocation();
    const [minX, maxX, minY, maxY] = roof.floor;
    const tiles = new Map();
    const fill = (count, pick) => {
      for (let attempt = 0; tiles.size < count && attempt < 80; attempt++) {
        const tile = pick();
        if (!this.onRoof(tile.getX(), tile.getY())) continue;
        tiles.set(key(tile.getX(), tile.getY()), tile);
      }
    };
    const near = () => Common.randomInt(-rockfall.aimedRange, rockfall.aimedRange);
    fill(rockfall.aimed, () => base.transform(near(), near()));
    fill(Common.randomInt(...settings.rocks), () => Common.toLocation([Common.randomInt(minX, maxX), Common.randomInt(minY, maxY), 0]));
    for (const tile of tiles.values()) {
      const speed = rockfall.speeds[Common.randomInt(0, rockfall.speeds.length - 1)];
      const start = Common.randomInt(...rockfall.startCycles);
      this.tileGraphic(ids.spotanims[speed.shadow], tile.getX(), tile.getY(), start - rockfall.startCycles[0]);
      player.getPacketSender().sendAreaSound(rockfall.sound, tile.getX(), tile.getY(), 0, 1, speed.soundDelay, rockfall.soundRadius);
      new Projectile(tile.transform(-1, -1), tile, null, ids.spotanims.falling, start, speed.endCycles,
        rockfall.startHeight, rockfall.endHeight, this.roof.area ?? null).withAngle(0).withProgress(0).sendProjectile();
      this.at(speed.ticks, () => {
        if (this.over || !this.present(player)) return;
        // Where the player stood at the end of the tick before it lands (lastTile until this tick ends).
        const at = this.lastTile ?? player.getLocation();
        if (at.getX() !== tile.getX() || at.getY() !== tile.getY()) return;
        Common.hurtPlayer(player, Common.randomInt(settings.min, settings.max));
        knockOut(player, settings.stunTicks);
      });
    }
  }

  // ------------------------------------------------------------------ the end

  /**
   * Dusk is down: the fight's duration, and the other two die with him. His own death (7 ticks, the
   * cache's) ends the encounter (Kills.GrotesqueGuardians.js).
   */
  duskDown() {
    if (this.over) return;
    const { Animation } = Common.core;
    const { death } = echo();
    const ids = Common.echoIds;
    this.over = true;
    this.downAt = this.tickCount;
    this.downCycle = Common.core.World.getProcessCycle();
    this.events = [];
    this.silence(this.dusk);
    this.dusk.setMobileInteraction?.(null);
    this.dusk.performAnimation(new Animation(ids.seqs.duskDeath));
    this.at(death.duskSmashTicks, () => {
      this.dusk.performAnimation(new Animation(ids.seqs.duskSmash));
      this.dusk.setNpcTransformationId(ids.npcs.duskDeath);
      this.roof.redressEcho(this.dusk, "dusk-death");
    });
    for (const npc of [this.dnd, this.dawn]) if (npc && !npc.__ggDown) this.minionDies(npc, death.othersAfterTicks);
    this.at(death.duskGoneTicks - REMOVAL_LEAD, () => this.roof.removeNpc(this.dusk));
    this.at(death.duskGoneTicks, () => this.roof.completeEcho(this));
    require("./Kills.GrotesqueGuardians").echoDuskDown(this.roof);
  }

  /**
   * An Echo gargoyle at 0 hitpoints: its death is the fight's, not the core's (which would turn it
   * back into its base form as it leaves). Answers whether `npc` is one of this fight's.
   */
  gargoyleDown(npc) {
    if (npc === this.dusk) {
      this.duskDown();
      return true;
    }
    if (npc !== this.dawn && npc !== this.dnd) return false;
    if (!npc.__ggDown && !this.over) this.minionDies(npc, 0);
    return true;
  }

  /**
   * Dawn or Definitely Not Dusk dying, `lead` ticks from now (a tick after Dusk when they go with
   * him): Dawn's death in her dying form, then her smash in her death form; Definitely Not Dusk's
   * smash in his; each gone a few ticks later, with no credit of its own.
   */
  minionDies(npc, lead) {
    const { Animation } = Common.core;
    const { death } = echo();
    const ids = Common.echoIds;
    npc.__ggDown = true;
    this.silence(npc);
    if (npc === this.dawn) {
      this.at(lead, () => {
        npc.performAnimation(new Animation(ids.seqs.dawnDeath));
        npc.setNpcTransformationId(ids.npcs.dawnDying);
      });
      this.at(lead + death.dawnSmashAfter, () => {
        npc.performAnimation(new Animation(ids.seqs.dawnSmash));
        npc.setNpcTransformationId(ids.npcs.dawnDeath);
        this.roof.redressEcho(npc, "dawn-death");
      });
      this.at(lead + death.dawnGoneAfter - REMOVAL_LEAD, () => this.roof.removeNpc(npc));
      return;
    }
    this.at(lead, () => {
      npc.performAnimation(new Animation(ids.seqs.duskSmash));
      npc.setNpcTransformationId(ids.npcs.duskDeath);
      this.roof.redressEcho(npc, "definitely-not-dusk-death");
    });
    this.at(lead + death.dndGoneAfter - REMOVAL_LEAD, () => this.roof.removeNpc(npc));
  }

  /** A gargoyle that is dying: out of the fight, nothing more to take. */
  silence(npc) {
    npc.__ggActive = false;
    npc.setUntargetable?.(true);
    npc.getCombat?.()?.reset?.();
    npc.setHitpointsLocked?.(true);
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.events = [];
    for (const fire of this.fires.values()) Common.core.ObjectManager.deregister(fire.object, true);
    this.fires.clear();
    for (const npc of [this.dusk, this.dawn, this.dnd]) if (npc && npc.__ggFight === this) npc.__ggFight = null;
  }

  // ------------------------------------------------------------------ helpers

  present(player) {
    return player.isRegistered?.() !== false && player.getHitpoints() > 0 && this.roof.players().includes(player);
  }

  onRoof(x, y) {
    return this.roof.contains(Common.toLocation([x, y, 0]));
  }

  tileGraphic(id, x, y, delay = 0, height = 0) {
    const { Graphic } = Common.core;
    if (id == null) return;
    for (const player of this.roof.players()) player.getPacketSender().sendGraphic(Graphic.delayed(id, delay, height), Common.toLocation([x, y, 0]));
  }
}

module.exports = { EchoFight, coneTiles, lineTiles, besideSide, offset, footprint, blastShadow, BOSS };
