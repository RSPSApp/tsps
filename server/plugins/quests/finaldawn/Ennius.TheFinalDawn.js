"use strict";

/**
 * The Final Dawn: Ennius Tullus (vmq4_crypt_ennius_boss, 14331) in the Crypt of Tonali, as live sent
 * it in RSProx recording 3128 (rev 232, ticks 2617-3104; the enrage at 3002) and recording 1162
 * (rev 237, Leagues, ticks 9791-9836), with the OSRS Wiki ("The Final Dawn" walkthrough and quick
 * guide) for the names and the rules the recordings cannot show. Every id is the rev 242 cache's.
 * The fight stands alone: it never reads the quest stage, so anything that spawns 14331 gets it.
 *
 * Captured (3128 unless noted):
 * - He wears both Protect from Magic and Protect from Missiles (headicon group 440 index 6, at
 *   2617). Wiki: "Ennius will have both Protect from Magic and Protect from Missiles active
 *   simultaneously, so players must use melee to harm him." His melee is human_sword_slash (390)
 *   every 3 ticks, landing on the swing's tick, max hit 22 (Wiki infobox); Protect from Melee
 *   blocks it all before the enrage (52 of 52 blocked, 2621-2997).
 * - His first attack after he engages comes 4 ticks after he appears (2617 -> 2621; 1162 9791 ->
 *   9795). He swings four times before his first special (2621-2630 then 2633; 1162 9795-9804 then
 *   9807), and three times between specials after that (every special in 2633-3090).
 * - Sunfire Blast: vmq4_ennius_cast (12277) with vfx_vmq4_ennius_cast (3309) on him. Every arena
 *   tile in a square ring around him (Chebyshev distance r to r+1, r 2, 3 or 4) shows
 *   vmq4_protection_ennius_cast (3311): the Wiki's "Circles will begin glowing around the area,
 *   indicating safespots". Every other tile but his own shows vfx_vmq4_ennius_fire_explosion (3310)
 *   with a delay of 122 client cycles plus 2 a ring outwards. It lands 4 ticks after the cast on a
 *   player off the safe ring (29 at 2633 -> 2637; 20 in 1162 9807 -> 9811) and sets them alight;
 *   on the ring, nothing (2656, 2673, 2742). His next attack comes 8 ticks after the cast.
 * - Sunfire Strike: vmq4_ennius_lines_special (12275) with vfx_vmq4_ennius_lines_special (3306),
 *   three in a row 4 ticks apart, the first a tick after his turn. Each is a line through him across
 *   the arena towards where the player stood the tick before (NPCs act before players): a column or
 *   row if they share one, a diagonal if they are diagonal to him (the Wiki's "If the player is
 *   diagonally across, he will likewise launch one across himself"), otherwise a two-tile-wide
 *   staircase on that diagonal. Each tile shows vfx_vmq4_ennius_fire_loc_marker_spawn (3307) and
 *   (but his own) 3310, sweeping from his back to the player. 4 ticks later it hits a player on
 *   the line (30 at 2714 -> 2718, 38 at 2764 -> 2768; 33 enraged in 1162 9825 -> 9829) and sets them
 *   alight. His next attack comes 5 ticks after the third.
 * - Sunfire Smite: vmq4_arkan_blade_special (12297) with its spotanim (3336); the player's
 *   overhead prayers go off (Wiki walkthrough and quick guide: it disables overhead prayers) with "<col=ff3045>Ennius disables your prayer!</col>" and
 *   forestry_campfire_burning_spotanim (2582, delay 10) on them. No damage, no lock (the prayer
 *   was back on 1-4 ticks later). A Smite is always followed by one melee swing and a Blast (9 of 9).
 * - Set alight ("<col=ff8e32>You have been set alight!"): 1 damage (burn hitsplat 74) at once and
 *   every 4 ticks after, eleven in all, counted down on player_own_burn_damage_total (10964) from
 *   10, with player_own_burn_damage_hitsplat_size (10965) at 1 until a tick after the last.
 * - At 0 hitpoints he does not die: "The sun burns within me!" overhead and in the chat, heal
 *   casting (709 + spotanim 84 at height 120), a 120 heal splat (Wiki: "He will heal for 120
 *   health"), and his next attack 6 ticks later (3002 -> 3008). Enraged he swings every 2 ticks
 *   (Wiki: "attacks significantly faster"), Protect from Melee lets 2-6 through (Wiki: "pierces
 *   prayer slightly more"; 3012, 3032, 3060, 3064, 3098), a Strike is three lines wide (Wiki:
 *   "enhanced to cover three rows/columns at a time"), its Smite and Blast follow at his 2-tick
 *   speed, and the Blast's safe ring is one tile wide (3034, 3090). The second 0 kills him.
 *
 * Ours (estimates, not pinned by a recording or the Wiki):
 * - Which special: at random among Blast, Strike and Smite, never the same Blast or Strike twice
 *   running, and Smite only at a player with an overhead prayer on. 3128 never shows a Strike after a Strike
 *   or a lone Blast after a lone Blast, shows Smite after Smite, and its only special at a player
 *   with no prayer on (2673) was a Blast.
 * - The Blast's ring radius is uniform over 2, 3 and 4 (3128 shows 2 x4, 3 x5, 4 x6).
 * - Damage: Blast 20-30 and Strike 30-40 (the recordings show 29 and 20; 30, 38 and 33).
 * - A second burn stacks as Metzli's does in 3128 (4141-4144); every Ennius burn in 3128 ran out
 *   before the next, so his own stacking is not recorded.
 * - His prayers block ranged and magic entirely, as the Wiki has it ("players must use melee to
 *   harm him"; server/docs/agents/sources.md prefers the Wiki when sources conflict), though in
 *   3128 2622-2713 a Bow of Faerdhinen dealt 0-3 a shot.
 * - The enraged Protect from Melee lets 30% of a hit through (2-6 seen against max 22), read with
 *   the player's prayer in their turn on the swing's tick, as every protection prayer is.
 * - The enraged Strike's diagonals: 3 lines wide means five thin diagonals or four staircase
 *   diagonals, as 3019, 3023, 3071 and 3075 show; the staircase's side is only seen one way.
 * - Away from the crypt's arena (1332-1339, 9350-9357), the arena is the 8x8 square his spawn
 *   tile sits in as it does in the crypt (spawn 1337, 9353).
 * - He stands still from a Blast until a tick before his next attack, and through a Strike until
 *   its last line lands (3128: he walked 7 ticks after each Blast and 15 after a Strike began).
 */

const BOSS_ID = 14331; // vmq4_crypt_ennius_boss
const BOSS_NAME = "Ennius Tullus";

const SEQ = Object.freeze({
  MELEE: 390, // human_sword_slash
  STRIKE: 12275, // vmq4_ennius_lines_special
  BLAST: 12277, // vmq4_ennius_cast
  SMITE: 12297, // vmq4_arkan_blade_special
  ENRAGE: 709, // human_castheal
});

const SPOT = Object.freeze({
  STRIKE: 3306, // vfx_vmq4_ennius_lines_special
  MARKER: 3307, // vfx_vmq4_ennius_fire_loc_marker_spawn
  BLAST: 3309, // vfx_vmq4_ennius_cast
  EXPLOSION: 3310, // vfx_vmq4_ennius_fire_explosion
  SAFE: 3311, // vmq4_protection_ennius_cast
  SMITE: 3336, // vmq4_arkan_blade_special_spotanim
  SMITTEN: 2582, // forestry_campfire_burning_spotanim
  ENRAGE: 84, // heal_casting
});

const VARBIT_BURN_TOTAL = 10964; // player_own_burn_damage_total
const VARBIT_BURN_SPLAT = 10965; // player_own_burn_damage_hitsplat_size
const BURN_SPLAT = 74;
const HEAL_SPLAT = Object.freeze({ mine: 6, others: 6 });
const PROTECT_MAGIC_AND_MISSILES_ICON = 6; // headicons_prayer (440) index 6, as captured

const SET_ALIGHT = "<col=ff8e32>You have been set alight!";
const PRAYER_DISABLED = "<col=ff3045>Ennius disables your prayer!</col>";
const ENRAGE_LINE = "The sun burns within me!";

const BLAST = "blast";
const STRIKE = "strike";
const SMITE = "smite";

const TIMING = Object.freeze({
  firstSpecialAfter: 4, // melee swings before the first special
  specialEvery: 3, // melee swings between specials
  attackSpeed: 3,
  enragedAttackSpeed: 2,
  landsAfter: 4, // a Blast or a Strike line, from its cast
  afterBlast: 8, // his next attack after a Blast's cast
  strikeStart: 1, // the first line, after his turn
  strikeEvery: 4,
  strikeLines: 3,
  afterStrike: 5, // his next attack after the third line
  afterEnrage: 6,
  burnEvery: 4,
  burnCount: 10, // the counter starts at 10 and a hit goes with every count, 0 too
});

const DAMAGE = Object.freeze({ blast: [20, 30], strike: [30, 40] }); // estimates
const ENRAGE_HEAL = 120;
const ENRAGED_PIERCE = 0.3; // estimate
const BLAST_RADII = [2, 3, 4];

/** The crypt's arena (3128: every Blast and Strike tile lies in it). */
const CRYPT_ARENA = Object.freeze({ minX: 1332, maxX: 1339, minY: 9350, maxY: 9357, z: 2 });
const CRYPT_SPAWN = Object.freeze({ x: 1337, y: 9353 });

const MARKER_DELAY = (step) => Math.max(0, 18 + 3 * step);
const EXPLOSION_DELAY = (step) => Math.max(0, 102 + 2 * step);
const BLAST_DELAY = (ring) => 122 + 2 * (ring - 1);

let api = null;
let core = null;
const fights = new WeakMap(); // npc -> Fight
const burns = new WeakMap(); // player -> { stacks: counts left, task }

/** Swappable in tests. */
const chance = {
  int: (min, max) => min + Math.floor(Math.random() * (max - min + 1)),
  pick: (list) => list[Math.floor(Math.random() * list.length)],
};

const sign = (value) => (value > 0 ? 1 : value < 0 ? -1 : 0);
const chebyshev = (dx, dy) => Math.max(Math.abs(dx), Math.abs(dy));

function arenaFor(spawn) {
  const inCrypt = spawn.getZ() === CRYPT_ARENA.z
    && spawn.getX() >= CRYPT_ARENA.minX && spawn.getX() <= CRYPT_ARENA.maxX
    && spawn.getY() >= CRYPT_ARENA.minY && spawn.getY() <= CRYPT_ARENA.maxY;
  if (inCrypt) return CRYPT_ARENA;
  const minX = spawn.getX() - (CRYPT_SPAWN.x - CRYPT_ARENA.minX);
  const minY = spawn.getY() - (CRYPT_SPAWN.y - CRYPT_ARENA.minY);
  return { minX, maxX: minX + 7, minY, maxY: minY + 7, z: spawn.getZ() };
}

function arenaTiles(arena) {
  const tiles = [];
  for (let y = arena.minY; y <= arena.maxY; y++) for (let x = arena.minX; x <= arena.maxX; x++) tiles.push([x, y]);
  return tiles;
}

const inArena = (arena, x, y) => x >= arena.minX && x <= arena.maxX && y >= arena.minY && y <= arena.maxY;

/**
 * A Strike's tiles: [x, y, markerDelay, explosionDelay] for every arena tile on the line from the
 * boss tile towards the target tile (see the header). The boss's own tile has its marker only.
 */
function strikeTiles(arena, boss, target, enraged) {
  let dx = target[0] - boss[0];
  let dy = target[1] - boss[1];
  if (dx === 0 && dy === 0) dy = 1;
  const sx = sign(dx);
  const sy = sign(dy);
  const straight = sx === 0 || sy === 0;
  const thin = Math.abs(dx) === Math.abs(dy);
  const width = enraged ? 1 : 0;
  const lines = straight ? null : thin ? (enraged ? [-2, 2] : [0, 0]) : (enraged ? [-1, 2] : [-1, 0]);
  const out = [];
  for (const [x, y] of arenaTiles(arena)) {
    const ox = x - boss[0];
    const oy = y - boss[1];
    let on;
    let step;
    if (straight) {
      on = sx === 0 ? Math.abs(ox) <= width : Math.abs(oy) <= width;
      step = sx === 0 ? oy * sy : ox * sx;
    } else {
      const d = sx === sy ? ox - oy : ox + oy;
      on = d >= lines[0] && d <= lines[1];
      step = Math.max(ox * sx, oy * sy);
    }
    if (!on) continue;
    const own = ox === 0 && oy === 0;
    out.push([x, y, MARKER_DELAY(step), own ? null : EXPLOSION_DELAY(step)]);
  }
  return out;
}

/** A Blast's safe tiles and the rest: { safe: [[x, y]], fire: [[x, y, delay]] }. */
function blastTiles(arena, boss, radius, enraged) {
  const width = enraged ? 1 : 2;
  const safe = [];
  const fire = [];
  for (const [x, y] of arenaTiles(arena)) {
    const ring = chebyshev(x - boss[0], y - boss[1]);
    if (ring === 0) continue;
    if (ring >= radius && ring < radius + width) safe.push([x, y]);
    else fire.push([x, y, BLAST_DELAY(ring)]);
  }
  return { safe, fire };
}

/** The next special (see the header: ours). */
function chooseSpecial(last, praying) {
  const options = [BLAST, STRIKE];
  if (praying) options.push(SMITE);
  return chance.pick(options.filter((option) => option === SMITE || option !== last));
}

/** Smite's targets: the overheads, protection (ancient or not), Retribution, Redemption and Smite. */
const overheads = () => [...core.PrayerHandler.OVERHEAD_PRAYERS, ...core.PrayerHandler.RUINOUS_OVERHEADS];
const prayingOverhead = (player) => overheads().some((prayer) => core.PrayerHandler.isActivated(player, prayer));
const now = () => core.World.getProcessCycle();
const tileOf = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];

function alive(mobile) {
  return mobile?.isRegistered?.() !== false && mobile.getHitpoints() > 0
    && mobile.isDyingFunction?.() !== true;
}

class Fight {
  constructor(npc) {
    this.npc = npc;
    this.arena = arenaFor(npc.getSpawnPosition?.() ?? npc.getLocation());
    this.target = null;
    this.untilSpecial = TIMING.firstSpecialAfter;
    this.lastSpecial = null;
    this.blastNext = false;
    this.enraged = false;
    this.turn = null;
    this.events = [];
    this.task = null;
    this.shownHp = -1;
    this.stopped = false;
    npc.setHeadIcon(PROTECT_MAGIC_AND_MISSILES_ICON);
  }

  at(ticks, run) {
    this.events.push({ cycle: now() + ticks, run });
    this.ensureTask();
  }

  ensureTask() {
    if (this.task) return;
    const fight = this;
    this.task = new (class extends core.Task {
      constructor() {
        super(1, fight.npc, false);
      }

      execute() {
        fight.tick();
        if (fight.stopped) this.stop();
      }
    })();
    core.TaskManager.submit(this.task);
  }

  tick() {
    if (!this.npc.isRegistered?.() || this.npc.getHitpoints() <= 0) {
      this.stop();
      return;
    }
    this.dropGoneTarget();
    const cycle = now();
    const due = this.events.filter((event) => event.cycle <= cycle);
    this.events = this.events.filter((event) => event.cycle > cycle);
    for (const event of due) {
      if (this.stopped) return;
      event.run();
    }
    this.updateHud();
  }

  engage(target) {
    if (this.target === target) return;
    this.target = target;
    this.shownHp = this.npc.getHitpoints();
    api.emitCustomEvent("boss-hud:show", {
      player: target, npcId: BOSS_ID, current: this.shownHp, maximum: this.npc.getMaxHitpoints(),
    });
    this.ensureTask();
  }

  /** A target who died or left loses the health HUD; the fight keeps its state for the next one. */
  dropGoneTarget() {
    const target = this.target;
    if (!target?.isPlayer?.() || alive(target)) return;
    api.emitCustomEvent("boss-hud:hide", { player: target });
    this.target = null;
  }

  updateHud() {
    const target = this.target;
    if (!target?.isPlayer?.()) return;
    const hp = Math.max(0, this.npc.getHitpoints());
    if (hp === this.shownHp) return;
    this.shownHp = hp;
    api.emitCustomEvent("boss-hud:update", { player: target, npcId: BOSS_ID, current: hp });
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.events = [];
    this.npc.getMovementQueue?.().setBlockMovement?.(false);
    if (this.target?.isPlayer?.()) api.emitCustomEvent("boss-hud:hide", { player: this.target });
  }

  /** The combat engine's turn: a melee swing or a special. */
  takeTurn(target) {
    this.engage(target);
    if (this.untilSpecial > 0 || !target.isPlayer()) {
      this.untilSpecial = Math.max(0, this.untilSpecial - 1);
      return null;
    }
    if (this.blastNext) {
      this.blastNext = false;
      this.untilSpecial = TIMING.specialEvery;
      return BLAST;
    }
    const special = chooseSpecial(this.lastSpecial, prayingOverhead(target));
    this.lastSpecial = special;
    this.untilSpecial = special === SMITE ? 1 : TIMING.specialEvery;
    return special;
  }

  /** Movement held until `ticks` from now (he stands while his fire is out). */
  holdStill(ticks) {
    const queue = this.npc.getMovementQueue();
    queue.reset();
    queue.setBlockMovement(true);
    this.at(ticks, () => queue.setBlockMovement(false));
  }

  graphicAt(id, x, y, delay) {
    const target = this.target;
    if (!target?.isPlayer?.()) return;
    target.getPacketSender().sendGlobalGraphic(core.Graphic.delayed(id, delay, 0), new core.Location(x, y, this.arena.z));
  }

  playerOn(tiles) {
    const target = this.target;
    if (!target?.isPlayer?.() || !alive(target) || target.getLocation().getZ() !== this.arena.z) return false;
    const [x, y] = tileOf(target);
    return tiles.some(([tx, ty]) => tx === x && ty === y);
  }

  sunfire(range) {
    const target = this.target;
    const damage = chance.int(range[0], range[1]);
    const hit = new core.PendingHit(this.npc, target, sunfireStyle(),
      { delay: 0, damage, rollAccuracy: false, bypassProtectionPrayer: true, experience: false });
    target.getCombat().getHitQueue().addPendingHit(hit, now());
    setAlight(this.npc, target);
  }

  blast() {
    const npc = this.npc;
    npc.performAnimation(new core.Animation(SEQ.BLAST));
    npc.performGraphic(core.Graphic.delayed(SPOT.BLAST, 0, 0));
    const radius = chance.pick(BLAST_RADII);
    const { safe, fire } = blastTiles(this.arena, tileOf(npc), radius, this.enraged);
    for (const [x, y] of safe) this.graphicAt(SPOT.SAFE, x, y, 0);
    for (const [x, y, delay] of fire) this.graphicAt(SPOT.EXPLOSION, x, y, delay);
    this.holdStill(TIMING.afterBlast - 1);
    this.at(TIMING.landsAfter, () => {
      if (this.playerOn(fire)) this.sunfire(DAMAGE.blast);
    });
    npc.getCombat().setAttackDelay(TIMING.afterBlast);
  }

  strike() {
    const lastLine = TIMING.strikeStart + (TIMING.strikeLines - 1) * TIMING.strikeEvery;
    this.holdStill(lastLine + TIMING.landsAfter);
    for (let line = 0; line < TIMING.strikeLines; line++) {
      this.at(TIMING.strikeStart + line * TIMING.strikeEvery, () => this.strikeLine());
    }
    this.npc.getCombat().setAttackDelay(lastLine + TIMING.afterStrike);
  }

  strikeLine() {
    const npc = this.npc;
    const target = this.target;
    if (!target?.isPlayer?.() || !alive(target)) return;
    npc.performAnimation(new core.Animation(SEQ.STRIKE));
    npc.performGraphic(core.Graphic.delayed(SPOT.STRIKE, 0, 0));
    const boss = tileOf(npc);
    const tiles = strikeTiles(this.arena, boss, tileOf(target), this.enraged);
    for (const [x, y, marker, explosion] of tiles) {
      this.graphicAt(SPOT.MARKER, x, y, marker);
      if (explosion !== null) this.graphicAt(SPOT.EXPLOSION, x, y, explosion);
    }
    const burning = tiles.filter(([x, y]) => x !== boss[0] || y !== boss[1]);
    this.at(TIMING.landsAfter, () => {
      if (this.playerOn(burning)) this.sunfire(DAMAGE.strike);
    });
  }

  smite(target) {
    const npc = this.npc;
    npc.performAnimation(new core.Animation(SEQ.SMITE));
    npc.performGraphic(core.Graphic.delayed(SPOT.SMITE, 0, 0));
    for (const prayer of overheads()) {
      if (core.PrayerHandler.isActivated(target, prayer)) core.PrayerHandler.deactivatePrayer(target, prayer);
    }
    target.sendMessage(PRAYER_DISABLED);
    target.performGraphic(core.Graphic.delayed(SPOT.SMITTEN, 10, 0));
    this.blastNext = true;
  }

  enrage() {
    const npc = this.npc;
    this.enraged = true;
    npc.setHitpoints(ENRAGE_HEAL);
    npc.showHitsplat(ENRAGE_HEAL, HEAL_SPLAT);
    npc.forceChat(ENRAGE_LINE);
    if (this.target?.isPlayer?.()) {
      this.target.getPacketSender().sendTypedMessage(core.ChatType.NPC_SAY, `${BOSS_NAME}|${ENRAGE_LINE}`);
    }
    npc.performAnimation(new core.Animation(SEQ.ENRAGE));
    npc.performGraphic(core.Graphic.delayed(SPOT.ENRAGE, 0, 120));
    npc.getCombat().setAttackDelay(TIMING.afterEnrage);
    this.updateHud();
  }
}

let SunfireStyle = null;
/** The style his fire is dealt with: typeless damage that no prayer stops. */
function sunfireStyle() {
  if (!SunfireStyle) {
    SunfireStyle = new (class extends core.CombatMethod {
      type() {
        return core.CombatType.MAGIC;
      }

      hits() {
        return [];
      }
    })();
  }
  return SunfireStyle;
}

function fightOf(npc) {
  if (npc?.getId?.() !== BOSS_ID) return null;
  let fight = fights.get(npc);
  if (!fight || (fight.stopped && alive(npc))) {
    fight = new Fight(npc);
    fights.set(npc, fight);
  }
  return fight;
}

/**
 * "You have been set alight!": 1 now and every 4 ticks, counted down from 10 to 0 (3128 2637-2678). Set alight
 * again while burning, the burn stacks as 3128 4141 shows for Metzli's (the Wiki's same "weak burn"): no message
 * and no splat then, the total goes up by 10 and the splat size to the number of stacks; each pulse then deals
 * one a stack in one splat and takes that off the total.
 */
function setAlight(npc, player) {
  const sender = player.getPacketSender();
  let burn = burns.get(player);
  if (burn?.task && burn.stacks.length) {
    burn.stacks.push(TIMING.burnCount);
    sender.sendVarbit(VARBIT_BURN_TOTAL, burnTotal(burn));
    sender.sendVarbit(VARBIT_BURN_SPLAT, burn.stacks.length);
    return;
  }
  if (!burn) {
    burn = { stacks: [], task: null };
    burns.set(player, burn);
  }
  player.sendMessage(SET_ALIGHT);
  burn.stacks = [TIMING.burnCount];
  sender.sendVarbit(VARBIT_BURN_TOTAL, burnTotal(burn));
  sender.sendVarbit(VARBIT_BURN_SPLAT, 1);
  burnHit(npc, player, 1);
  burn.task = new (class extends core.Task {
    constructor() {
      super(TIMING.burnEvery, player, false);
    }

    execute() {
      if (!player.isRegistered?.() || player.getHitpoints() <= 0 || !burn.stacks.length) {
        endBurn(player, burn, this);
        return;
      }
      // A hit goes with every count, 0 too: each stack deals one and counts down.
      const damage = burn.stacks.length;
      burn.stacks = burn.stacks.map((left) => left - 1);
      sender.sendVarbit(VARBIT_BURN_TOTAL, burnTotal(burn));
      burnHit(npc, player, damage);
      const before = burn.stacks.length;
      burn.stacks = burn.stacks.filter((left) => left > 0);
      if (burn.stacks.length === before) return;
      if (!burn.stacks.length) {
        burn.task = null;
        this.stop();
      }
      // The splat size follows a tick after a stack runs out (3128 4143 -> 4144; 2678 -> 2679).
      core.TaskManager.submit(new (class extends core.Task {
        constructor() {
          super(1, player, false);
        }

        execute() {
          this.stop();
          sender.sendVarbit(VARBIT_BURN_SPLAT, burn.task ? burn.stacks.length : 0);
        }
      })());
    }
  })();
  core.TaskManager.submit(burn.task);
}

const burnTotal = (burn) => burn.stacks.reduce((sum, left) => sum + left, 0);

/** A burn cut short (death, logout): both varbits go to 0, as live sends on a death (rsprox 1002565, 1002569). */
function endBurn(player, burn, task) {
  burn.stacks = [];
  burn.task = null;
  task.stop();
  const sender = player.getPacketSender();
  sender.sendVarbit(VARBIT_BURN_TOTAL, 0);
  sender.sendVarbit(VARBIT_BURN_SPLAT, 0);
}

function burnHit(npc, player, amount) {
  const damage = new core.HitDamage(amount, core.HitMask.RED);
  damage.setSplatTypes(BURN_SPLAT, BURN_SPLAT);
  player.getCombat().getHitQueue().addPendingDamage([damage]);
  player.getCombat().addDamage?.(npc, amount);
}

let EnniusMethod = null;

function methodClass() {
  if (EnniusMethod) return EnniusMethod;
  const { Animation, CombatMethod, CombatType, PendingHit } = core;
  EnniusMethod = class extends CombatMethod {
    constructor(npc) {
      super();
      this.npc = npc;
    }

    type() {
      return CombatType.MELEE;
    }

    attackDistance() {
      return 1;
    }

    attackSpeed(character) {
      return fightOf(character)?.enraged ? TIMING.enragedAttackSpeed : TIMING.attackSpeed;
    }

    start(character, target) {
      const fight = fightOf(character);
      fight.turn = fight.takeTurn(target);
      if (fight.turn === null) character.performAnimation(new Animation(SEQ.MELEE));
      else if (fight.turn === SMITE) fight.smite(target);
      else if (fight.turn === BLAST) fight.blast();
      else fight.strike();
    }

    hits(character, target) {
      const fight = fightOf(character);
      if (fight.turn !== null) return [];
      const hit = new PendingHit(character, target, this, { delay: 0 });
      // Enraged, Protect from Melee lets ENRAGED_PIERCE through; it is read in the player's turn.
      if (fight.enraged) hit.setProtectionShare(ENRAGED_PIERCE);
      return [hit];
    }
  };
  return EnniusMethod;
}

/** A player's ranged or magic on him: his prayers block it all ("players must use melee to harm him"). */
function protectedStyles(hit) {
  if (!hit) return;
  if (hit.getTarget?.()?.getId?.() !== BOSS_ID || !hit.getAttacker?.()?.isPlayer?.()) return;
  const type = hit.getCombatType?.();
  if (type !== core.CombatType.RANGED && type !== core.CombatType.MAGIC) return;
  for (const damage of hit.getHits?.() ?? []) if (damage.getDamage() !== 0) damage.setDamage(0);
  hit.updateTotalDamage?.();
}

function protectedStylesQueued({ hit }) {
  protectedStyles(hit);
}

function protectedStylesLanding({ hit }) {
  protectedStyles(hit);
}

/** His first 0 is the enrage; his second, his death. */
function beforeDeath(event) {
  const fight = fights.get(event.npc);
  if (!fight || event.npc.getId() !== BOSS_ID || fight.stopped) return;
  if (fight.enraged) {
    fight.stop();
    return;
  }
  event.preventDeath = true;
  fight.enrage();
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  pluginApi.registerNpcCombatMethodProvider([BOSS_ID], methodClass(), { singleton: false });
  pluginApi.onPlayerDealtDamage(protectedStylesQueued);
  pluginApi.onNpcHitModify(protectedStylesLanding, { stage: "base" });
  pluginApi.onNpcBeforeDeath(beforeDeath);
  // The respawn tick (PlayerDeath's defeat hook) ends a burn with the life it was on.
  pluginApi.onPlayerDefeated(({ victim }) => {
    const burn = victim && burns.get(victim);
    if (burn?.task) endBurn(victim, burn, burn.task);
  });
}

module.exports = attach;
module.exports._test = {
  BOSS_ID, SEQ, SPOT, TIMING, DAMAGE, CRYPT_ARENA, ENRAGE_HEAL, chance, fights, burns,
  arenaFor, strikeTiles, blastTiles, chooseSpecial, setAlight,
};
