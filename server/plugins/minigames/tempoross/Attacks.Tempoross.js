"use strict";

/**
 * Tempoross' attacks, which hurt nobody but cost fish and tools.
 *
 * Captures (552, 1858; ticks from the warning):
 * - wave: "A colossal wave closes in..." (red), Tempoross 10573 with seq 8902; +2 script 4068
 *   (300) and sound 4038; +4 the hosts: "Tempoross is drawing in water, prepare yourselves!";
 *   +13 the hit: tethered players get "...the rope keeps you securely upright as the wave washes
 *   over you.", Tempoross is 10572 again with seq 8897, water splashes (1843) leave debris.
 *   Rev 241/242 captures (911514, 911544, 911548, 911784, 911817) also show untethered hits:
 *   the wave slams them down (teleport, `human_knockdown_loop`, facing the boss) away from it.
 * - lightning: "A strong wind blows as clouds roll in..." (red), a cloud shadow (41006) and
 *   sound 2186 under each strike; clouds grow at +6, charge at +11, Tempoross casts
 *   (`fsb_lightening_cast`) at +13, the clouds strike at +15 (NPC 10581,
 *   sound 4433) and at +16 each strike tile burns: Fire NPC 8643, spotanim 1840, loc 37582,
 *   sound 159. Each lightning strikes eight recorded sites, one from each group in `strikeSites`
 *   (three on each island, one on each ship; rev 241-243 recordings), weighted as recorded. A fire spreads 40 ticks later with projectile 1839. Wiki (Fire (Tempoross Cove)):
 *   "Each fire can spread twice before stabilising", each new fire counting its own two (#2730's
 *   bug was a child inheriting its parent's count); captures 552 and 1858 also saw two.
 * - torrent: seq 8903, spotanim 1841 at Tempoross and projectile 1842 to a cannon, which is
 *   disabled from +6 for 24 ticks.
 * The attacks first come ~49 ticks after Tempoross surfaces, then every 50-55 ticks, wave and
 * lightning in turn. Wiki: none at or below 10% energy; a wave puts out every fire; standing in a
 * fire costs items every 2 ticks; dousing gives 40 points.
 *
 * The fire's Douse has to be claimed through the attack-option hook: Royal Titans registers
 * "Douse" with `registerNpcCombatOption`, so core routes every Douse click as an attack before
 * NPC interaction hooks run (found in-game: the click produced CANT_ATTACK_IN_AREA).
 */

const Shared = require("./Shared.Tempoross");
const CombatAchievements = require("./CombatAchievements.Tempoross");
const { coveOf, coveOfNpc } = require("./Cove.Tempoross");
const { untetherFor } = require("./Tethers.Tempoross");

const { DATA, NPC, LOC, ITEM, ANIM, GFX, SOUND, SCRIPT, LOSABLE } = Shared;
const F = DATA.fight;
const L = F.lightningTicks;

/** The template's bounds, for the flood fill below. */
const TEMPLATE = { minX: 3008, maxX: 3071, minY: 2816, maxY: 2879 };
const FIRE_SIZE = 2;
/** Wiki (Fire (Tempoross Cove)): "Each fire can spread twice before stabilising". */
const MAX_SPREADS = 2;
const SPREAD_STEPS = [[2, 0], [-2, 0], [0, 2], [0, -2]];

/** RegionManager.canMoveIsBlocked's direction ids for one-tile steps (0 north-west .. 7 south-east). */
const STEP_DIRECTION = {
  "0,1": 1, "1,1": 2, "1,0": 4, "1,-1": 7, "0,-1": 6, "-1,-1": 5, "-1,0": 3, "-1,1": 0,
};
/**
 * A cardinal step needs one component more than twice the other. The recordings show (5,-11) and
 * (-5,-11) going straight south (241/911548.txt, 242/911784.txt) and (-8,4) staying diagonal.
 */
const OCTANT_EDGE = 2;

/**
 * The tiles between the two ammunition crates on each ship: the Wiki says a player stood there is
 * not pushed, though the wave still takes items. Derived from the crates' own tiles.
 */
const BETWEEN_CRATES = (() => {
  const byShip = new Map();
  for (const crate of DATA.cove.crates) {
    const [x, y] = crate.tile;
    if (!byShip.has(x)) byShip.set(x, []);
    byShip.get(x).push(y);
  }
  const tiles = new Set();
  for (const [x, ys] of byShip) {
    ys.sort((a, b) => a - b);
    for (let i = 0; i < ys.length - 1; i++) {
      if (ys[i + 1] - ys[i] === 2) tiles.add(`${x},${ys[i] + 1}`);
    }
  }
  return tiles;
})();

const betweenCrates = (location) => BETWEEN_CRATES.has(`${location.getX()},${location.getY()}`);

/**
 * Knocks an untethered player down: the rev 241/242 captures show a same-tick relocation (not a
 * walk) up to `wavePush.tiles` along the eight-way octant away from the boss base, with
 * `human_knockdown_loop` and the player facing the boss. A player already at an edge stays put and
 * still plays the animation. The Wiki adds the ammunition-crate exemption.
 *
 * The cove is a template instance: `DATA.cove` holds template tiles, while the player and the
 * collision walk are in instance tiles. Compare in template space and move in instance space.
 */
function wavePush(player, cove = coveOf(player)) {
  const destination = pushDestination(player, cove);
  if (!destination || !cove) return false;
  const [bossX, bossY] = DATA.cove.boss;
  player.getMovementQueue().reset();
  if (!destination.location.equals(player.getLocation())) player.moveTo(destination.location);
  player.setPositionToFace(cove.tile([bossX, bossY, player.getLocation().getZ()]));
  Shared.animate(player, ANIM.KNOCKDOWN);
  return true;
}

/**
 * Ends the knockdown: `human_knockdown_loop` loops, and until it is reset the client draws the
 * player (and the camera) on the tile they were pushed to, however far they walk (#7131). Live plays
 * `human_getup` on every one of them 2 ticks later, whatever they clicked meanwhile.
 */
function standUp(players, cove) {
  for (const player of players.splice(0)) {
    if (coveOf(player) === cove) Shared.animate(player, ANIM.GETUP);
  }
}

/**
 * Where the wave would put `player`, or null between the crates (the Wiki says they are not
 * pushed). The direction is the octant of the player's template tile minus the boss base, and the
 * walk stops at the first blocked instance tile; a player with nowhere to go gets their own tile
 * back.
 */
function pushDestination(player, cove = coveOf(player)) {
  if (!cove) return null;
  const { RegionManager, Location } = Shared.core();
  const here = player.getLocation();
  const [templateX, templateY, templateZ] = cove.templateTile(here);
  if (betweenCrates(new Location(templateX, templateY, templateZ))) return null;
  const [baseX, baseY] = DATA.cove.boss;
  const dx = templateX - baseX;
  const dy = templateY - baseY;
  if (dx === 0 && dy === 0) return null;
  const [stepX, stepY] = octantStep(dx, dy);
  const direction = STEP_DIRECTION[`${stepX},${stepY}`];
  let at = here.clone();
  for (let step = 0; step < DATA.cove.wavePush.tiles; step++) {
    if (!RegionManager.canMoveIsBlocked(at, direction, player.getPrivateArea())) break;
    at = new Location(at.getX() + stepX, at.getY() + stepY, at.getZ());
  }
  return { location: at };
}

/** The nearest of the eight compass steps to a vector, diagonals included (the captures' push). */
function octantStep(dx, dy) {
  const x = Math.abs(dx);
  const y = Math.abs(dy);
  const stepX = Math.sign(dx);
  const stepY = Math.sign(dy);
  if (x > y * OCTANT_EDGE) return [stepX, 0];
  if (y > x * OCTANT_EDGE) return [0, stepY];
  return [stepX, stepY];
}


/** A [x, y, weight] row, picked in proportion to its weight; null if none. */
function weightedPick(rows) {
  const total = rows.reduce((sum, row) => sum + (row[2] ?? 1), 0);
  let roll = Math.random() * total;
  for (const row of rows) {
    roll -= row[2] ?? 1;
    if (roll < 0) return row;
  }
  return rows.at(-1) ?? null;
}

class Attacks {
  constructor(fight) {
    this.fight = fight;
    this.cove = fight.cove;
    this.nextAttackAt = -1;
    this.nextTorrentAt = -1;
    this.nextKind = "wave";
    /** { npc, loc, x, y, spreadAt } by "x,y" of its south-west tile. */
    this.fires = new Map();
    this.pending = [];
    this.debris = [];
    /** Bumped by every wave, so a spread still in the air when it lands doesn't light. */
    this.waves = 0;
    /** One damage pulse every two ticks, from the first fire (not the fight's tick parity). */
    this.nextBurnAt = 0;
  }

  setUp() {}

  stop() {
    for (const task of this.pending) task.stop();
    this.pending = [];
  }

  at(ticks, action) {
    const task = Shared.later(this.fight, ticks, () => {
      this.pending = this.pending.filter((other) => other !== task);
      if (!this.fight.stopped && !this.cove.ended) action();
    });
    this.pending.push(task);
  }

  onSurface() {
    this.nextAttackAt = this.fight.ticks + F.firstAttackTicks;
    this.nextTorrentAt = -1;
  }

  onSubmerge() {
    this.nextAttackAt = -1;
    this.nextTorrentAt = -1;
  }

  tick() {
    const now = this.fight.ticks;
    if (this.fight.calm()) {
      if (this.nextAttackAt >= 0 && now >= this.nextAttackAt) this.nextAttackAt = now + F.lowEnergyCalmTicks;
      return;
    }
    if (this.nextTorrentAt >= 0 && now >= this.nextTorrentAt) {
      this.nextTorrentAt = -1;
      this.torrent();
    }
    if (this.nextAttackAt < 0 || now < this.nextAttackAt) return;
    const cooldown = Shared.randomInt(...F.attackCooldown);
    this.nextAttackAt = now + cooldown;
    if (Math.random() < F.torrentChance) this.nextTorrentAt = now + Math.floor(cooldown / 2) + Shared.randomInt(-5, 5);
    if (this.nextKind === "wave") this.wave();
    else this.lightning();
    this.nextKind = this.nextKind === "wave" ? "lightning" : "wave";
  }

  // ------------------------------------------------------------------ the wave

  wave() {
    const fight = this.fight;
    this.cove.message(`<col=${Shared.RED}>A colossal wave closes in...</col>`);
    fight.setBoss(NPC.BOSS_DRAWING_WATER);
    Shared.animate(fight.boss, ANIM.BOSS_TIDAL_WAVE);
    this.at(2, () => fight.forEachPlayer((player) => {
      player.getPacketSender().sendClientScript(SCRIPT.WAVE_SHOW, F.waveOverlay);
      player.getPacketSender().sendSoundEffect(SOUND.WAVE, 4, 0, 100);
    }));
    this.at(4, () => fight.hostsSay("Tempoross is drawing in water, prepare yourselves!"));
    this.at(F.waveTicks, () => this.waveHits());
  }

  waveHits() {
    const fight = this.fight;
    if (fight.phase !== "surfaced") {
      // Tempoross went under before the wave landed: no hit, but the overlay the warning
      // opened has to close, or it stays up until the next wave hides it (#2692).
      fight.forEachPlayer((player) => player.getPacketSender().sendClientScript(SCRIPT.WAVE_HIDE, F.waveOverlayHide));
      return;
    }
    fight.setBoss(fight.enraged ? NPC.BOSS_ENRAGED : NPC.BOSS);
    Shared.animate(fight.boss, ANIM.BOSS_SPAWN);
    for (const old of this.debris) this.cove.removeLoc(old);
    this.debris = DATA.cove.debris.map(([x, y]) => {
      this.cove.mapGraphic(GFX.WATER_SPLASH, this.cove.tile([x, y, 0]));
      return this.cove.placeLoc(Shared.pick(LOC.DEBRIS), [x, y], { type: 22 });
    });
    this.cove.sound(SOUND.BOAT);
    const knockedDown = this.knockedDown = [];
    fight.forEachPlayer((player) => {
      if (fight.tethers.siteOf(player)) {
        player.sendMessage("...the rope keeps you securely upright as the wave washes over you.");
        fight.addPoints(player, DATA.points.wave);
        return;
      }
      player.getPacketSender().sendClientScript(SCRIPT.WAVE_HIDE, F.waveOverlayHide);
      Shared.stopAction(player);
      player.sendMessage("...the wave slams into you, knocking you to the ground.");
      CombatAchievements.hit(fight, player);
      if (wavePush(player)) knockedDown.push(player);
      loseItems(player, "waves");
    });
    fight.tethers.breakSites();
    this.waves += 1;
    this.clearFires();
    this.at(F.untetherAfterWave, () => {
      for (const player of [...fight.tethers.tethered.keys()]) fight.tethers.untether(player);
      standUp(knockedDown, this.cove);
    });
  }

  // ------------------------------------------------------------------ lightning and fires

  lightning() {
    const fight = this.fight;
    this.cove.message(`<col=${Shared.RED}>A strong wind blows as clouds roll in...</col>`);
    this.at(L.cast, () => Shared.animate(fight.boss, ANIM.BOSS_LIGHTNING));
    const strikes = this.strikeTiles();
    for (const tile of strikes) {
      const shadow = this.cove.placeLoc(LOC.LIGHTNING_SHADOW, tile);
      const at = this.cove.tile([...tile, 0]);
      this.cove.areaSound(SOUND.WIND, at, 20);
      const cloud = this.cove.spawnNpc(NPC.CLOUD, tile);
      this.at(L.grow, () => {
        Shared.animate(cloud, ANIM.CLOUD_GROWING);
        this.cove.areaSound(SOUND.CLOUD_CHARGE, at, 20, 120);
      });
      this.at(L.charge, () => Shared.animate(cloud, ANIM.CLOUD_CHARGING));
      this.at(L.strike, () => {
        Shared.animate(cloud, ANIM.CLOUD_ATTACK);
        this.cove.areaSound(SOUND.STRIKE, at, 20);
        const strike = this.cove.spawnNpc(NPC.STRIKE, tile);
        this.at(2, () => this.cove.removeNpc(strike));
      });
      this.at(L.fire, () => {
        this.cove.removeLoc(shadow);
        Shared.animate(cloud, ANIM.CLOUD_SHRINKING);
        if (this.fight.phase !== "over") this.ignite(tile, { strike: true });
      });
      this.at(L.fire + 4, () => this.cove.removeNpc(cloud));
    }
  }

  /**
   * One tile from each of the recorded strike groups (data `strikeSites`): three on each island
   * and one on each ship, wherever the players are, each tile as often as it was recorded (its
   * third value). A group whose tiles all burn already is skipped.
   */
  strikeTiles() {
    const chosen = [];
    const free = (tile) => this.unburnt(tile) && !chosen.some(([x, y]) => Math.abs(x - tile[0]) < FIRE_SIZE && Math.abs(y - tile[1]) < FIRE_SIZE);
    for (const group of F.strikeSites) {
      const tile = weightedPick(group.filter(free));
      if (tile) chosen.push([tile[0], tile[1]]);
    }
    return chosen;
  }

  /** A 2x2 of floor players can reach, with no fire on it (where a fire may spread). */
  burnable([x, y]) {
    const floor = walkableSet(this.cove);
    for (let dx = 0; dx < FIRE_SIZE; dx++) {
      for (let dy = 0; dy < FIRE_SIZE; dy++) {
        if (!floor.has(`${x + dx},${y + dy}`)) return false;
      }
    }
    return this.unburnt([x, y]);
  }

  /** No fire overlaps the 2x2 at this south-west tile. */
  unburnt([x, y]) {
    for (const fire of this.fires.values()) {
      if (Math.abs(fire.x - x) < FIRE_SIZE && Math.abs(fire.y - y) < FIRE_SIZE) return false;
    }
    return true;
  }

  /** A strike lights its recorded site (some are on 1-wide walkways); a spread needs a 2x2 of floor. */
  ignite([x, y], { strike = false } = {}) {
    if (!(strike ? this.unburnt([x, y]) : this.burnable([x, y]))) return;
    const npc = this.cove.spawnNpc(NPC.FIRE, [x, y]);
    if (!npc) return;
    Shared.graphic(npc, GFX.FIRE_SPAWN);
    const loc = this.cove.placeLoc(LOC.FIRE_VISUALS, [x, y], { face: Shared.randomInt(0, 3) });
    this.cove.areaSound(SOUND.FIRE, this.cove.tile([x, y, 0]), 5);
    this.fires.set(`${x},${y}`, { npc, loc, x, y, spreads: 0, spreadAt: this.fight.ticks + F.fireSpreadTicks });
  }

  extinguish(fire) {
    this.fires.delete(`${fire.x},${fire.y}`);
    this.cove.removeNpc(fire.npc);
    this.cove.removeLoc(fire.loc);
  }

  fireOf(npc) {
    for (const fire of this.fires.values()) {
      if (fire.npc === npc) return fire;
    }
    return null;
  }

  clearFires() {
    for (const fire of [...this.fires.values()]) this.extinguish(fire);
  }

  clearAll() {
    // A loss inside the wave's two ticks cancels the pending stand-up: stand them up now.
    if (this.knockedDown) standUp(this.knockedDown, this.cove);
    this.stop();
    this.clearFires();
    this.nextAttackAt = -1;
    this.nextTorrentAt = -1;
    this.nextBurnAt = 0;
  }

  tickFires() {
    if (this.fires.size === 0) return;
    const now = this.fight.ticks;
    for (const fire of [...this.fires.values()]) {
      if (now < fire.spreadAt || (fire.spreads ?? 0) >= MAX_SPREADS) continue;
      fire.spreadAt = now + F.fireSpreadTicks;
      const step = Shared.pick(SPREAD_STEPS.filter(([dx, dy]) => this.burnable([fire.x + dx, fire.y + dy])));
      if (!step) continue;
      fire.spreads = (fire.spreads ?? 0) + 1;
      const to = [fire.x + step[0], fire.y + step[1]];
      this.cove.projectile(GFX.FIRE_SPREAD, this.cove.tile([fire.x, fire.y, 0]), this.cove.tile([...to, 0]), {
        cycles: 60, startHeight: 1, endHeight: 0, slope: 30,
      });
      const wave = this.waves;
      this.at(2, () => {
        if (this.waves === wave) this.ignite(to);
      });
    }
    if (now < this.nextBurnAt) return;
    this.nextBurnAt = now + F.fireBurnTicks;
    this.fight.forEachPlayer((player) => {
      const [x, y] = this.cove.templateTile(player.getLocation());
      for (const fire of this.fires.values()) {
        if (x >= fire.x && x < fire.x + FIRE_SIZE && y >= fire.y && y < fire.y + FIRE_SIZE) {
          CombatAchievements.hit(this.fight, player);
          loseItems(player, "fire");
          break;
        }
      }
    });
  }

  /** Script 4074 arguments 11-14: a fire burning in each area, in the tether sites' order. */
  fireFlags() {
    const flags = [0, 0, 0, 0];
    const order = ["north", "west", "east", "south"];
    for (const fire of this.fires.values()) {
      const tile = this.cove.tile([fire.x, fire.y, 0]);
      order.forEach((key, index) => {
        if (this.cove.inBox(DATA.cove.fireAreas[key], tile)) flags[index] = 1;
      });
    }
    return flags;
  }

  // ------------------------------------------------------------------ the torrent

  torrent() {
    const fight = this.fight;
    const crates = fight.cannons.crates.filter((crate) => !fight.cannons.disabled(crate));
    if (crates.length === 0 || !fight.boss) return;
    const loading = crates.filter((crate) => [...fight.players].some((player) => player.__temporossLoading === crate
      && Shared.actionOf(player) === "load"));
    const crate = Shared.pick(loading.length > 0 ? loading : crates);
    const cannonAt = crate.cannonLoc.getLocation();
    const warnRange = F.torrentWarnRange;
    fight.forEachPlayer((player) => {
      const at = player.getLocation();
      if (Math.max(Math.abs(at.getX() - cannonAt.getX()), Math.abs(at.getY() - cannonAt.getY())) <= warnRange) {
        player.sendMessage(`<col=${Shared.RED}>A charged torrent of water surges towards a nearby cannon...</col>`);
      }
    });
    Shared.animate(fight.boss, ANIM.BOSS_TORRENT);
    const from = this.cove.tile([...DATA.cove.bossCentre, 0]);
    this.cove.mapGraphic(GFX.TORRENT_CAST, from);
    // Live rev 241-243 captures: cast sounds 4957/213 (range 30) and projectile 1842 originate
    // from (3047, 2855) for north cannons and (3047, 2843) for south, aiming at the inboard side
    // of the targeted ship (x = 3041 west, x = 3053 east, y = cannon y).
    const edgeY = crate.data.cannonTile[1] >= DATA.cove.bossCentre[1] ? 2855 : 2843;
    const edgeAt = this.cove.tile([DATA.cove.bossCentre[0], edgeY, 0]);
    const targetAt = this.cove.tile([...(crate.data.torrentTarget ?? crate.data.cannonTile), 0]);
    this.cove.areaSound(SOUND.TORRENT_APPEAR, edgeAt, 30);
    this.cove.areaSound(SOUND.TORRENT_CAST, edgeAt, 30);
    // Live sends startheight=0, endheight=0, angle=127, which threw the projectile out of view in
    // our renderer; keep startHeight=90, endHeight=0 so the arc stays visible down to the deck.
    this.cove.projectile(GFX.TORRENT, edgeAt, targetAt, { cycles: 120, startHeight: 90, endHeight: 0 });
    this.at(F.torrentTicks - 2, () => shockCannoneer(this.cove, crate, SOUND.TORRENT_SHOCK_1));
    this.at(F.torrentTicks - 1, () => shockCannoneer(this.cove, crate, SOUND.TORRENT_SHOCK_2));
    this.at(F.torrentTicks, () => fight.cannons.disable(crate));
  }
}

/** Cast +4/+5 (impact -2/-1): the targeted cannoneer is electrocuted with sounds 577 then 581 (range 5). */
function shockCannoneer(cove, crate, soundId) {
  if (!crate.cannoneer) return;
  Shared.animate(crate.cannoneer, ANIM.ELECTRIC_SHOCK);
  Shared.graphic(crate.cannoneer, GFX.ELECTRIC_SHOCK);
  cove.areaSound(soundId, crate.cannoneer.getLocation(), 5);
}

/**
 * The tiles a player can walk to from the west ship, found once from the first cove's collision
 * (the sea carries no collision of its own, so open tiles alone would let fires land on it).
 */
let walkable = null;

function walkableSet(cove) {
  if (walkable) return walkable.set;
  const set = new Set();
  const start = DATA.cove.arrival[0];
  const queue = [start];
  set.add(`${start[0]},${start[1]}`);
  while (queue.length > 0) {
    const [x, y] = queue.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      const key = `${nx},${ny}`;
      if (set.has(key) || nx < TEMPLATE.minX || nx > TEMPLATE.maxX || ny < TEMPLATE.minY || ny > TEMPLATE.maxY) continue;
      if (cove.area.getClip(cove.tile([nx, ny, 0])) !== 0) continue;
      set.add(key);
      queue.push([nx, ny]);
    }
  }
  walkable = { set };
  return set;
}

/**
 * A wave or fire takes one of the cove's tools and some harpoonfish (Wiki: only those can be
 * lost). The message follows the captured "You lose some <fish> and a <Bucket> to the fire.".
 */
function loseItems(player, cause) {
  const inventory = player.getInventory();
  const parts = [];
  const fish = [ITEM.RAW, ITEM.COOKED, ITEM.CRYSTALLISED].filter((id) => inventory.contains(id));
  if (fish.length > 0) {
    let lost = Shared.randomInt(1, 3);
    for (const id of fish) {
      const take = Math.min(lost, inventory.getAmount(id));
      inventory.delete(id, take);
      lost -= take;
      if (lost <= 0) break;
    }
    parts.push(`some <col=${Shared.RED}>fish</col>`);
  }
  const tools = LOSABLE.filter((tool) => inventory.contains(tool.id));
  if (tools.length > 0) {
    const tool = Shared.pick(tools);
    inventory.delete(tool.id, 1);
    parts.push(`a <col=${Shared.RED}>${tool.name}</col>`);
  }
  if (parts.length === 0) return;
  inventory.refreshItems();
  player.sendMessage(`You lose ${parts.join(" and ")} to the ${cause}.`);
}

function douse(event) {
  const { player, npc } = event;
  const cove = coveOfNpc(npc);
  if (!cove) return false;
  if (coveOf(player) !== cove || !cove.fight) return true;
  const fire = cove.fight.attacks.fireOf(npc);
  if (!fire) return true;
  untetherFor(player);
  if (!player.getInventory().contains(ITEM.BUCKET_OF_WATER)) {
    player.sendMessage("You need a bucket of water to put out the fire.");
    return true;
  }
  Shared.stopAction(player);
  player.setPositionToFace(npc.getLocation());
  Shared.animate(player, ANIM.DOUSE);
  player.getPacketSender().sendSound(SOUND.DOUSE, 100, 0).sendSound(SOUND.DOUSE_2, 100, 0);
  player.getInventory().delete(ITEM.BUCKET_OF_WATER, 1);
  player.getInventory().adds(ITEM.BUCKET, 1);
  player.getInventory().refreshItems();
  Shared.spam(player, "You extinguish the fire.");
  cove.fight.addPoints(player, DATA.points.douse);
  CombatAchievements.doused(cove.fight, player);
  cove.fight.attacks.extinguish(fire);
  return true;
}

/** Wiki: a bucket of water used on the fire also puts it out. */
function waterOnFire(event) {
  if (event.itemId !== ITEM.BUCKET_OF_WATER) return;
  const cove = coveOfNpc(event.target);
  if (!cove?.fight?.attacks.fireOf(event.target)) return;
  event.handled = true;
  douse({ player: event.player, npc: event.target });
}

/**
 * Royal Titans registers "Douse" with `registerNpcCombatOption`, so core routes our fire's
 * Douse through the attack-option hook before any NPC interaction hook. Claim it here while
 * the NPC is one of our fires; other Douse NPCs (the Titans) fall through.
 */
function fireCombatOption(event) {
  if (event?.npc?.getId?.() !== NPC.FIRE) return;
  const actions = event.npc.getCurrentDefinition?.(event.player)?.getActions?.() ?? [];
  if (String(actions[event.clickType - 1] ?? "").toLowerCase() !== "douse") return;
  if (!coveOfNpc(event.npc)?.fight?.attacks.fireOf(event.npc)) return;
  event.handled = true;
  untetherFor(event.player);
  event.player.getMovementQueue().walkToEntity(event.npc, () => {
    douse({ player: event.player, npc: event.npc });
  }, 1, false, true);
}

function attachAttacks(api) {
  api.onNpcInteraction("<col=00ffff>Fire</col>", { Douse: douse });
  api.onNpcAttackOption(fireCombatOption);
  api.onItemOnNpc(waterOnFire);
}

module.exports = { Attacks, attachAttacks, loseItems, wavePush, pushDestination, betweenCrates, BETWEEN_CRATES };
