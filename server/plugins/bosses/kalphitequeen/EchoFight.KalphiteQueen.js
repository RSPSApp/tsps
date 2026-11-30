"use strict";
/**
 * The Echo of the Kalphite Queen (Wiki: Kalphite Queen (Echo)), as the Leagues play it
 * (data/kalphite-queen.json `echo`; facts and recordings in docs/echo-kalphite-queen.md):
 * - She attacks every 4 ticks, 5 after a magic attack. Crawling, she bites or claws a player in
 *   melee range and casts magic after one to three of those; airborne, she fires spines and casts
 *   magic after two to four. Magic and spines always hit, up to 49 and 35, unless prayed against
 *   when they land; an unprayed magic hit also drains 10 Prayer.
 * - A player out of reach (crawling: beyond melee range; airborne: more than 7 tiles away) gets a
 *   piercing attack instead, through prayer, with "The Queen punishes your distance with a
 *   piercing attack!".
 * - Her yellow bar fills over 24 ticks from her first attack. Full, she screeches "Bzzzz!" and
 *   calls lightning: crawling, five casts 2 ticks apart, each striking 2 ticks later round her
 *   (3 to 6 tiles out from her middle) and under her (0 to 2) in turn, starting and ending round
 *   her; airborne, six casts 3 ticks apart, from 2 ticks after the screech, each a 3-wide line
 *   toward the player, shadowed as it is cast and struck 2 ticks later. A player on a struck tile
 *   takes 12-33 through prayer; a worker there is killed, a guardian the tick after. She attacks
 *   again 13 ticks after the screech crawling, 23 airborne, and the bar fills again from that attack.
 * - Her molt (Encounter.KalphiteQueen.js) shows the Echo's emerging graphic and legs, turned to the
 *   side of her the player is on; the airborne
 *   form attacks 14 ticks after it starts.
 * It runs on its own tick task: the Queen's combat method gives an Echo Queen no attack of its own.
 */
const data = require("../data/kalphite-queen.json").echo;
const Encounter = require("./Encounter.KalphiteQueen");

const BOSS = "kalphite-queen";
/** Recorded projectile heights are wire values; the engine's projectiles multiply by 4. */
const engineHeight = (wire) => Math.round(wire / 4);
const key = (x, y) => `${x},${y}`;
const CYCLES_PER_TICK = 30;

let core = null;
let ids = null;
const styles = {};

function init(pluginCore) {
  core = pluginCore;
  ids = null;
}

/** Every gameval the fight uses, resolved once; throws naming the first one missing from the cache. */
function resolveIds() {
  if (ids) return ids;
  const { CacheDefinitions } = core;
  const lookup = (kind, name) => {
    const getter = { seq: "getSeqId", spotanim: "getSpotanimId", loc: "getLocId", npc: "getNpcId" }[kind];
    const id = CacheDefinitions[getter](name);
    if (!Number.isInteger(id) || id < 0) throw new Error(`Echo Kalphite Queen: missing cache ${kind} ${name}`);
    return id;
  };
  const { magic, ranged, punish, special, molt } = data;
  ids = {
    melee: data.melee.map((row) => ({ ...row, seq: lookup("seq", row.seq) })),
    magic: {
      ground: { seq: lookup("seq", magic.ground.seq), spotanim: lookup("spotanim", magic.ground.spotanim) },
      air: { seq: lookup("seq", magic.air.seq), spotanim: lookup("spotanim", magic.air.spotanim) },
      projectile: lookup("spotanim", magic.projectile),
      impact: lookup("spotanim", magic.impact),
    },
    ranged: { seq: lookup("seq", ranged.seq), projectile: lookup("spotanim", ranged.projectile) },
    punish: {
      ground: lookup("seq", punish.ground.seq),
      air: lookup("seq", punish.air.seq),
      projectile: lookup("spotanim", punish.projectile),
    },
    special: {
      lightning: lookup("spotanim", special.lightning),
      impact: lookup("spotanim", special.impact),
      shadow: lookup("spotanim", special.air.shadow),
      ground: { seq: lookup("seq", special.ground.seq), spotanim: lookup("spotanim", special.ground.spotanim) },
      air: { seq: lookup("seq", special.air.seq), spotanim: lookup("spotanim", special.air.spotanim) },
    },
    molt: { spotanim: lookup("spotanim", molt.spotanim), legs: lookup("loc", molt.legs) },
    kills: new Map(special.kills.map(([name, ticks]) => [lookup("npc", name), ticks])),
    room: data.room.map((name) => lookup("npc", name)),
  };
  return ids;
}

/** The style a scripted hit is dealt and prayed against in (they are not combat-engine attacks). */
function style(type) {
  if (!styles[type]) {
    const { CombatMethod, CombatType } = core;
    const combatType = CombatType[type];
    styles[type] = new (class extends CombatMethod {
      type() { return combatType; }
      hits() { return []; }
    })();
  }
  return styles[type];
}

/** Her footprint and its middle tile, where her attacks and lightning start. */
function footprint(npc) {
  const at = npc.getLocation();
  const size = Math.max(1, npc.getSize?.() ?? 1);
  const half = Math.floor(size / 2);
  return { x: at.getX(), y: at.getY(), z: at.getZ(), size, cx: at.getX() + half, cy: at.getY() + half };
}

/** Chebyshev distance from the footprint's edge (0 under her). */
function distanceFrom(fp, x, y) {
  const along = (value, low) => (value < low ? low - value : value > low + fp.size - 1 ? value - (low + fp.size - 1) : 0);
  return Math.max(along(x, fp.x), along(y, fp.y));
}

/** The tiles `low` to `high` rings out from (cx, cy), each timed by its ring. */
function ringTiles(cx, cy, low, high, stepDelay = data.special.stepDelay) {
  const tiles = [];
  for (let dx = -high; dx <= high; dx++) {
    for (let dy = -high; dy <= high; dy++) {
      const ring = Math.max(Math.abs(dx), Math.abs(dy));
      if (ring >= low) tiles.push({ x: cx + dx, y: cy + dy, delay: stepDelay * ring });
    }
  }
  return tiles.sort((a, b) => a.delay - b.delay);
}

/**
 * Where the airborne lightning goes for a player at (px, py): `beyond` tiles past them, in the one of
 * eight directions nearest the way they are from her middle. Ours: south for a player on her middle.
 */
function aimAt(cx, cy, px, py, beyond = data.special.air.beyond) {
  const dx = px - cx;
  const dy = py - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy - beyond };
  const octant = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  const ux = Math.round(Math.cos((octant * Math.PI) / 4));
  const uy = Math.round(Math.sin((octant * Math.PI) / 4));
  return { x: px + ux * beyond, y: py + uy * beyond };
}

/**
 * The airborne lightning's line from (cx, cy) to (tx, ty): each step's tile and the two beside it
 * across the line (on a diagonal, the two between it and the last step), each timed by its
 * Chebyshev distance from her middle.
 */
function lineTiles(cx, cy, tx, ty, stepDelay = data.special.stepDelay) {
  const dx = tx - cx;
  const dy = ty - cy;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  const seen = new Map();
  const add = (x, y) => {
    if (!seen.has(key(x, y))) seen.set(key(x, y), { x, y, delay: stepDelay * Math.max(Math.abs(x - cx), Math.abs(y - cy)) });
  };
  for (let step = 0; step <= steps; step++) {
    const x = cx + Math.round((step * dx) / (steps || 1));
    const y = cy + Math.round((step * dy) / (steps || 1));
    add(x, y);
    if (Math.abs(dx) > Math.abs(dy)) { add(x, y - 1); add(x, y + 1); }
    else if (Math.abs(dy) > Math.abs(dx)) { add(x - 1, y); add(x + 1, y); }
    else if (step > 0) { add(x - sx, y); add(x, y - sy); }
  }
  return [...seen.values()].sort((a, b) => a.delay - b.delay);
}

/** A spine's or the piercing attack's flight, in cycles, to a target `tiles` from her middle. */
function flightCycles(tiles) {
  const { base, perTile, min } = data.flight;
  return Math.max(min, base + perTile * tiles);
}

/** The tick a spine's or piercing shot's hit lands on, after a flight of `cycles`. */
function landingTicks(cycles) {
  return Math.max(1, Math.floor((cycles - data.flight.hitLead) / CYCLES_PER_TICK));
}

/** The legs' rotation: the side of her the player is on, as she faces them. */
function legsRotation(fp, at) {
  const dx = at.getX() - fp.cx;
  const dy = at.getY() - fp.cy;
  const side = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "east" : "west") : (dy > 0 ? "north" : "south");
  return data.molt.legsRotation[side];
}

function randomInt(low, high, random) {
  return low + Math.floor(random() * (high - low + 1));
}

class EchoFight {
  constructor(session, npc, random = Math.random) {
    resolveIds();
    this.session = session;
    this.npc = npc;
    this.random = random;
    this.tickCount = 0;
    this.events = [];
    this.stopped = false;
    /** Her last form is down: no more attacks. */
    this.over = false;
    /** The cycle her last form died on, which the Echo's time ends at. */
    this.diedAt = null;
    /** She has started attacking in her current form. */
    this.engaged = false;
    this.nextAttack = 0;
    /** The tick her bar started filling, or null while it waits for her next attack. */
    this.barStart = null;
    /** Mid-special: no ordinary attacks until `nextAttack`. */
    this.special = false;
    this.magicIn = this.drawMagic();
    this.legs = null;
  }

  get player() {
    return this.session.player;
  }

  form() {
    return Encounter.isAirborne(this.npc) ? "air" : "ground";
  }

  /** Between her first form's death and the airborne form taking over. */
  get molting() {
    return Encounter.isMolting(this.npc);
  }

  /** Normal attacks before her next magic attack. */
  drawMagic() {
    const [low, high] = data.magicAfter[this.form()];
    return randomInt(low, high, this.random);
  }

  at(ticks, action) {
    this.events.push({ tick: this.tickCount + Math.max(0, ticks), action });
  }

  present() {
    const player = this.player;
    return !!player && player.isRegistered?.() !== false && player.getHitpoints() > 0
      && player.getPrivateArea?.() === this.session.area;
  }

  /** How far the combat engine lets her attack from: her approach until she has engaged, then the whole chamber. */
  reach() {
    return this.engaged ? data.engagedReach : data.engageDistance;
  }

  /** The combat engine found her target in range: her first attack in this form, and the Echo's time starts. */
  engage() {
    if (this.engaged || this.emerging || this.stopped || this.over || this.molting || !this.present()) return;
    this.engaged = true;
    if (!this.timed) {
      this.timed = true;
      this.session.retime?.(this.form());
    }
    this.attack();
  }

  tick() {
    if (this.stopped) return;
    this.tickCount += 1;
    if (!this.over && this.npc.getHitpoints() <= 0 && !this.molting && this.form() === "air") this.down();
    // Her last crawling hit stops everything she had under way; the molt then schedules its own.
    if (this.molting && !this.halted) {
      this.halted = true;
      this.events = [];
      this.special = false;
    }
    this.runEvents();
    if (this.stopped || this.over || this.molting || !this.engaged || !this.present()) return;
    if (this.special) {
      if (this.tickCount < this.nextAttack) return;
      this.special = false;
    }
    if (this.barStart !== null && this.tickCount - this.barStart >= data.special.chargeTicks) {
      this.startSpecial();
      return;
    }
    if (this.tickCount >= this.nextAttack) this.attack();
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

  // ------------------------------------------------------------------ attacks

  attack() {
    const player = this.player;
    const form = this.form();
    const fp = footprint(this.npc);
    const at = player.getLocation();
    if (this.barStart === null) {
      this.barStart = this.tickCount;
      const { headbar, fill, cycles } = data.special;
      this.npc.showHeadbar?.(headbar, { fill: 0, endFill: fill, duration: cycles });
    }
    this.npc.setMobileInteraction?.(player);
    let ticks = data.attackTicks;
    if (this.magicIn <= 0 && distanceFrom(fp, at.getX(), at.getY()) <= data.punishBeyond[form]) {
      this.magic(fp, form);
      this.magicIn = this.drawMagic();
      ticks = data.afterMagicTicks;
    } else {
      // A piercing attack counts toward her next magic attack as any other does.
      this.magicIn -= 1;
      if (distanceFrom(fp, at.getX(), at.getY()) > data.punishBeyond[form]) this.punish(fp, form);
      else if (form === "ground") this.melee();
      else this.spine(fp);
    }
    this.nextAttack = this.tickCount + ticks;
  }

  melee() {
    const { Animation } = core;
    const total = ids.melee.reduce((sum, row) => sum + row.weight, 0);
    let pick = this.random() * total;
    const row = ids.melee.find((entry) => (pick -= entry.weight) < 0) ?? ids.melee[0];
    this.npc.performAnimation(new Animation(row.seq));
    this.sound(row.sound);
    this.queueHit(new core.PendingHit(this.npc, this.player, style("MELEE"), 0));
  }

  magic(fp, form) {
    const { Animation, Graphic } = core;
    const cast = data.magic;
    this.npc.performAnimation(new Animation(ids.magic[form].seq));
    this.npc.performGraphic(new Graphic(ids.magic[form].spotanim));
    this.areaSound(cast.castSound, fp.cx, fp.cy, fp.z, 0, cast.soundRange);
    this.projectile(fp, ids.magic.projectile, cast.delay, cast.end, cast[form].startHeight, cast.endHeight, cast.angle, cast.progress);
    const ticks = cast.impactTicks;
    this.queueHit(this.fixedHit("MAGIC", this.maxHit("magic"), ticks, false));
    this.at(ticks, () => {
      if (!this.present()) return;
      this.player.performGraphic(new Graphic(ids.magic.impact));
      this.sound(cast.impactSound);
      this.drainPrayer(cast.prayerDrain);
    });
  }

  /** An unprayed magic hit drains Prayer, shown as a prayer-drain hitsplat. */
  drainPrayer(amount) {
    const { PrayerHandler, Skill } = core;
    if (PrayerHandler.isActivated(this.player, PrayerHandler.PROTECT_FROM_MAGIC)) return;
    const skills = this.player.getSkillManager();
    const drained = Math.min(amount, skills.getCurrentLevel(Skill.PRAYER));
    if (drained <= 0) return;
    skills.decreaseCurrentLevel(Skill.PRAYER, drained, 0);
    this.player.showHitsplat(drained, { mine: data.magic.prayerDrainSplat, others: data.magic.prayerDrainSplat }, false);
  }

  spine(fp) {
    const { Animation } = core;
    this.npc.performAnimation(new Animation(ids.ranged.seq));
    this.sound(data.ranged.sound);
    const cycles = this.shoot(fp, ids.ranged.projectile, data.ranged.startHeight, data.ranged.endHeight);
    this.queueHit(this.fixedHit("RANGED", this.maxHit("ranged"), landingTicks(cycles), false));
  }

  punish(fp, form) {
    const { Animation } = core;
    this.npc.performAnimation(new Animation(ids.punish[form]));
    this.sound(data.punish.sound);
    this.player.sendMessage(data.punish.message);
    const cycles = this.shoot(fp, ids.punish.projectile, data.punish.startHeight, data.punish.endHeight);
    this.queueHit(this.fixedHit("RANGED", this.maxHit("ranged"), landingTicks(cycles), true));
  }

  /** A spine or piercing shot from her middle to the player; answers its flight in cycles. */
  shoot(fp, projectile, startHeight, endHeight) {
    const at = this.player.getLocation();
    const cycles = flightCycles(Math.max(Math.abs(at.getX() - fp.cx), Math.abs(at.getY() - fp.cy)));
    const { delay, angle, progress } = data.flight;
    this.projectile(fp, projectile, delay, cycles, startHeight, endHeight, angle, progress);
    return cycles;
  }

  projectile(fp, id, delay, end, startHeight, endHeight, angle, progress) {
    const { Location, Projectile } = core;
    new Projectile(new Location(fp.cx, fp.cy, fp.z), this.player.getLocation(), this.player, id, delay, end,
      engineHeight(startHeight), engineHeight(endHeight), this.session.area)
      .withSource(this.npc).withAngle(angle).withProgress(progress).sendProjectile();
  }

  /** The Wiki's per-style maximum (the dressed profile's), else her definition's. */
  maxHit(label) {
    const row = this.npc.__echoKqMaxHits?.find((entry) => entry.label === label);
    return Number.isInteger(row?.maxHit) ? row.maxHit : this.npc.getCurrentDefinition().getMaxHit();
  }

  /** A hit that always lands (Wiki: her magic and ranged are 100% accurate), read against prayer when it lands unless it pierces. */
  fixedHit(type, max, delay, pierce) {
    return new core.PendingHit(this.npc, this.player, style(type),
      { delay, damage: randomInt(0, max, this.random), rollAccuracy: false, bypassProtectionPrayer: pierce, experience: false });
  }

  queueHit(hit) {
    this.player.getCombat().getHitQueue().addPendingHit(hit, core.World.getProcessCycle());
  }

  // ------------------------------------------------------------------ the special

  startSpecial() {
    const { headbar, say } = data.special;
    const form = this.form();
    const spec = data.special[form];
    this.special = true;
    this.barStart = null;
    this.npc.removeHeadbar?.(headbar);
    this.npc.forceChat?.(say);
    this.npc.setMobileInteraction?.(null);
    const casts = form === "ground" ? spec.strikes.length : spec.casts;
    for (let index = 0; index < casts; index++) {
      this.at(spec.firstCast + index * spec.every, () => (form === "ground" ? this.castRings(spec.strikes[index]) : this.castLine()));
    }
    this.nextAttack = this.tickCount + spec.resumeTicks;
    // Her magic attacks count again from the special.
    this.magicIn = this.drawMagic();
    this.runEvents();
  }

  castSpecial(form) {
    const { Animation, Graphic } = core;
    const fp = footprint(this.npc);
    this.npc.performAnimation(new Animation(ids.special[form].seq));
    this.npc.performGraphic(new Graphic(ids.special[form].spotanim));
    for (const [sound, delay, range] of data.special.castSounds) this.areaSound(sound, fp.cx, fp.cy, fp.z, delay, range);
    return fp;
  }

  /** Crawling: lightning round her or under her, 2 ticks after the cast. */
  castRings(kind) {
    const fp = this.castSpecial("ground");
    const [low, high] = data.special.ground[kind];
    const tiles = ringTiles(fp.cx, fp.cy, low, high).map((tile) => ({ ...tile, z: fp.z }));
    this.at(data.special.strikeTicks, () => this.strike(tiles));
  }

  /** Airborne: a line toward the player, shadowed now and struck 2 ticks later. */
  castLine() {
    if (!this.present()) return;
    const fp = this.castSpecial("air");
    const at = this.player.getLocation();
    const target = aimAt(fp.cx, fp.cy, at.getX(), at.getY());
    this.npc.faceTile?.(new core.Location(target.x, target.y, fp.z));
    const tiles = lineTiles(fp.cx, fp.cy, target.x, target.y).map((tile) => ({ ...tile, z: fp.z }));
    this.tileGraphics(ids.special.shadow, tiles);
    this.at(data.special.strikeTicks, () => this.strike(tiles));
  }

  /** The lightning lands: a player standing on any of its tiles is struck through prayer, a kalphite there killed. */
  strike(tiles) {
    if (!this.present()) return;
    this.tileGraphics(ids.special.lightning, tiles);
    this.strikeKalphites(tiles);
    const at = this.player.getLocation();
    if (!tiles.some((tile) => tile.x === at.getX() && tile.y === at.getY())) return;
    const [low, high] = data.special.damage;
    this.queueHit(new core.PendingHit(this.npc, this.player, style("MAGIC"),
      { delay: 0, damage: randomInt(low, high, this.random), rollAccuracy: false, bypassProtectionPrayer: true, experience: false }));
    this.player.performGraphic(new core.Graphic(ids.special.impact));
    this.sound(data.special.impactSound);
  }

  /** Workers and guardians with any tile struck die of it, outright. */
  strikeKalphites(tiles) {
    const struck = new Set(tiles.map((tile) => key(tile.x, tile.y)));
    // The instance's own NPCs: the copied guardians and the workers hatched in it.
    for (const npc of this.session.area?.entities ?? []) {
      if (!npc.isNpc?.()) continue;
      const ticks = ids.kills.get(npc.getId?.());
      if (ticks === undefined || npc.getHitpoints() <= 0) continue;
      const fp = footprint(npc);
      let on = false;
      for (let dx = 0; dx < fp.size && !on; dx++) for (let dy = 0; dy < fp.size && !on; dy++) on = struck.has(key(fp.x + dx, fp.y + dy));
      if (!on) continue;
      if (ticks > 0) this.at(ticks, () => this.killKalphite(npc));
      else this.killKalphite(npc);
    }
  }

  killKalphite(npc) {
    if (npc.getHitpoints() <= 0 || this.stopped) return;
    npc.getCombat().getHitQueue().addPendingHit(new core.PendingHit(this.npc, npc, style("MAGIC"),
      { delay: 0, damage: npc.getHitpoints(), rollAccuracy: false, bypassProtectionPrayer: true, experience: false }), core.World.getProcessCycle());
  }

  // ------------------------------------------------------------------ the molt and the end

  /** Her first form is down and she molts (Encounter.KalphiteQueen.js): the Echo's emergence, then the airborne fight. */
  molt() {
    const { GameObject, Graphic, Location, ObjectManager } = core;
    const { molt } = data;
    this.events = [];
    this.engaged = false;
    /** Until the airborne form's first attack: the engine bringing her in does not start it early. */
    this.emerging = true;
    this.special = false;
    this.barStart = null;
    const fp = footprint(this.npc);
    this.npc.performGraphic(new Graphic(ids.molt.spotanim));
    this.areaSound(molt.sound, fp.x, fp.y, fp.z, 0, molt.soundRange);
    this.legs = new GameObject(ids.molt.legs, new Location(fp.x, fp.y, fp.z), molt.legsShape, legsRotation(fp, this.player.getLocation()), this.session.area ?? null);
    ObjectManager.register(this.legs, true);
    this.at(molt.legsTicks, () => this.clearLegs());
    this.at(molt.firstAttackTicks - 1, () => this.npc.removeHeadbar?.(data.special.headbar));
    this.at(molt.firstAttackTicks, () => {
      this.emerging = false;
      this.halted = false;
      if (!this.present() || this.over) return;
      this.engaged = true;
      this.magicIn = this.drawMagic();
      this.attack();
    });
  }

  clearLegs() {
    if (this.legs) core.ObjectManager.deregister(this.legs, true);
    this.legs = null;
  }

  /** Her airborne form is down: the fight is over and its time ends now. */
  down() {
    this.over = true;
    this.events = [];
    this.diedAt = core.World.getProcessCycle();
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.events = [];
    this.clearLegs();
  }

  // ------------------------------------------------------------------ helpers

  sound(id) {
    this.player.getPacketSender?.()?.sendSoundEffect?.(id, 1, 0, 255);
  }

  areaSound(id, x, y, z, delay, range) {
    this.player.getPacketSender?.()?.sendAreaSound?.(id, x, y, z, 1, delay, range);
  }

  tileGraphics(id, tiles) {
    const { Graphic, Location } = core;
    const sender = this.player.getPacketSender?.();
    if (!sender) return;
    for (const tile of tiles) sender.sendGraphic(Graphic.delayed(id, tile.delay), new Location(tile.x, tile.y, tile.z));
  }
}

/** The fight for an Echo session's Queen, on its own tick task. */
function begin(session, npc, random) {
  const fight = new EchoFight(session, npc, random);
  session.fight = fight;
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, null, false); }
    execute() {
      if (fight.stopped || session.ended) {
        fight.stop();
        this.stop();
        return;
      }
      fight.tick();
    }
  })());
  return fight;
}

module.exports = { BOSS, init, begin, resolveIds, EchoFight, ringTiles, lineTiles, aimAt, distanceFrom, footprint, flightCycles, landingTicks, legsRotation, data };
