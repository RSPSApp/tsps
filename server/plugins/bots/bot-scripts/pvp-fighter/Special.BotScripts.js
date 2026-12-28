"use strict";

// Special attacks: the fighter spends its bar on its opponent, with the weapon it holds or by switching
// to a spec weapon it carries (the switch is one click; the special and the attack follow once the client
// shows the weapon in hand), more often when the special could finish the fight; then it switches back
// to its main weapon. A weapon it has to draw for this waits until the opponent is at half health, or could be finished.
// A heavy weapon without a special (a rune two-handed sword, a ket-om), or with no energy left for it (a godsword), is drawn for one
// plain swing, only when a strong hit could finish the opponent. Veterans and elites may switch to a granite maul and smash at once (a "1-tick").

const Gear = require("./Gear.BotScripts");

const SWITCH_BACK_MS = [700, 1300];
const HOLD_KO_WEAPON_MS = [15000, 20000];
const KO_HEALTH_RATIO = 0.5;
/** A plain swing of a heavy melee weapon, in the terms of a special. */
const HEAVY_SWING = Object.freeze({ style: "melee", strengthMultiplier: 1, finisherDamageMultiplier: 1 });
const between = ([min, max]) => min + Math.floor(Math.random() * (max - min + 1));

/** The opponent's hitpoints as a player judges them: its health bar on a hitpoints level like its own. */
function foeHp(sdk, foe) {
  const me = sdk.client.read.self();
  return Math.ceil(sdk.client.read.healthRatio(foe) * Math.max(1, sdk.client.read.maxLevel(me, "hitpoints")));
}

/** Whether a special (or a heavy swing) of this weapon could finish the opponent (a plausible high roll of its max hit). */
function finisher(sdk, foe, special, weaponId) {
  if (!special) return false;
  const me = sdk.client.read.self();
  const hp = foeHp(sdk, foe);
  if (hp === 0) return false;
  const style = special.style;
  const index = style === "melee" ? 0 : style === "ranged" ? 1 : 2;
  const bonusOf = (id) => (id > 0 ? Number(sdk.data.db.item(id)?.bonuses?.[10 + index] ?? 0) : 0);
  const current = sdk.client.queries.strengthBonus(me, style);
  const held = Gear.weaponId(sdk);
  const projected = held === weaponId ? current : current + bonusOf(weaponId) - bonusOf(held);
  if (style === "magic") return false;
  const base = sdk.client.queries.maxHit(me, style);
  const maxHit = Math.max(0, (base - 0.5) * Math.max(0, projected + 64) / Math.max(1, current + 64) + 0.5) * special.strengthMultiplier * special.finisherDamageMultiplier;
  return hp <= Math.floor(maxHit * 0.75);
}

/** Whether it may spec this opponent with this special now: energy enough and no prayer against its style. */
function canSpec(sdk, foe, special) {
  if (!foe || !special || sdk.client.read.healthRatio(foe) <= 0) return false;
  const me = sdk.client.read.self();
  return !sdk.client.read.prayerActive(foe, sdk.data.server.protectingPrayer(special.style)) && sdk.client.read.specialEnergy(me) >= special.drain;
}

/** The chance it takes a hit that could finish the opponent. */
const finishChance = (profile) => Math.min(0.995, profile.specUseChance + 0.08);

function wants(sdk, state, foe, profile, special, weaponId) {
  if (!canSpec(sdk, foe, special)) return false;
  const me = sdk.client.read.self();
  const finishes = finisher(sdk, foe, special, weaponId);
  const drawn = state.mainWeapon != null && weaponId !== state.mainWeapon;
  if (drawn && !finishes && sdk.client.read.healthRatio(foe) > KO_HEALTH_RATIO) return false;
  const hpRatio = sdk.client.read.hitpoints(me) / Math.max(1, sdk.client.read.maxLevel(me, "hitpoints"));
  const pressured = hpRatio <= (profile.specPressureHpRatio ?? 0.3) && (state.biggestHit ?? 0) > 0;
  const chance = finishes ? finishChance(profile) : profile.specUseChance * (pressured ? 0.3 : 0.15);
  return Math.random() <= chance;
}

/** The special on, then Attack (an equip clears the attack, so both are clicked). */
function fire(sdk, state, foe, nowMs) {
  const me = sdk.client.read.self();
  const special = sdk.client.read.special(me);
  if (!canSpec(sdk, foe, special) || !sdk.client.queries.canAttack(me, foe)) return false;
  if (!sdk.client.read.specialActive(me)) {
    Gear.equipStyleGear(sdk, special.style);
    if (sdk.client.read.autocastSpell(me) != null) sdk.client.write.autocastOff();
    sdk.client.write.specialAttack();
  }
  sdk.client.write.interactPlayer(sdk.client.read.index(foe), "attack");
  state.lastSpecAt = nowMs;
  state.switchBackAt = nowMs + between(SWITCH_BACK_MS);
  return true;
}

/** Whether the opponent is on the next tile. */
function adjacent(sdk, foe) {
  const me = sdk.client.read.location(sdk.client.read.self());
  const at = sdk.client.read.location(foe);
  return Math.max(Math.abs(me.x - at.x), Math.abs(me.y - at.y)) <= 1;
}

/** Back to the main weapon (and its ammo and shield) once a special is done, or once a KO weapon has been held too long. */
function switchBack(sdk, state, combat, nowMs) {
  const me = sdk.client.read.self();
  const main = state.mainWeapon;
  const held = Gear.weaponId(sdk);
  if (!main || held <= 0 || held === main || !combat.koWeapons.has(held)) {
    state.holdingSince = null;
    return false;
  }
  state.holdingSince ??= { weapon: held, until: nowMs + between(HOLD_KO_WEAPON_MS) };
  const stow = nowMs >= state.holdingSince.until;
  if (!stow && (sdk.client.read.specialActive(me) || nowMs < (state.switchBackAt ?? 0))) return false;
  if (!sdk.client.queries.attackReadyIn(me, 1) || !Gear.equip(sdk, main)) return false;
  if (state.mainAmmo && Gear.ammoId(sdk) !== state.mainAmmo) Gear.equip(sdk, state.mainAmmo);
  if (state.mainShield) Gear.equip(sdk, state.mainShield);
  state.mainShield = null;
  state.holdingSince = null;
  return true;
}

/**
 * One look at the special bar in a fight; true when it clicked (the turn's attack is then its own).
 * A switch to a spec weapon waits a tick for the client to show it, then fires.
 */
function maybeSpec(sdk, state, foe, profile, combat, nowMs) {
  const me = sdk.client.read.self();
  const pending = state.pendingSpec;
  if (pending) {
    state.pendingSpec = null;
    if (pending.foe === sdk.client.read.name(foe) && nowMs <= pending.until && Gear.weaponId(sdk) === pending.weaponId && fire(sdk, state, foe, nowMs)) return true;
  }
  // A special left on that cannot land (the opponent prays against it) is turned off.
  if (sdk.client.read.specialActive(me) && !canSpec(sdk, foe, sdk.client.read.special(me))) sdk.client.write.specialAttack();
  if (switchBack(sdk, state, combat, nowMs)) return true;
  if (!sdk.client.queries.attackReadyIn(me, 1) || nowMs < (state.nextSpecAt ?? 0)) return false;
  state.nextSpecAt = nowMs + between([profile.specReviewMs.min, profile.specReviewMs.max]);

  // Veterans and elites: a granite maul from the inventory, switched to and smashed at once.
  const tickMs = sdk.data.server.tickMs;
  const veteran = profile.id === "veteran" || profile.id === "elite";
  if (veteran && nowMs >= (state.lastOneTickAt ?? 0) + Math.max(600, profile.oneTickCooldownMs ?? 3000)) {
    const maul = [combat.ornateMaul, combat.oneTickWeapon].find((id) => id > 0 && Gear.slotOf(sdk, id) >= 0);
    const special = maul ? sdk.data.server.special(maul) : null;
    if (special && adjacent(sdk, foe) && wants(sdk, state, foe, profile, special, maul) && Math.random() <= Math.max(0.05, Math.min(0.98, (profile.oneTickUseChance ?? 0) + (profile.oneTickGmaulChance ?? 0))) && Gear.draw(sdk, state, maul)) {
      state.pendingSpec = { foe: sdk.client.read.name(foe), weaponId: maul, until: nowMs + 3 * tickMs };
      state.lastOneTickAt = nowMs;
      return true;
    }
  }

  const held = Gear.weaponId(sdk);
  if (wants(sdk, state, foe, profile, sdk.client.read.special(me), held)) return fire(sdk, state, foe, nowMs);
  const carried = Gear.specWeaponCarried(sdk, combat);
  if (carried && (finisher(sdk, foe, carried.special, carried.weaponId) || Math.random() <= (profile.specSwitchChance ?? 0.4)) &&
      wants(sdk, state, foe, profile, carried.special, carried.weaponId) && Gear.draw(sdk, state, carried.weaponId)) {
    const ammo = carried.special?.style === "ranged" ? (combat.specAmmo[carried.weaponId] ?? []).find((id) => Gear.slotOf(sdk, id) >= 0) : null;
    if (ammo) Gear.equip(sdk, ammo);
    state.pendingSpec = { foe: sdk.client.read.name(foe), weaponId: carried.weaponId, until: nowMs + 3 * tickMs };
    return true;
  }
  return heavySwing(sdk, state, foe, profile, combat, nowMs);
}

/** One swing of a heavy weapon it carries, when a strong hit of it could finish the opponent: draw and Attack on the same turn. */
function heavySwing(sdk, state, foe, profile, combat, nowMs) {
  const me = sdk.client.read.self();
  const heavy = Gear.heavyWeaponCarried(sdk, combat);
  if (!heavy || heavy === state.mainWeapon || !adjacent(sdk, foe) || !sdk.client.queries.canAttack(me, foe)) return false;
  if (sdk.client.read.prayerActive(foe, sdk.data.server.protectingPrayer("melee")) || !finisher(sdk, foe, HEAVY_SWING, heavy)) return false;
  if (Math.random() > finishChance(profile) || !Gear.draw(sdk, state, heavy)) return false;
  if (sdk.client.read.autocastSpell(me) != null) sdk.client.write.autocastOff();
  sdk.client.write.interactPlayer(sdk.client.read.index(foe), "attack");
  state.switchBackAt = nowMs + between(SWITCH_BACK_MS);
  return true;
}

module.exports = { maybeSpec, finisher, canSpec, switchBack };
