"use strict";
/**
 * The Echo of Cerberus (Wiki: Cerberus (Echo)), as the Leagues play it (data/cerberus.json `echo`;
 * facts and recordings in docs/echo-cerberus.md):
 * - She sits until the player is past the fire wall (where they stood the tick before), checked 12
 *   ticks after she appears and every 4 after that, stands over 3 ticks and attacks the tick after. She never moves.
 * - One style for eight attacks: magic, then ranged, then melee, round again. The fourth and eighth
 *   are a lava spray instead; after the eighth she howls and changes style. She attacks every 6
 *   ticks, 8 after a spray and 12 after a howl. Her style ignores distance: she bites from afar.
 * - Magic is a hellfire ball with no animation, ranged a spinning bone ball, each from its own head,
 *   which turns with her toward the player; the bite lands at once. The spray's two flames leave
 *   from her two side heads.
 * - The spray ("Grrrrrrrrr") throws two flames 5 tiles from the player: the first north if that
 *   tile is open, else east, west or south; the second any other open way. Two lines of lava burn from there back to the player's tile; whoever stands on one
 *   as it reaches them takes 50, and each pool burns 13 a tick for as long as they stand in it. The
 *   pools last 2 minutes, or until she dies.
 * - The howl ("Aaarrrooooooo") comes three times, 2 ticks apart, each bringing a row of three
 *   Summoned Souls (one of each style, in a random order) that glide toward her. From 14 ticks
 *   after the first howl they attack one at a time, 2 ticks apart, west to east, nearest row first:
 *   30 each unless the matching protection prayer is up as the soul attacks (a switch that tick
 *   counts), with no prayer drain. They glide in view, as live's teleports without the jump flag.
 *   They walk back, mutter, and go 41 ticks after attacking.
 * - The first time she is damaged below half health she also howls the three rows, without changing style.
 * - At her death her pools go out; a soul that has not attacked yet vanishes when it would have.
 * Lava and souls hit as plain damage, not as her attacks. It runs on its own tick task: her combat
 * method gives an Echo Cerberus no attack of its own.
 */
const Common = require("./Common.Cerberus");

const CYCLES_PER_TICK = 30;
/** Recorded projectile heights are wire values; the engine's projectiles multiply by 4. */
const engineHeight = (wire) => Math.round(wire / 4);
const key = (x, y) => `${x},${y}`;
const DIRECTIONS = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]];
const COMPASS = { N: [0, 1], NE: [1, 1], E: [1, 0], SE: [1, -1], S: [0, -1], SW: [-1, -1], W: [-1, 0], NW: [-1, 1] };
const SOUL_PRAYER = { ranged: "PROTECT_FROM_MISSILES", magic: "PROTECT_FROM_MAGIC", melee: "PROTECT_FROM_MELEE" };
const STYLE_TYPE = { magic: "MAGIC", ranged: "RANGED", melee: "MELEE" };

let ids = null;
const styles = {};

const data = () => Common.data.echo;

/** Every gameval the fight uses, resolved once; throws naming the first one missing from the cache. */
function resolveIds() {
  if (ids) return ids;
  const cache = Common.core.CacheDefinitions;
  const lookup = (names, getter, kind) => Object.fromEntries(Object.entries(names).map(([role, name]) => {
    const id = cache[getter](name);
    if (!Number.isInteger(id) || id < 0) throw new Error(`Echo Cerberus: missing cache ${kind} ${name}`);
    return [role, id];
  }));
  const { names } = data();
  ids = { seqs: lookup(names.seqs, "getSeqId", "seq"), spotanims: lookup(names.spotanims, "getSpotanimId", "spotanim") };
  return ids;
}

/** The style a scripted hit is dealt and prayed against in. */
function style(type) {
  if (!styles[type]) {
    const { CombatMethod, CombatType } = Common.core;
    const combatType = CombatType[type];
    styles[type] = new (class extends CombatMethod {
      type() { return combatType; }
      hits() { return []; }
    })();
  }
  return styles[type];
}

const chebyshev = (ax, ay, bx, by) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/**
 * The tile a head shoots from (data `launch`): she faces `toward` in one of the eight directions
 * from her middle, and the head sits `step` places round her edge from the tile on that side.
 */
function launchTile(npc, step, toward) {
  const { ring } = data().launch;
  const at = npc.getLocation();
  const half = Math.floor(Math.max(1, npc.getSize?.() ?? 1) / 2);
  const angle = Math.atan2(toward.y - (at.getY() + half), toward.x - (at.getX() + half));
  // Eighths counter-clockwise from east; the ring runs counter-clockwise from her south-west.
  const facing = (((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8 + 3) % 8;
  const [dx, dy] = ring[(((facing + step) % 8) + 8) % 8];
  return { x: at.getX() + dx, y: at.getY() + dy };
}

/** A spray line: from the tile `reach` out from (x, y) in direction `dir` back to (x, y), the target first. */
function sprayLine(x, y, dir, reach = data().spray.reach) {
  return Array.from({ length: reach + 1 }, (_, index) => ({ x: x + dir[0] * (reach - index), y: y + dir[1] * (reach - index) }));
}

/**
 * The spray's two directions (29 of 29 recorded sprays): each target `reach` out must be `open`
 * (walkable, outside her and past the fire wall). The first is the first open of `firstOrder`
 * (north, else east, else west, else south); the second any other open direction, at random.
 * With fewer than two open, the rest come from all eight.
 */
function sprayDirections(x, y, open, random) {
  const { reach, firstOrder } = data().spray;
  const fits = ([dx, dy]) => open(x + dx * reach, y + dy * reach);
  const valid = DIRECTIONS.filter(fits);
  const first = firstOrder.map((name) => COMPASS[name]).find(fits)
    ?? (valid.length ? valid[Math.floor(random() * valid.length)] : DIRECTIONS[Math.floor(random() * DIRECTIONS.length)]);
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const others = valid.filter((dir) => !same(dir, first));
  const pool = others.length ? others : DIRECTIONS.filter((dir) => !same(dir, first));
  return [first, pool[Math.floor(random() * pool.length)]];
}

function shuffle(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

class EchoFight {
  constructor(session, npc, random = Math.random) {
    resolveIds();
    this.session = session;
    this.arena = session.arena;
    this.npc = npc;
    this.random = random;
    this.tickCount = 0;
    this.events = [];
    this.stopped = false;
    /** Her hitpoints are gone: no more attacks, pools or howls. */
    this.over = false;
    /** The cycle she died on, which the Echo's time ends at. */
    this.diedAt = null;
    this.awake = false;
    this.engaged = false;
    this.nextAttack = 0;
    /** Index into the style order, and the attacks made in this style so far. */
    this.styleIndex = 0;
    this.done = 0;
    this.halfSummoned = false;
    /** Lava pools by tile: { x, y, z, laidAt, until }. */
    this.pools = new Map();
    this.souls = [];
    /** Soul attacks the player prayed against, for Ghost Buster (Echo.Cerberus.js). */
    this.negated = 0;
  }

  get player() {
    return this.session.player;
  }

  get style() {
    return data().styles[this.styleIndex];
  }

  at(ticks, action) {
    this.events.push({ tick: this.tickCount + Math.max(0, ticks), action });
  }

  present() {
    const player = this.player;
    return !!player && player.isRegistered?.() !== false && player.getHitpoints() > 0
      && player.getPrivateArea?.() === this.session.area;
  }

  tick() {
    if (this.stopped) return;
    this.tickCount += 1;
    if (!this.over && this.npc.getHitpoints() <= 0) this.down();
    this.runEvents();
    this.tickSouls();
    if (this.stopped || this.over) return;
    this.tickPools();
    if (!this.awake) {
      this.checkWake();
      this.lastTile = this.present() ? (this.player.getLocation().clone?.() ?? this.player.getLocation()) : null;
      return;
    }
    if (this.engaged && this.present() && this.tickCount >= this.nextAttack) this.act();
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

  // ------------------------------------------------------------------ waking

  /** Past the fire wall: she stands, turns into her attacking form and attacks the tick after. */
  checkWake() {
    const { firstCheck, every, standTicks, firstAttack } = data().wake;
    if (this.tickCount < firstCheck || (this.tickCount - firstCheck) % every !== 0) return;
    // Where the player stood at the end of the last tick.
    if (!this.present() || !this.lastTile || !this.pastFire(this.lastTile)) return;
    this.awake = true;
    this.npc.performAnimation(new Common.core.Animation(ids.seqs.wake));
    this.at(standTicks, () => this.npc.setNpcTransformationId(Common.ids.npcs.attacking));
    this.at(standTicks + firstAttack, () => this.engage());
  }

  /** A spray target: walkable, outside her and past the fire wall. */
  open(x, y, z) {
    const { Location, RegionManager } = Common.core;
    const at = this.npc.getLocation();
    const size = Math.max(1, this.npc.getSize?.() ?? 1);
    if (x >= at.getX() && x < at.getX() + size && y >= at.getY() && y < at.getY() + size) return false;
    const tile = new Location(x, y, z);
    return this.pastFire(tile) && !RegionManager?.blocked?.(tile, this.session.area ?? null);
  }

  pastFire(location) {
    const flames = this.arena.def.flames;
    return this.arena.contains(location) && (!flames?.length || location.getY() > flames[0][1]);
  }

  /** Her first attack, and the Echo's time starts. */
  engage() {
    if (this.engaged || this.over || !this.present()) return;
    this.engaged = true;
    this.npc.setMobileInteraction?.(this.player);
    this.session.retime?.();
    this.nextAttack = this.tickCount;
    this.act();
  }

  // ------------------------------------------------------------------ her turn

  act() {
    const echo = data();
    const below = this.npc.getHitpoints() < this.npc.getMaxHitpoints() * echo.halfHealthSummon;
    if (this.done >= echo.cycleAttacks) {
      this.done = 0;
      this.styleIndex = (this.styleIndex + 1) % echo.styles.length;
      if (below) this.halfSummoned = true;
      this.howl();
      this.nextAttack = this.tickCount + echo.afterHowlTicks;
      return;
    }
    if (below && !this.halfSummoned) {
      this.halfSummoned = true;
      this.howl();
      this.nextAttack = this.tickCount + echo.afterHowlTicks;
      return;
    }
    this.done += 1;
    if (echo.sprayAt.includes(this.done)) {
      this.spray();
      this.nextAttack = this.tickCount + echo.afterSprayTicks;
      return;
    }
    this.attack(this.style);
    this.nextAttack = this.tickCount + echo.attackTicks;
  }

  attack(kind) {
    const { Animation, Graphic } = Common.core;
    const player = this.player;
    const at = player.getLocation();
    this.npc.setMobileInteraction?.(player);
    if (kind === "melee") {
      this.npc.performAnimation(new Animation(ids.seqs.melee));
      this.queueHit(new Common.core.PendingHit(this.npc, player, style("MELEE"), 0));
      return;
    }
    // Magic has no animation of its own, as the Leagues V recordings (2000490, 2000319) show.
    if (kind === "ranged") this.npc.performAnimation(new Animation(ids.seqs.ranged));
    const flight = data().projectiles[kind];
    const from = launchTile(this.npc, data().launch[kind], { x: at.getX(), y: at.getY() });
    const end = flight.delay + flight.perTile * chebyshev(from.x, from.y, at.getX(), at.getY());
    this.projectile(from, at, player, kind === "magic" ? ids.spotanims.magic : ids.spotanims.ranged, flight, end);
    const hit = kind === "magic" ? ids.spotanims.magicHit : ids.spotanims.rangedHit;
    player.performGraphic(Graphic.delayed(hit, end, flight.hitHeight ?? 0));
    this.queueHit(new Common.core.PendingHit(this.npc, player, style(STYLE_TYPE[kind]), Math.floor(end / CYCLES_PER_TICK)));
  }

  // ------------------------------------------------------------------ lava

  spray() {
    const { Animation, Location } = Common.core;
    const spray = data().spray;
    const player = this.player;
    const at = player.getLocation();
    const z = at.getZ();
    this.npc.performAnimation(new Animation(ids.seqs.spray));
    this.npc.forceChat?.(spray.say);
    this.areaSound(spray.sound, spray.soundRange);
    const lines = sprayDirections(at.getX(), at.getY(), (x, y) => this.open(x, y, z), this.random).map((dir) => sprayLine(at.getX(), at.getY(), dir));
    lines.forEach((line, index) => {
      const target = line[0];
      const from = launchTile(this.npc, data().launch.flames[index], { x: at.getX(), y: at.getY() });
      this.projectile(from, new Location(target.x, target.y, z), null, ids.spotanims.flame, spray.flight, spray.flight.end);
    });
    this.at(spray.flameTicks, () => {
      for (const line of lines) this.tileGraphics(ids.spotanims.flame, line.map((tile, index) => ({ ...tile, z, delay: spray.flameStep * index })));
    });
    for (const [ticks, index, delay] of spray.poolDelays) {
      this.at(ticks, () => { for (const line of lines) this.layPool({ ...line[index], z }, delay); });
    }
    this.at(spray.hitTicks, () => {
      if (!this.present()) return;
      const now = this.player.getLocation();
      if (!lines.some((line) => line.some((tile) => tile.x === now.getX() && tile.y === now.getY()))) return;
      Common.hurtPlayer(this.player, spray.hitDamage);
      // Caught by the line, not burned by its pool as well.
      this.caughtAt = this.tickCount;
    });
  }

  layPool(tile, delay) {
    this.pools.set(key(tile.x, tile.y), { ...tile, laidAt: this.tickCount, until: this.tickCount + data().spray.lasts });
    this.tileGraphics(ids.spotanims.pool, [{ ...tile, delay }]);
  }

  /** Each pool is sent again every tick it lasts, and burns whoever stands in it. */
  tickPools() {
    if (this.pools.size === 0) return;
    const now = this.tickCount;
    const stale = [];
    for (const [tileKey, pool] of this.pools) {
      if (now >= pool.until) stale.push(tileKey);
      else if (now > pool.laidAt) this.tileGraphics(ids.spotanims.pool, [{ ...pool, delay: 0 }]);
    }
    for (const tileKey of stale) this.pools.delete(tileKey);
    if (!this.present()) return;
    const at = this.player.getLocation();
    const pool = this.pools.get(key(at.getX(), at.getY()));
    if (pool && now > pool.laidAt && this.caughtAt !== now) Common.hurtPlayer(this.player, data().spray.standDamage);
  }

  // ------------------------------------------------------------------ souls

  /** Three howls 2 ticks apart, each bringing a row of souls. */
  howl() {
    const { howls, every } = data().howl;
    const first = this.tickCount;
    for (let wave = 0; wave < howls; wave++) {
      if (wave === 0) this.howlOnce(wave, first);
      else this.at(wave * every, () => this.howlOnce(wave, first));
    }
  }

  howlOnce(wave, first) {
    const { Animation } = Common.core;
    const howl = data().howl;
    this.npc.performAnimation(new Animation(ids.seqs.howl));
    this.npc.forceChat?.(howl.say);
    this.areaSound(howl.sound, howl.soundRange);
    const base = this.npc.getLocation();
    const kinds = shuffle(["ranged", "magic", "melee"], this.random);
    const npcIds = { ranged: Common.ids.npcs.soulRanged, magic: Common.ids.npcs.soulMagic, melee: Common.ids.npcs.soulMelee };
    howl.spawn.forEach(([dx, dy], column) => {
      const kind = kinds[column];
      const npc = Common.api.spawnNpc({ id: npcIds[kind], x: base.getX() + dx, y: base.getY() + dy, z: base.getZ(), wanderRadius: 0 });
      if (!npc) return;
      this.session.area?.add?.(npc);
      npc.__skipDefaultRespawn = true;
      npc.getMovementQueue?.()?.setBlockMovement?.(true);
      npc.setFlag?.("combat:no-retaliate");
      const attackAt = first + howl.firstAttack + wave * howl.waveEvery + column * howl.soulEvery;
      const [low, high] = howl.chatEvery;
      this.souls.push({
        npc, kind, wave, x: base.getX() + dx, home: base.getY() + dy, stop: base.getY() + howl.stops[wave], back: base.getY() + dy - 1 + wave,
        attackAt, backAt: attackAt + howl.backAfter, goneAt: attackAt + howl.goneAfter,
        chatEvery: low + Math.floor(this.random() * (high - low + 1)), attacked: false,
      });
    });
  }

  tickSouls() {
    if (this.souls.length === 0) return;
    const now = this.tickCount;
    const howl = data().howl;
    for (const soul of this.souls) {
      if (!soul.attacked && now >= soul.attackAt) {
        if (this.over || !this.present()) {
          this.vanish(soul);
          continue;
        }
        soul.attacked = true;
        this.soulAttack(soul);
      }
      // A launch no player turn decided (the player did not take one) is decided now.
      if (soul.launch && soul.launch.tick < now) this.decide(soul);
      if (soul.hitAt != null && now >= soul.hitAt) this.soulHit(soul);
      this.step(soul, now);
      if (soul.attacked && now >= soul.attackAt + howl.chatFirst + soul.chatEvery
        && (now - soul.attackAt - howl.chatFirst) % soul.chatEvery === 0) {
        soul.npc.forceChat?.(howl.chat[Math.floor(this.random() * howl.chat.length)]);
      }
      if (now >= soul.goneAt) this.remove(soul);
    }
    this.souls = this.souls.filter((soul) => !soul.gone);
  }

  /** A tile a tick: toward her until its row, back after attacking. */
  step(soul, now) {
    const at = soul.npc.getLocation();
    const goal = soul.attacked && now >= soul.backAt ? soul.back : soul.stop;
    if (at.getY() === goal) return;
    const to = new Common.core.Location(at.getX(), at.getY() + Math.sign(goal - at.getY()), at.getZ());
    // As live: a teleport without the jump flag, which clients walk over the tick and keep in view.
    if (soul.npc.teleportInView) soul.npc.teleportInView(to);
    else soul.npc.moveTo(to);
  }

  soulAttack(soul) {
    const { Animation, Graphic, Location } = Common.core;
    const howl = data().howl;
    const player = this.player;
    const at = player.getLocation();
    const seq = soul.kind === "ranged" ? ids.seqs.soulRanged : soul.kind === "magic" ? ids.seqs.soulMagic : null;
    if (seq !== null) soul.npc.performAnimation(new Animation(seq));
    const from = soul.npc.getLocation();
    const flight = howl.flight[soul.kind];
    const end = flight.delay + flight.perTile * chebyshev(from.getX(), from.getY(), at.getX(), at.getY());
    const projectile = soul.kind === "ranged" ? ids.spotanims.soulRanged : soul.kind === "magic" ? ids.spotanims.soulMagic : ids.spotanims.soulMelee;
    this.projectile({ x: from.getX(), y: from.getY() }, new Location(at.getX(), at.getY(), at.getZ()), player, projectile, flight, end, soul.npc);
    if (soul.kind === "magic") player.performGraphic(Graphic.delayed(ids.spotanims.soulMagicHit, end, flight.hitHeight));
    // The prayer that counts is the one up as the soul attacks, this tick's clicks included (live:
    // a prayer switched on the soul's tick blocks it). Client input comes after this task, so it is
    // decided once the player has taken their turn (afterInput).
    soul.launch = { tick: this.tickCount, end };
  }

  /** The player's turn is over: each soul that attacked this tick is prayed against or not. */
  afterInput() {
    for (const soul of this.souls) if (soul.launch) this.decide(soul);
  }

  /** A prayed attack does nothing, no drain; otherwise it lands when its projectile does. */
  decide(soul) {
    const { tick, end } = soul.launch;
    soul.launch = null;
    const prayers = Common.api.getPrayerHandler();
    if (this.present() && prayers.isActivated(this.player, prayers[SOUL_PRAYER[soul.kind]])) {
      this.negated += 1;
      return;
    }
    // Kept on the soul, so a shot already on its way lands even if she dies meanwhile.
    soul.hitAt = tick + Math.floor(end / CYCLES_PER_TICK);
  }

  soulHit(soul) {
    soul.hitAt = null;
    if (this.present()) Common.hurtPlayer(this.player, data().howl.damage);
  }

  /** A soul that never got to attack goes in a puff of smoke. */
  vanish(soul) {
    const howl = data().howl;
    const at = soul.npc.getLocation();
    this.tileGraphics(ids.spotanims.soulGone, [{ x: at.getX(), y: at.getY(), z: at.getZ(), delay: 0 }]);
    this.player?.getPacketSender?.()?.sendAreaSound?.(howl.goneSound, at.getX(), at.getY(), at.getZ(), 1, 0, howl.goneSoundRange);
    this.remove(soul);
  }

  remove(soul) {
    if (soul.gone) return;
    soul.gone = true;
    Common.api.removeNpc(soul.npc);
  }

  // ------------------------------------------------------------------ the end

  /** Her hitpoints are gone: the fight is over, the pools go out and the Echo's time ends. */
  down() {
    this.over = true;
    this.events = [];
    this.pools.clear();
    this.diedAt = Common.core.World.getProcessCycle();
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.events = [];
    this.pools.clear();
    for (const soul of this.souls) this.remove(soul);
    this.souls = [];
  }

  // ------------------------------------------------------------------ helpers

  queueHit(hit) {
    this.player.getCombat().getHitQueue().addPendingHit(hit, Common.core.World.getProcessCycle());
  }

  projectile(from, to, lockon, id, flight, end, source = this.npc) {
    const { Location, Projectile } = Common.core;
    new Projectile(new Location(from.x, from.y, to.getZ()), to, lockon, id, flight.delay, end,
      engineHeight(flight.startHeight), engineHeight(flight.endHeight), this.session.area)
      .withSource(source).withAngle(flight.angle).withProgress(flight.progress).sendProjectile();
  }

  areaSound(id, range) {
    const at = this.npc.getLocation();
    const half = Math.floor(Math.max(1, this.npc.getSize?.() ?? 1) / 2);
    this.player?.getPacketSender?.()?.sendAreaSound?.(id, at.getX() + half, at.getY() + half, at.getZ(), 1, 0, range);
  }

  tileGraphics(id, tiles) {
    const { Graphic, Location } = Common.core;
    const sender = this.player?.getPacketSender?.();
    if (!sender) return;
    for (const tile of tiles) sender.sendGraphic(Graphic.delayed(id, tile.delay), new Location(tile.x, tile.y, tile.z));
  }
}

/** The fight for an Echo session's Cerberus, on its own tick task. */
function begin(session, npc, random) {
  const fight = new EchoFight(session, npc, random);
  session.fight = fight;
  const { Task, TaskManager } = Common.core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, null, false); }
    execute() {
      // A fight a respawn replaced runs on until its last soul has gone.
      if (fight.stopped || session.ended || (session.fight !== fight && fight.over && fight.souls.length === 0)) {
        fight.stop();
        this.stop();
        return;
      }
      fight.tick();
    }
  })());
  return fight;
}

module.exports = { begin, resolveIds, EchoFight };
