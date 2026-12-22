/**
 * Void flares (docs/yama.md; the numbers a contract changes are the fight's rules):
 * - Captured: they take four tiles in turn from a random one, the turn carrying on through the
 *   fight. A flare spawns with 12135 and can't be attacked until its charge bar (headbar 75)
 *   shows 3 ticks later; 2 ticks after the bar is full it explodes (12136, a red or blue spot),
 *   heals Yama at once (a heal hitsplat on it) and hits the challenger a tick later, then is gone; under a glyph of its
 *   element it is soaked at once instead and heals nothing. The bar's length sets
 *   the fuse: 26 ticks in phases 1 and 2, 25 for phase 3's pair, 17 for the one a swing summons.
 * - Shadow flares are drawn with models of their own (the fire ones are the plain NPC); the challenger picks the glyph by it.
 * - In phases 1 and 2 they alternate fire and shadow (which is first varies); phase 3's are
 *   shadow, with half the hitpoints and half the blast (Wiki). A glyph of their element blocks
 *   them (Wiki) and the heal with them (captured).
 * - The blast (Wiki: 42-45 at full health, 23-25 in phase 3, less as they are hurt): captured, 1
 *   less for every 4 hitpoints lost, and Yama healed by the hit x 8 / 3.
 */
const Common = require("./Common.Yama");
const Hits = require("./Hits.Yama");
const Glyphs = require("./Glyphs.Yama");

/** A flare reads a glyph as it stood before the explosion tick's absorb (Glyphs.immune). */
const READ = { beforeAbsorb: true };

/** The next free flare tile in the fight's turn, or null with all four taken. */
function nextTile(fight) {
  const { tiles } = Common.data.flares;
  fight.flareTurn ??= Math.floor(Math.random() * tiles.length);
  const taken = new Set(fight.flares.map((flare) => flare.tile.join()));
  for (let tries = 0; tries < tiles.length; tries++) {
    const tile = tiles[fight.flareTurn++ % tiles.length];
    if (!taken.has(tile.join())) return tile;
  }
  return null;
}

/**
 * Spawns `count` flares. `kind` picks the fuse ("swing": the one phase 3's swing summons);
 * `hitpoints` replaces the phase's (a contract's continuous flares).
 */
function spawn(fight, count, { kind = "phase", hitpoints: given = null } = {}) {
  const { flares } = Common.data;
  const rules = Common.rules(fight).flares;
  const phase = String(fight.phase);
  const first = Math.random() < 0.5 ? 0 : 1;
  for (let i = 0; i < count && fight.flares.length < flares.maxActive; i++) {
    const tile = nextTile(fight);
    if (!tile) return;
    const npc = fight.session.spawn(flares.npc, [...tile, 0], "SOUTH");
    if (!npc) continue;
    const full = given ?? rules.hitpoints[phase];
    // A contract's sets of four come with their later half already hurt, in phases 1 and 2 (Wiki).
    const hurt = rules.reducedHitpoints && fight.phase < 3 && i >= 2;
    const hitpoints = hurt ? Math.max(1, Math.floor(full * rules.reducedHitpoints)) : full;
    npc.setHitpoints?.(hitpoints);
    npc.__yamaFlare = true;
    npc.setAttribute("combat:demonbane-vulnerability", flares.demonbaneVulnerability);
    npc.setFlag?.("combat:no-retaliate", true);
    npc.getMovementQueue().setBlockMovement(true);
    npc.setUntargetable?.(true);
    npc.performAnimation(new Common.core.Animation(flares.spawnAnim));
    const element = fight.phase === 3 ? "shadow" : (i + first) % 2 === 0 ? "fire" : "shadow";
    // Live dresses a shadow flare in its own models from the add on (the fire one is the plain NPC): the challenger
    // tells the kinds apart by it, and picks the glyph (captured: 8 of 8 blue explosions had them, 0 of 4 red).
    if (element === "shadow") npc.setTypeCustomisation?.({ models: flares.shadowModels });
    const flare = { npc, tile, element, spawned: fight.tick, hitpoints: full, phase };
    fight.flares.push(flare);
    const bar = flares.chargeBar;
    const cycles = rules.barCycles[kind === "swing" ? "swing" : phase];
    fight.at(bar.afterTicks, () => {
      if (!npc.isRegistered()) return;
      npc.setUntargetable?.(false);
      npc.showHeadbar(bar.id, { fill: 0, endFill: bar.fill, duration: cycles });
      npc.setHealthBar?.(flares.healthBar);
    });
    fight.at(fuse(fight, kind), () => explode(fight, flare));
  }
}

/** Ticks from a flare's spawn to its explosion: the bar's wait, its length and 2 ticks more. */
function fuse(fight, kind = "phase") {
  const bar = Common.data.flares.chargeBar;
  const cycles = Common.rules(fight).flares.barCycles[kind === "swing" ? "swing" : String(fight.phase)];
  return bar.afterTicks + Math.floor(cycles / bar.cyclesPerTick) + bar.leadTicks;
}

/** What a flare with `left` of its `full` hitpoints hits for, under `rules` (a fight's flare rules). */
function blast(rules, phase, full, left) {
  if (rules.scaled) {
    const [times, over] = rules.scaled.perHitpoint;
    return Math.floor(times * left / over) + Hits.randomInt(...rules.scaled.flat);
  }
  const lost = Math.floor(Math.max(0, full - left) / Common.data.flares.lostHitpointsPerDamage);
  return Math.max(0, Hits.randomInt(...rules.fullDamage[phase]) - lost);
}

/** What Yama heals from a flare's hit. */
function healFor(damage) {
  const [times, over] = Common.data.flares.healShare;
  return Math.floor(times * damage / over);
}

function explode(fight, flare) {
  const { flares } = Common.data;
  const rules = Common.rules(fight).flares;
  const { npc } = flare;
  if (!npc.isRegistered() || npc.getHitpoints() <= 0 || !fight.flares.includes(flare)) return;
  flare.exploded = true;
  // The glyph of its element is read now, on the explosion tick: a soaked flare shows its 0 at once and heals Yama by
  // nothing, no splat either (captured: 5 of 5; the heal of a pair is the unsoaked one's alone). Otherwise the heal
  // comes now and the hit a tick later.
  const soaked = Glyphs.immune(fight, flare.element, READ);
  const damage = blast(rules, flare.phase, flare.hitpoints, Math.max(0, npc.getHitpoints()));
  npc.performAnimation(new Common.core.Animation(flares.explodeAnim));
  npc.performGraphic(Hits.graphic(flares.explodeSpot[flare.element]));
  const yama = fight.yama;
  const heal = yama && !soaked ? Math.min(healFor(damage), Math.max(0, Common.rules(fight).hp - yama.getHitpoints())) : 0;
  if (heal > 0) {
    yama.heal(heal);
    yama.showHitsplat?.(heal, { mine: flares.healSplat, others: flares.healSplat });
  }
  npc.removeHeadbar?.(flares.healthBar.id);
  fight.player.performGraphic(Hits.graphic(flares.playerImpact[flare.element], { delay: flares.playerImpact.delay }));
  if (soaked) Glyphs.blocked(fight, flare.element, READ);
  else {
    fight.at(1, () => {
      if (!rules.lethal) Hits.damage(fight.player, damage, { source: "flare" });
      // A contract's lethal explosion: the challenger dies, whatever they heal as it lands (Contracts.process).
      else fight.lethalBlast = true;
    });
  }
  fight.at(flares.removeAfterTicks, () => remove(fight, flare));
}

/** A contract's flares that keep coming: one every so many ticks of a phase. */
function process(fight) {
  const continuous = Common.rules(fight).flares.continuous;
  if (!continuous || (continuous.phases && !continuous.phases.includes(fight.phase))) return;
  const since = fight.tick - (fight.phaseStartTick ?? fight.tick);
  if (since > 0 && since % continuous.everyTicks === 0) spawn(fight, 1, { hitpoints: continuous.hitpoints });
}

function remove(fight, flare) {
  fight.flares = fight.flares.filter((other) => other !== flare);
  if (flare.npc.isRegistered()) Common.api.removeNpc(flare.npc);
}

/** All flares go without exploding (the phase change, the end of the fight). */
function clear(fight) {
  for (const flare of [...fight.flares]) remove(fight, flare);
}

/** A flare killed by the player: gone from the fight. */
function onFlareDeath(event) {
  const fight = event.npc?.__yamaSession?.fight;
  if (!event.npc?.__yamaFlare || !fight) return;
  fight.flares = fight.flares.filter((flare) => flare.npc !== event.npc);
}

/** Flares give nothing (they are spells). */
function noLoot(event) {
  if (event.npc?.__yamaFlare) event.drops.length = 0;
}

/** Thrown weapons and chinchompas aren't standard ranged weapons (Wiki). */
const NOT_STANDARD_RANGED = /dart|knife|thrownaxe|chinchompa|blowpipe|toktz-xil-ul/i;

/** Magic and standard ranged weapons always land their max hit on a flare (Wiki: Void Flare). */
function flareHitRoll(roll) {
  if (!roll.target?.__yamaFlare || !roll.attacker?.isPlayer?.()) return;
  const { CombatType, Equipment, ItemDefinition } = Common.core;
  let sure = roll.combatType === CombatType.MAGIC;
  if (roll.combatType === CombatType.RANGED) {
    const weapon = roll.attacker.getEquipment().get(Equipment.WEAPON_SLOT)?.getId?.() ?? -1;
    const name = weapon > 0 ? ItemDefinition.forId(weapon)?.getName?.() ?? "" : "";
    sure = !NOT_STANDARD_RANGED.test(name);
  }
  if (!sure) return;
  roll.forceAccurate = true;
  // Bloodied Blows: the hit still lands, but no longer always at its max (Wiki).
  if (Common.rules(roll.target.__yamaSession?.fight).flares.sureMaxHit) roll.forceMaxHit = true;
}

function attachFlares(api) {
  api.onCombatHitRoll(flareHitRoll);
  api.onNpcDeath(onFlareDeath);
  api.onCustomEvent("npc-drops:roll", noLoot);
}

module.exports = { attachFlares, spawn, clear, process, fuse, blast, healFor, explode };
