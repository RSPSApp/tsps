/**
 * The Leagues VI Echo Hespori's fight (Wiki: Hespori (Echo), and its Strategies page), the part that
 * differs from the normal Hespori (Hespori.Farming.js runs both):
 *
 * - Ranged and magic attacks every 6 ticks. The ranged attack fires two spores; the magic wave comes
 *   only while no flower is awake, and Protect from Magic stops it.
 * - The vine wave: a slow vine thrown at the quarter of the arena the player stands in, 2 ticks after
 *   a one-spore ranged attack, at least 20 ticks after the last. Four ticks later the vines burst
 *   over that quarter's tiles and hit a player still on one.
 * - Fourteen flowers, dormant from the start, two groups of five north and south and four on the
 *   east wall. At 75% and 25% of its hitpoints all of them wake, the north and south ones praying
 *   against missiles and magic, the east ones against melee; at 50% the east four and four to six
 *   of the others wake, all praying against melee. An attack started on the Hespori while any is
 *   awake does nothing. An awake flower dies to one attack of a style it doesn't pray against (one it
 *   prays against takes 6 of its 10 hitpoints), and a dormant one takes its place.
 *
 * Values and ids are in data/echo-hespori.json; docs/echo-hespori.md has the sources.
 */
const core = require("./Core.Farming");
const data = require("./data/echo-hespori.json");

const CYCLES_PER_TICK = 30;
/** The player's own Echo fight, for the dev commands. */
const FIGHTS = new Map();
let ids = null;

function resolveIds() {
    if (ids) return ids;
    const { CacheDefinitions } = core;
    const lookup = (kind, name) => {
        const getter = { seq: "getSeqId", spotanim: "getSpotanimId", npc: "getNpcId", loc: "getLocId" }[kind];
        const id = CacheDefinitions[getter](name);
        if (!Number.isInteger(id) || id < 0) throw new Error(`Echo Hespori: missing cache ${kind} ${name}`);
        return id;
    };
    const { ranged, magic } = data.attack;
    ids = {
        ranged: { seq: lookup("seq", ranged.seq), projectile: lookup("spotanim", ranged.projectile) },
        magic: { seq: lookup("seq", magic.seq), projectile: lookup("spotanim", magic.projectile), impact: lookup("spotanim", magic.impact) },
        vines: { projectile: lookup("spotanim", data.vines.projectile), impact: lookup("spotanim", data.vines.impact),
            shadow: lookup("spotanim", data.vines.shadow) },
        flowers: { inactive: lookup("npc", data.flowers.inactive), active: lookup("npc", data.flowers.active),
            wake: lookup("seq", data.flowers.wake) },
        deadLoc: lookup("loc", data.kill.deadLoc),
    };
    return ids;
}

const key = (x, y) => `${x},${y}`;

/** Every vine pattern's tiles, each with its client delay. */
function patternTiles(side) {
    const tiles = [];
    for (const [delay, axis, fixed, values] of data.vines.patterns[side].rows) {
        for (const value of values) tiles.push(axis === "x" ? { x: fixed, y: value, delay } : { x: value, y: fixed, delay });
    }
    return tiles;
}

/** The quarter of the arena a player on (x, y) is in, seen from the Hespori's middle: east or west only when further across than up or down. */
function sideOf(x, y) {
    const [cx, cy] = data.vines.centre;
    const dx = x - cx;
    const dy = y - cy;
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "east" : "west";
    return dy > 0 ? "north" : "south";
}

/** A flower's tile that can still be walked on (one of the north group's). */
function walkable(tile) {
    return data.flowers.walkable.some(([x, y]) => x === tile.x && y === tile.y);
}

/** The tiles a flower group stands on. */
function groupTiles(group) {
    return data.flowers[group].map(([x, y]) => ({ x, y, group }));
}

/** Chebyshev distance from the edge of an NPC's footprint (1 beside it). */
function distanceFrom(npc, at) {
    const from = npc.getLocation();
    const size = Math.max(1, npc.getSize?.() ?? 1);
    const along = (value, low) => (value < low ? low - value : value > low + size - 1 ? value - (low + size - 1) : 0);
    return Math.max(1, along(at.getX(), from.getX()), along(at.getY(), from.getY()));
}

function randomInt(low, high, random) {
    return low + Math.floor(random() * (high - low + 1));
}

/** A whole number of ticks from a client-cycle landing: the hit lands on the tick the projectile does. */
function landingTicks(cycles) {
    return Math.max(1, Math.floor(cycles / CYCLES_PER_TICK));
}

class EchoTicker extends core.Task {
    constructor(echo) {
        super(1);
        this.echo = echo;
    }
    execute() {
        this.echo.tick();
    }
}

/** One Echo Hespori fight's own state, alongside the shared fight object Hespori.Farming.js keeps. */
class EchoHespori {
    constructor(fight, random = Math.random) {
        resolveIds();
        this.fight = fight;
        this.random = random;
        this.tickCount = 0;
        this.events = [];
        this.stopped = false;
        /** The tick the last vine was thrown on; the first can come 10 ticks after the Hespori appears. */
        this.lastVine = data.vines.firstAfter - data.vines.minInterval;
        /** Tile key -> the flower NPC on it. */
        this.flowerAt = new Map();
        this.awake = new Set();
        this.phase = 0;
        this.ticker = null;
    }

    get player() { return this.fight.player; }

    present() {
        const { player, area } = this.fight;
        return !this.stopped && player.isRegistered?.() !== false && player.getHitpoints() > 0 && player.getArea?.() === area;
    }

    /** The Hespori is up: its fourteen dormant flowers, the blocked tiles under them, and its own clock. */
    begin(spawn) {
        FIGHTS.set(this.player, this.fight);
        for (const tile of [...groupTiles("south"), ...groupTiles("north"), ...groupTiles("east")]) {
            this.flowerAt.set(key(tile.x, tile.y), this.dormant(spawn, tile));
            if (!walkable(tile)) this.fight.area.setClip?.(new core.Location(tile.x, tile.y, 0), core.RegionManager.BLOCKED_TILE);
        }
        this.spawn = spawn;
        this.ticker = new EchoTicker(this);
        core.TaskManager.submit(this.ticker);
    }

    dormant(spawn, tile) {
        const npc = spawn(this.fight, ids.flowers.inactive, tile.x, tile.y);
        npc.setTypeCustomisation({ models: [data.flowers.inactiveModel] });
        npc.__echoHesporiFlower = tile;
        return npc;
    }

    get flowers() { return [...this.flowerAt.values()]; }

    at(ticks, action) {
        this.events.push({ tick: this.tickCount + Math.max(0, ticks), action });
    }

    tick() {
        if (this.stopped) { this.ticker?.stop(); return; }
        this.tickCount += 1;
        // A killing blow that wasn't a resolved combat hit (a reflected or typeless one) ends it, or a flower, too.
        const boss = this.fight.boss;
        if (!this.down && boss && boss.getHitpoints() <= 0) this.hitLanded(boss, true);
        for (const flower of [...this.awake]) if (flower.getHitpoints() <= 0) this.flowerFatal(flower);
        for (;;) {
            const due = this.events.filter((event) => event.tick <= this.tickCount);
            if (!due.length) return;
            this.events = this.events.filter((event) => event.tick > this.tickCount);
            for (const event of due) {
                if (this.stopped) return;
                event.action();
            }
        }
    }

    stop() {
        if (this.stopped) return;
        this.stopped = true;
        this.events = [];
        this.ticker?.stop();
        if (FIGHTS.get(this.player) === this.fight) FIGHTS.delete(this.player);
        for (const tile of [...groupTiles("south"), ...groupTiles("north"), ...groupTiles("east")]) {
            if (!walkable(tile)) this.fight.area.removeClip?.(new core.Location(tile.x, tile.y, 0));
        }
        for (const npc of this.flowers) core.World.getRemoveNPCQueue().push(npc);
        if (this.deadLoc) core.ObjectManager.deregister(this.deadLoc, true);
        this.deadLoc = null;
        this.flowerAt.clear();
        this.awake.clear();
    }

    // ------------------------------------------------------------------ attacks

    /** The combat engine's attack turn: magic or two spores, or one spore with a vine to follow. */
    start(method, npc, target) {
        const { Animation } = core;
        const magic = this.awake.size === 0 && this.random() < data.attack.magicShare;
        method.style = magic ? core.CombatType.MAGIC : core.CombatType.RANGED;
        method.special = false;
        if (magic) {
            npc.performAnimation(new Animation(ids.magic.seq));
            this.magic(npc, target);
            method.shots = [data.attack.magic.hitTicks];
            return;
        }
        npc.performAnimation(new Animation(ids.ranged.seq));
        const vine = this.tickCount + data.vines.afterRangedTicks - this.lastVine >= data.vines.minInterval
            && this.random() < data.vines.chance;
        const starts = vine ? data.attack.ranged.starts.slice(0, 1) : data.attack.ranged.starts;
        method.shots = starts.map((start) => this.spore(npc, target, start));
        if (vine) {
            this.lastVine = this.tickCount + data.vines.afterRangedTicks;
            this.at(data.vines.afterRangedTicks, () => this.throwVines(npc));
        }
    }

    /** A spore: 25 cycles plus 5 a tile in flight. Answers the ticks to its hit. */
    spore(npc, target, start) {
        const shot = data.attack.ranged;
        const end = start + shot.flightBase + shot.flightPerTile * distanceFrom(npc, target.getLocation());
        core.Projectile.createProjectile(npc, target, ids.ranged.projectile, start, end, shot.startHeight, shot.endHeight)
            .withAngle(data.attack.angle).withProgress(data.attack.progress).sendProjectile();
        return landingTicks(end);
    }

    magic(npc, target) {
        const cast = data.attack.magic;
        core.Projectile.createProjectile(npc, target, ids.magic.projectile, cast.start, cast.end, cast.startHeight, cast.endHeight)
            .withAngle(data.attack.angle).withProgress(data.attack.progress).sendProjectile();
        target.performGraphic(core.Graphic.delayed(ids.magic.impact, cast.end, cast.impactHeight));
        target.getPacketSender?.().sendSound(cast.sound, 1, cast.end);
    }

    /** The turn's hits: each spore capped by Protect from Missiles, the wave stopped by Protect from Magic. */
    hits(method, npc, target) {
        const ranged = method.style === core.CombatType.RANGED;
        return (method.shots ?? []).map((ticks) => {
            const hit = new core.PendingHit(npc, target, method, ticks);
            const prayers = target.getPrayerActive?.() ?? [];
            const prayed = prayers[ranged ? core.PrayerHandler.PROTECT_FROM_MISSILES : core.PrayerHandler.PROTECT_FROM_MAGIC];
            const maximum = ranged ? data.attack.ranged.maxHit : npc.getCurrentDefinition().getMaxHit();
            const damage = hit.isAccurate() ? randomInt(0, maximum, this.random) : 0;
            const dealt = prayed ? (ranged ? Math.min(damage, data.attack.ranged.prayerCap) : 0) : damage;
            hit.setTotalDamage(dealt);
            hit.getHits()[0].capTo(target.getHitpoints());
            hit.updateTotalDamage();
            return hit;
        });
    }

    /** A damaging wave always poisons; a damaging spore sometimes. */
    afterHit(method, hit) {
        if (hit.getTotalDamage() <= 0) return;
        const ranged = method.style === core.CombatType.RANGED;
        if (ranged && this.random() >= data.attack.ranged.poisonChance) return;
        core.CombatFactory.poisonEntity(hit.getTarget(), ranged ? data.attack.ranged.poison : data.attack.magic.poison);
    }

    // ------------------------------------------------------------------ the vine wave

    throwVines(npc) {
        if (!this.present() || npc.getHitpoints() <= 0) return;
        const vines = data.vines;
        const player = this.player;
        const at = player.getLocation();
        const side = sideOf(at.getX(), at.getY());
        const [tx, ty] = vines.patterns[side].target;
        const target = new core.Location(tx, ty, 0);
        // From the footprint tile nearest the target.
        const sw = npc.getLocation();
        const size = Math.max(1, npc.getSize?.() ?? 1);
        const clamp = (value, low) => Math.min(low + size - 1, Math.max(low, value));
        const from = new core.Location(clamp(tx, sw.getX()), clamp(ty, sw.getY()), 0);
        new core.Projectile(from, target, null, ids.vines.projectile, 0, vines.end, vines.startHeight, vines.endHeight, this.fight.area)
            .withAngle(data.attack.angle).withProgress(data.attack.progress).sendProjectile();
        player.getPacketSender().sendGraphic(new core.Graphic(ids.vines.shadow, vines.shadowDelay), target);
        player.getPacketSender().sendSound(vines.throwSound, 1, 0);
        this.at(vines.impactTicks, () => this.burst(side));
    }

    burst(side) {
        if (!this.present()) return;
        const vines = data.vines;
        const sender = this.player.getPacketSender();
        const tiles = patternTiles(side);
        for (const tile of tiles) sender.sendGraphic(new core.Graphic(ids.vines.impact, tile.delay), new core.Location(tile.x, tile.y, 0));
        for (const [sound, delay] of vines.impactSounds) sender.sendSound(sound, 1, delay);
        const covered = new Set(tiles.map((tile) => key(tile.x, tile.y)));
        // A player still on one of the tiles when the vines burst is hit the tick after: environmental, no source.
        this.at(vines.hitTicks - vines.impactTicks, () => {
            if (!this.present()) return;
            const at = this.player.getLocation();
            if (!covered.has(key(at.getX(), at.getY()))) return;
            const [low, high] = vines.damage;
            const hit = new core.HitDamage(randomInt(low, high, this.random), core.HitMask.RED).markAttack();
            hit.capTo(this.player.getHitpoints());
            this.player.getCombat().getHitQueue().addPendingDamage([hit]);
        });
    }

    // ------------------------------------------------------------------ the flowers

    /**
     * A hit on the Hespori has landed: crossing 75%, 50% or 25% of its hitpoints wakes the next
     * flowers, and the killing hit ends the fight; the Echo is credited 4 ticks later.
     */
    hitLanded(npc, fatal = false) {
        if (fatal) {
            if (this.down) return;
            this.down = true;
            this.events = [];
            this.at(data.kill.creditTicks, () => this.onKill?.(npc));
            return;
        }
        const threshold = data.flowers.thresholds[this.phase];
        if (threshold === undefined || this.awake.size > 0) return;
        const remaining = npc.getHitpoints() - npc.getCombat().getHitQueue().getQueuedDamage();
        if (remaining <= 0 || remaining > npc.getMaxHitpoints() * threshold) return;
        this.wake(this.phase === 1);
        this.phase += 1;
    }

    /** At 50% the east four and some of the others, all praying against melee; otherwise all fourteen. */
    wake(halfway) {
        const { icons } = data.flowers;
        const northSouth = [...groupTiles("north"), ...groupTiles("south")];
        let chosen = northSouth;
        if (halfway) {
            const [low, high] = data.flowers.halfwayNorthSouth;
            const count = randomInt(low, high, this.random);
            const pool = [...northSouth];
            chosen = [];
            while (chosen.length < count) chosen.push(pool.splice(Math.floor(this.random() * pool.length), 1)[0]);
        }
        for (const tile of chosen) this.wakeFlower(tile, halfway ? icons.melee : icons.missilesAndMagic);
        for (const tile of groupTiles("east")) this.wakeFlower(tile, icons.melee);
    }

    wakeFlower(tile, icon) {
        const npc = this.flowerAt.get(key(tile.x, tile.y));
        if (!npc || this.awake.has(npc)) return;
        const { PrayerHandler } = core;
        npc.setNpcTransformationId(ids.flowers.active);
        npc.setTypeCustomisation({ models: [data.flowers.activeModel], combatLevel: 0 });
        npc.setMaxHitpoints?.(data.flowers.hitpoints);
        npc.setHitpoints(data.flowers.hitpoints);
        npc.performAnimation(new core.Animation(ids.flowers.wake));
        const melee = icon === data.flowers.icons.melee;
        npc.setPrayerActive(PrayerHandler.PROTECT_FROM_MELEE, melee);
        npc.setPrayerActive(PrayerHandler.PROTECT_FROM_MISSILES, !melee);
        npc.setPrayerActive(PrayerHandler.PROTECT_FROM_MAGIC, !melee);
        npc.setHeadIcon(icon);
        this.awake.add(npc);
    }

    isFlower(npc) { return !!npc?.__echoHesporiFlower && this.flowerAt.get(key(npc.__echoHesporiFlower.x, npc.__echoHesporiFlower.y)) === npc; }

    isAwake(npc) { return this.awake.has(npc); }

    /** Whether an awake flower prays against this style. */
    prays(npc, type) {
        const prayer = core.PrayerHandler.getProtectingPrayer(type);
        return !!npc.getPrayerActive()[prayer];
    }

    /** An awake flower's fatal hit: it dies, and a dormant one takes its tile. */
    flowerFatal(npc) {
        if (!this.awake.delete(npc)) return;
        const tile = npc.__echoHesporiFlower;
        this.at(data.flowers.replaceTicks, () => {
            if (this.stopped || this.flowerAt.get(key(tile.x, tile.y)) !== npc) return;
            this.flowerAt.set(key(tile.x, tile.y), this.dormant(this.spawn, tile));
        });
    }

    /** The kill: the dead Hespori's loc where it stood. */
    killed(npc) {
        const at = npc.getLocation();
        this.deadLoc = new core.GameObject(ids.deadLoc, new core.Location(at.getX(), at.getY(), at.getZ()), 10, 0, this.fight.area);
        core.ObjectManager.register(this.deadLoc, true);
    }
}

function bossOf(player) {
    const fight = FIGHTS.get(player);
    return fight?.boss && fight.echo && !fight.echo.stopped ? fight.boss : null;
}

module.exports = { EchoHespori, bossOf, sideOf, patternTiles, data };
