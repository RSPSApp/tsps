/**
 * The fire and ice elementals: trios summoned onto adjacent tiles, walking to the player,
 * attacking about every 4 ticks (max 4, Wiki), and detonating ~18 ticks after spawning when
 * unkilled (captured 840 -> explode 858 -> dels 860-864). Player-killed elementals play
 * death01 + the death spotanim instead, all three on one tick when AoE'd.
 *
 * Wiki accuracy: a player's spell hits with (magic accuracy bonus + 30)%, min 30%; the void
 * mage set effect x1.45; Wind Strike always hits. A failed roll leaves the engine's own roll
 * to decide (there is no forced miss). Row tiles clear to any opposite-element spell;
 * anything else (or the wrong element) shows the hint message and does nothing.
 *
 * Custom pacing: a spell that clears a row tile delays the caster's next attack by 1 tick
 * instead of its usual 5, and ends the attack on that tile (an autocaster moves on rather than
 * casting at it again while the first spell flies). Each elemental the cast will kill takes 1 tick off the caster's
 * attack delay as it is cast (all three of a trio: 5 - 3 = 2 ticks).
 *
 * Splash (Wiki: Royal Titans/Strategies): water and fire spells "uniquely attack in a 3x3 area
 * around its primary target during this fight". Each other elemental there takes the spell with
 * its own roll, under the same accuracy and weakness rules as the primary target.
 */
const Shared = require("./Shared.RoyalTitans");
const CombatAchievements = require("./CombatAchievements.RoyalTitans");

const VOID_MAGE_SET_MULTIPLIER = 1.45;
/** Attack delay after a spell that clears a row tile (custom: a normal cast is 5). */
const ROW_CLEAR_ATTACK_SPEED = 1;
/** Elementals within this many tiles of a water or fire spell's target take the spell too (Wiki: 3x3). */
const SPLASH_RADIUS = 1;
/** A cast spell is remembered this long, for the hit that lands after the selection cleared. */
const RECENT_CAST_TICKS = 6;

let core = null;
let voidMageHelms = new Set();
/** spellId -> CombatSpells name, so a cast resolves to its element and tier by name. */
const spellNames = new Map();
/** player -> { spell, tick } of their last spell roll. */
const recentCasts = new WeakMap();
/** Row hits that already showed the hint (hit modify can run more than once per hit). */
const hintedHits = new WeakSet();

const { alive, tileOf, later, sessionOfNpc } = Shared;

/** Walkable in the fight's own instance (its collision, not the main world's). */
function isWalkable(session, x, y) {
  return (core.RegionManager.getClipping(x, y, 0, session.area) & core.RegionManager.BLOCKED_MASK) === 0;
}

/** Three elementals on walkable tiles near the caster (falling back around blocked
 * ones, so a trio never spawns half-buried), with spawn anims and a shared fuse group. */
function spawnTrio(session, minionId, tiles) {
  if (session.area.isDestroyed()) return;
  const kind = Shared.minionKind(minionId);
  const anims = Shared.MINION_ANIMATIONS[kind];
  const group = core.World.getProcessCycle();
  const spots = [];
  const seen = new Set();
  const take = (x, y) => {
    const key = Shared.tileKey(x, y);
    if (seen.has(key)) return false;
    seen.add(key);
    if (!isWalkable(session, x, y)) return false;
    spots.push([x, y]);
    return true;
  };
  for (const [x, y] of tiles) {
    if (spots.length >= 3) break;
    if (take(x, y)) continue;
    for (let radius = 1; radius <= 4 && spots.length < 3; radius++) {
      for (let dx = -radius; dx <= radius && spots.length < 3; dx++) {
        for (let dy = -radius; dy <= radius && spots.length < 3; dy++) {
          if (take(x + dx, y + dy)) break;
        }
      }
    }
  }
  while (spots.length < 3 && tiles.length > 0) spots.push(tiles[spots.length % tiles.length]);
  spots.forEach(([x, y], index) => {
    const minion = core.NPC.create(minionId, new core.Location(x, y, 0));
    minion.__skipDefaultRespawn = true;
    minion.setHitpoints(Shared.MINION_HITPOINTS);
    minion.getMovementCoordinator().setRadius(20);
    minion.setFlag("combat:close-in");
    minion.setMultiCombat(true);
    minion.setAttribute(Shared.ENCOUNTER_ATTRIBUTE, session);
    minion.setAttribute(Shared.MINION_ATTRIBUTE, { kind, group, index });
    minion.setAttribute(Shared.FUSE_AT_ATTRIBUTE, core.World.getProcessCycle() + Shared.MINION_FUSE_TICKS);
    minion.performAnimation(new core.Animation(anims.spawn));
    minion.performGraphic(new core.Graphic(Shared.MINION_SPAWN_GFX[kind]));
    require("./Specials.RoyalTitans").areaSounds(Shared.SOUND.minionSpawn[kind], x, y, Shared.MINION_SOUND_RANGE);
    session.area.add(minion);
    core.World.getAddNPCQueue().push(minion);
    session.minions.add(minion);
    // Pin to a player at once: engine aggression would otherwise pick the nearest
    // attackable, which can be a titan standing closer than the player.
    const target = Shared.nearestPlayer(session, { x, y });
    if (target) minion.getCombat().attack(target);
  });
}

function combatClass() {
  const { CombatMethod, CombatType } = core;

  return class ElementalCombat extends CombatMethod {
    start(character, target) {
      const npc = character.getAsNpc();
      const kind = Shared.minionKind(npc.getId());
      npc.setPositionToFace(target.getLocation());
      npc.performAnimation(new core.Animation(Shared.MINION_ANIMATIONS[kind].attack));
    }

    hits(character, target) {
      const hit = new core.PendingHit(character, target, this, 0);
      hit.setTotalDamage(Math.min(Shared.MINION_MAX, hit.getTotalDamage()));
      return [hit];
    }

    type() {
      return CombatType.MELEE;
    }

    attackDistance() {
      return 1;
    }

    attackSpeed() {
      return Shared.MINION_SPEED_TICKS;
    }
  };
}

function selectedSpell(player) {
  const combat = player.getCombat();
  return combat.getSelectedSpell() ?? combat.getPreviousCast();
}

/**
 * The spell a cast at `target` actually used: the one on its hit still in flight. The selection
 * has moved on by then (a hand cast clears to the autocast spell, or the player picks another),
 * so it must not decide what the cast was.
 */
function castSpellOf(player, target) {
  const hits = target?.getCombat?.()?.getHitQueue?.()?.getPendingHitsFrom?.(player) ?? [];
  for (let i = hits.length - 1; i >= 0; i--) {
    const spell = hits[i].getSpell?.();
    if (spell) return spell;
  }
  return selectedSpell(player);
}

/** The spell rolled within the last few ticks, if the cast is still in flight. */
function recentSpell(player) {
  const cast = recentCasts.get(player);
  if (!cast || core.World.getProcessCycle() - cast.tick > RECENT_CAST_TICKS) return null;
  return cast.spell;
}

/** A CombatSpells name, from the name itself or a cast spell's spellId. */
function spellName(spell) {
  if (typeof spell === "string") return spell;
  return spell ? spellNames.get(spell.spellId()) ?? null : null;
}

/** "fire" for fire spells, "water" for water and ice spells, else "other". */
function spellElement(spell) {
  const name = spellName(spell) ?? "";
  if (/^FIRE_/.test(name)) return "fire";
  if (/^(WATER|ICE)_/.test(name)) return "water";
  return "other";
}

function spellTier(spell) {
  const name = spellName(spell) ?? "";
  if (/_SURGE$/.test(name)) return "surge";
  if (/_WAVE$/.test(name)) return "wave";
  if (/_(BLAST|BLITZ)$/.test(name)) return "blast";
  if (/_(BOLT|BURST)$/.test(name)) return "bolt";
  if (/_(STRIKE|RUSH)$/.test(name)) return "strike";
  return "other";
}

/**
 * Whether `spell` (the player's current spell unless given) clears a row of `kind` (Wiki +
 * captured hints):
 * the opposite element and strong enough — blast tier or greater for water and fire
 * (Wiki "Blast or greater"); every ice spell qualifies (Wiki "ice spells are also
 * effective", weakest is Ice Rush at 82).
 */
function clearsRow(player, kind, spell = selectedSpell(player) ?? recentSpell(player)) {
  if (kind === "fire") {
    if (spellElement(spell) !== "water") return false;
    if (/^ICE_/.test(spellName(spell) ?? "")) return true;
  } else if (spellElement(spell) !== "fire") return false;
  const tier = spellTier(spell);
  return tier === "surge" || tier === "wave" || tier === "blast";
}

/** The magic attack bonus this cast counts: Tumeken's shadow multiplies its own spell only. */
function magicBonus(player, target, spell) {
  return core.BonusManager.against(player, target, spell).getAttackBonus()[core.BonusManager.ATTACK_MAGIC] ?? 0;
}

function wearingVoidMage(player) {
  const helm = player.getEquipment().get(core.Equipment.HEAD_SLOT);
  return voidMageHelms.has(helm?.getId());
}

/**
 * Elemental spell accuracy (Wiki): (magic accuracy bonus + 30)%, min 30%, void mage x1.45,
 * Wind Strike always hits; opposite-element hits land their max (one Wave kills). Row tiles
 * have no real defences (cache level -1), so the right element always lands on them.
 * Also remembers the cast: by the time a hit lands the selected spell is already cleared.
 */
function elementalAccuracy(roll) {
  const { attacker, target } = roll;
  if (!attacker.isPlayer() || !target.isNpc()) return;
  // Every player's roll on every NPC comes through here: leave anything not a row or elemental first.
  const targetId = target.getId();
  if (!Shared.isRowHitbox(targetId) && !Shared.isMinion(targetId)) return;
  const spell = selectedSpell(attacker);
  if (!spell) return;
  recentCasts.set(attacker, { spell, tick: core.World.getProcessCycle() });
  if (Shared.isRowHitbox(targetId)) {
    const need = targetId === Shared.FIRE_ROW_ID ? "water" : "fire";
    if (spellElement(spell) === need) roll.forceAccurate = true;
    return;
  }
  if (spellName(spell) === "WIND_STRIKE") {
    roll.forceAccurate = true;
    return;
  }
  let chance = magicBonus(attacker, target, spell) + Shared.ELEMENTAL_HIT_BONUS;
  if (wearingVoidMage(attacker)) chance *= VOID_MAGE_SET_MULTIPLIER;
  chance = Math.max(Shared.ELEMENTAL_HIT_MIN, Math.min(100, chance));
  if (Math.random() * 100 >= chance) return;
  roll.forceAccurate = true;
  const weakTo = Shared.minionKind(targetId) === "fire" ? "water" : "fire";
  if (spellElement(spell) === weakTo) roll.forceMaxHit = true;
}

/** The element of the spell the player has in hand (or just cast), else "other". */
function spellElementOf(player) {
  return spellElement(selectedSpell(player) ?? recentSpell(player));
}

/** No spell takes hitpoints off a row tile, not the one that clears it either: live shows no hitsplat on the tiles it puts out (rsprox 228/02283, 235/03402). */
function rowTakesNothing(event) {
  event.immune = true;
}

/**
 * A spell at a row tile pays no experience, its own neither: in rsprox 228/02283 Magic doesn't change for the seven that
 * put out three each (cast at t1345-1566), and does for the same spells at the elementals (t1428, 1503, 1506).
 */
function rowPaysNothing(award) {
  if (award.target?.isNpc?.() && Shared.isRowHitbox(award.target.getId())) award.multiplier = 0;
}

/** Row tiles clear to strong-enough opposite-element spells; anything else hints and does nothing. */
function rowClearingHit({ npc, hit }) {
  if (!Shared.isRowHitbox(npc.getId())) return;
  const attacker = hit.getAttacker();
  if (!attacker?.isPlayer()) return;
  const session = sessionOfNpc(npc);
  const kind = npc.getId() === Shared.FIRE_ROW_ID ? "fire" : "ice";
  // The spell this hit carries, not whatever is selected as it lands.
  const spell = hit.getSpell?.() ?? selectedSpell(attacker) ?? recentSpell(attacker);
  if (!clearsRow(attacker, kind, spell)) {
    if (hintedHits.has(hit)) return;
    hintedHits.add(hit);
    attacker.sendMessage(kind === "fire" ? Shared.FIRE_HINT : Shared.ICE_HINT);
    return;
  }
  hit.withoutHitsplat(); // none on the tiles it puts out, as recorded (rowTakesNothing)
  if (session?.rows.has(npc)) {
    require("./Specials.RoyalTitans").clearRowTile(session, npc, true);
  }
}

/** A spell that clears a row tile delays the caster's next attack by 1 tick, not its usual 5. */
function rowClearAttackSpeed(event) {
  const { attacker, target } = event;
  if (!attacker?.isPlayer?.() || !target?.isNpc?.() || event.combatType !== core.CombatType.MAGIC) return;
  if (!Shared.isRowHitbox(target.getId()) || !sessionOfNpc(target)) return;
  const kind = target.getId() === Shared.FIRE_ROW_ID ? "fire" : "ice";
  if (clearsRow(attacker.getAsPlayer(), kind)) event.speed = ROW_CLEAR_ATTACK_SPEED;
}

/**
 * A spell that will clear a row tile ends the attack on it, as a hand cast does: the tile and its
 * neighbours go when the spell lands, and an autocaster would otherwise keep casting at them.
 */
function rowCastFinished({ attacker, target, method }) {
  if (!attacker?.isPlayer?.() || !target?.isNpc?.() || method?.type?.() !== core.CombatType.MAGIC) return;
  if (!Shared.isRowHitbox(target.getId())) return;
  const session = sessionOfNpc(target);
  if (!session?.rows.has(target)) return;
  const player = attacker.getAsPlayer();
  const kind = target.getId() === Shared.FIRE_ROW_ID ? "fire" : "ice";
  if (!clearsRow(player, kind, castSpellOf(player, target))) return;
  require("./Specials.RoyalTitans").markRowClearing(session, target);
  player.getCombat().reset(false);
  player.setPositionToFace(target.getLocation());
}

/** The fight's other live elementals on the 3x3 around `target`. */
function splashTargets(session, target) {
  const at = tileOf(target);
  return [...session.minions].filter((minion) => {
    if (minion === target || !alive(minion)) return false;
    const pos = tileOf(minion);
    return Math.max(Math.abs(pos.x - at.x), Math.abs(pos.y - at.y)) <= SPLASH_RADIUS;
  });
}

/** Elementals already counted toward a caster's attack delay. */
const creditedKills = new WeakSet();

/** Whether `attacker`'s spells already on their way to `minion` will kill it (damage is rolled at the cast). */
function spellsWillKill(attacker, minion) {
  if (creditedKills.has(minion)) return false;
  const damage = minion.getCombat().getHitQueue().getPendingHitsFrom(attacker)
    .filter((hit) => hit.getCombatType?.() === core.CombatType.MAGIC && hit.isAccurate?.())
    .reduce((total, hit) => total + hit.getTotalDamage(), 0);
  return damage > 0 && damage >= minion.getHitpoints();
}

/** Water and fire spells splash onto the 3x3 (Wiki); wind, earth and the Ancient ice spells don't. */
function splashes(spell) {
  return /^(WATER|FIRE)_/.test(spellName(spell) ?? "");
}

/**
 * A water or fire spell on an elemental also strikes the elementals around it, each with its own roll, as the
 * engine's area specials strike their extra targets (bursts and barrages already spread on their
 * own and are left to do so). Every elemental the cast will kill then takes 1 tick off the
 * caster's attack delay at once, so the next cast can follow 5 - kills ticks later however far
 * the spell has to travel.
 */
function spellOnElemental({ attacker, target, method }) {
  if (!attacker?.isPlayer?.() || !target?.isNpc?.() || method?.type?.() !== core.CombatType.MAGIC) return;
  if (!Shared.isMinion(target.getId())) return;
  const session = sessionOfNpc(target);
  if (!session?.minions.has(target)) return;
  const player = attacker.getAsPlayer();
  const combat = player.getCombat();
  const spell = castSpellOf(player, target);
  if (!spell) return;
  const others = splashes(spell) ? splashTargets(session, target) : [];
  if (others.length > 0 && !(typeof spell.spellRadius === "function" && spell.spellRadius() > 0)) {
    // The cast has already been torn down (a hand cast's spell is now its previous cast): put it
    // back in hand for the extra hits, then tear it down again.
    const held = combat.getCastSpell();
    combat.setCastSpell(spell);
    try {
      for (const other of others) {
        for (const hit of method.hits(player, other) ?? []) core.CombatFactory.addPendingHit(hit);
      }
    } finally {
      combat.setCastSpell(held);
    }
  }
  let kills = 0;
  for (const minion of [target, ...others]) {
    if (!spellsWillKill(player, minion)) continue;
    creditedKills.add(minion);
    kills += 1;
  }
  if (kills > 0) combat.setAttackDelay(Math.max(1, combat.getAttackDelay() - kills));
}

/** Player-killed elementals burst into their death graphic; expiry is silent. */
function minionDied({ npc }) {
  if (!Shared.isMinion(npc.getId())) return;
  sessionOfNpc(npc)?.minions.delete(npc);
  npc.performGraphic(new core.Graphic(Shared.MINION_DEATH_GFX[Shared.minionKind(npc.getId())]));
}

/** Any resolved player -> elemental hit counts as attacking one (Elemental Company). */
function hitResolved({ attacker, target }) {
  if (!attacker?.isPlayer() || !target?.isNpc() || !Shared.isMinion(target.getId())) return;
  if (sessionOfNpc(target)) CombatAchievements.minionAttacked(attacker.getAsPlayer());
}

/**
 * The fuse: the first minion of a trio to expire plays the explode anim + spot graphic and
 * deals small area damage a tick later; its trio-mates despawn silently over the next ticks (captured).
 */
/** Ticks from an elemental's explosion to its damage (recorded). */
const EXPLODE_LANDS_AFTER = 1;
/**
 * Ticks from an elemental's explosion to it leaving the world, by kind, so its explode animation is
 * seen: an ice one 1, a fire one 2 (rsprox 3398, 3402: 13 of 13 ice, 9 of 9 fire).
 */
const EXPLODE_REMOVED_AFTER = Object.freeze({ ice: 1, fire: 2 });

function explodeTrio(session, minion) {
  const { group } = minion.getAttribute(Shared.MINION_ATTRIBUTE);
  const kind = Shared.minionKind(minion.getId());
  const at = tileOf(minion);
  minion.performAnimation(new core.Animation(Shared.MINION_ANIMATIONS[kind].explode));
  require("./Specials.RoyalTitans").areaSounds(Shared.SOUND.minionExplode, at.x, at.y, Shared.EXPLODE_SOUND_RANGE);
  session.players[0]?.getPacketSender().sendGlobalGraphic(
    new core.Graphic(Shared.MINION_EXPLODE_GFX[kind]), new core.Location(at.x, at.y, 0));
  // The damage lands a tick after the explosion on whoever was within a tile of it as it went off, however far
  // they are by then (2283 ticks 1620, 1667 and 1741, 3402 tick 1791; stepping up to it a tick late is safe, 3402
  // tick 858). Plain damage: no recording has Demonic Pacts against an elemental's explosion.
  const caught = session.players.filter((player) => {
    if (!alive(player)) return false;
    const pos = tileOf(player);
    return Math.max(Math.abs(pos.x - at.x), Math.abs(pos.y - at.y)) <= 1;
  });
  later(EXPLODE_LANDS_AFTER, () => {
    if (session.area?.isDestroyed?.()) return;
    for (const player of caught) {
      if (!alive(player) || !session.players.includes(player)) continue;
      const damage = Shared.randomBetween(Shared.EXPLODE_MIN, Shared.EXPLODE_MAX);
      Shared.hitPlayer(null, player, damage);
      CombatAchievements.avoidableDamage(player, damage, "explode");
    }
  });
  session.minions.delete(minion);
  // It stays to play its explosion, but fights no more.
  minion.getCombat().reset();
  later(EXPLODE_REMOVED_AFTER[kind], () => {
    if (minion.isRegistered()) core.World.getRemoveNPCQueue().push(minion);
  });
  let delay = 1;
  for (const sibling of [...session.minions]) {
    if (sibling.getAttribute(Shared.MINION_ATTRIBUTE)?.group !== group) continue;
    session.minions.delete(sibling);
    later(delay, () => {
      if (sibling.isRegistered()) core.World.getRemoveNPCQueue().push(sibling);
    });
    delay += 1;
  }
}

/** Elementals attack the party, never the other titan (Wiki), and blow up on their fuse. */
function tickSession(session) {
  const now = core.World.getProcessCycle();
  for (const minion of [...session.minions]) {
    if (!alive(minion)) {
      session.minions.delete(minion);
      continue;
    }
    const target = minion.getCombat().getTarget();
    if (!target?.isPlayer() || !session.players.includes(target.getAsPlayer())) {
      const best = Shared.nearestPlayer(session, tileOf(minion));
      if (best) minion.getCombat().attack(best);
    }
    if (now >= minion.getAttribute(Shared.FUSE_AT_ATTRIBUTE)) explodeTrio(session, minion);
  }
}

function attach(api) {
  core = api.core;
  const { ItemIdentifiers, CombatSpells } = core;
  voidMageHelms = new Set([ItemIdentifiers.VOID_MAGE_HELM, ItemIdentifiers.VOID_MAGE_HELM_OR_]);
  for (const [name, spell] of Object.entries(CombatSpells)) {
    if (typeof spell?.spellId === "function") spellNames.set(spell.spellId(), name);
  }
  api.onCombatHitRoll(elementalAccuracy);
  api.onNpcImmune([Shared.FIRE_ROW_ID, Shared.ICE_ROW_ID], rowTakesNothing);
  api.onCustomEvent("combat:experience", rowPaysNothing);
  api.onNpcHitModify(rowClearingHit);
  api.onNpcDeath(minionDied);
  api.onCombatHitResolved(hitResolved);
  api.onAttackSpeed(rowClearAttackSpeed);
  api.onCustomEvent("combat:attack-finished", spellOnElemental);
  api.onCustomEvent("combat:attack-finished", rowCastFinished);


  api.registerNpcCombatMethodProvider(
    [core.NpcIdentifiers.FIRE_ELEMENTAL_2, core.NpcIdentifiers.ICE_ELEMENTAL],
    combatClass(),
    { singleton: false },
  );
}

module.exports = {
  attach, spawnTrio, tickSession, explodeTrio, spellElementOf, clearsRow,
  _test: { spellTier, spellElement, elementalAccuracy, rowClearingHit, clearsRow, rowClearAttackSpeed, rowCastFinished, splashTargets, spellOnElemental, castSpellOf },
};
