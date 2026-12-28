"use strict";

// The fighter's spells: its autocast (an ancient staff's ice spell, or the autocast its kit came with),
// a freeze on a melee opponent (Bind, Snare or Entangle by profile on the normal book; ice spells on the
// ancient book are its attack), Vengeance on the lunar book, and a teleport home when it retreats. What
// it knows of a freeze it saw: when the opponent froze and thawed (a thawed player cannot be frozen
// again for 5 ticks), remembered in its state.

const Gear = require("./Gear.BotScripts");

const FREEZE_SPELLS = Object.freeze({ standard: "Bind", veteran: "Snare", elite: "Entangle" });
const VENGEANCE_CHANCE = Object.freeze({ novice: 0.34, standard: 0.56, veteran: 0.78, elite: 0.92 });
const VENGEANCE_RUNES = Object.freeze({ ASTRAL_RUNE: 4, DEATH_RUNE: 2, EARTH_RUNE: 10 });
const TELEPORTS = Object.freeze(["Varrock Teleport", "Lumbridge Teleport", "Falador Teleport"]);
const TELEPORT_TABLETS = Object.freeze(["VARROCK_TELEPORT", "LUMBRIDGE_TELEPORT", "FALADOR_TELEPORT"]);
const IMMUNE_TICKS = 5;
const FREEZE_TICKS = 32;
const AUTOCAST_TRIES = 3;
const between = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

/** Looks at the opponent's freeze and remembers it; `{ frozenAt, thawedAt }` in ms. */
function observeFreeze(sdk, state, foe, nowMs) {
  const name = sdk.client.read.name(foe);
  state.freezes ??= {};
  const record = state.freezes[name] ?? { frozenAt: null, thawedAt: null };
  if (sdk.client.read.frozen(foe)) {
    record.frozenAt ??= nowMs;
    record.thawedAt = null;
  } else if (record.frozenAt != null) {
    record.frozenAt = null;
    record.thawedAt = nowMs;
  }
  state.freezes[name] = record;
  return record;
}

function freezeImmune(sdk, state, foe, nowMs) {
  const { thawedAt } = observeFreeze(sdk, state, foe, nowMs);
  return thawedAt != null && nowMs - thawedAt < IMMUNE_TICKS * sdk.data.server.tickMs;
}

/** Ticks of freeze the opponent has left, judged from when it was first seen frozen (0 when not frozen). */
function freezeTicksLeft(sdk, state, foe, nowMs) {
  const { frozenAt } = observeFreeze(sdk, state, foe, nowMs);
  return frozenAt == null ? 0 : Math.max(0, FREEZE_TICKS - Math.floor((nowMs - frozenAt) / sdk.data.server.tickMs));
}

/**
 * Its autocast back on when a switch dropped it (an ancient staff casts ice; a free-to-play kit its own spell). A staff that
 * refuses the spell ("You cannot autocast Ancient Magicks with that.", a Staff of the dead) is left alone after a few clicks.
 * With no spell left that it can cast (out of runes), it fights on with another weapon. True when it clicked.
 */
function keepAutocast(sdk, state, combat = null) {
  const me = sdk.client.read.self();
  if (!sdk.client.queries.staffEquipped(me)) return false;
  const active = sdk.client.read.autocastSpell(me);
  state.autocast ??= active;
  const spell = sdk.client.read.spellbook(me) === "ancient" ? Gear.offensiveSpell(sdk) : state.autocast;
  const wanted = spell && sdk.client.queries.canCast(me, spell) ? spell : null;
  if (!wanted) return active ? leaveMagic(sdk, state, combat) : false;
  if (state.leftStaff) {
    state.leftStaff = false;
    state.mainWeapon = Gear.weaponId(sdk);
  }
  const tries = (state.autocastTries ??= {});
  const pair = `${Gear.weaponId(sdk)}:${wanted}`;
  if (active === wanted) {
    delete tries[pair];
    return false;
  }
  if ((tries[pair] ?? 0) >= AUTOCAST_TRIES) return false;
  tries[pair] = (tries[pair] ?? 0) + 1;
  sdk.client.actions.setAutocast(wanted);
  return true;
}

/**
 * The server refuses an autocast with no runes on every attack ("You do not have enough Death Runes to cast this spell.") and
 * drops the attack. As a player does: draw another weapon from the bag, which is its main weapon from now on, or with none turn
 * the autocast off and hit with the staff.
 */
function leaveMagic(sdk, state, combat) {
  const next = Gear.otherWeapon(sdk, combat);
  if (next && Gear.equip(sdk, next.id)) {
    Gear.equipStyleGear(sdk, next.style);
    state.mainWeapon = next.id;
    state.mainAmmo = null;
    state.leftStaff = true;
    return true;
  }
  sdk.client.write.autocastOff();
  return true;
}

function meleeOpponent(sdk, foe) {
  return sdk.client.read.isPlayer(foe) && !sdk.client.queries.staffEquipped(foe) && !Gear.RANGED_INTERFACES.has(sdk.client.queries.weaponInterface(foe));
}

function canBind(sdk) {
  const me = sdk.client.read.self();
  if (sdk.client.read.spellbook(me) !== "normal") return false;
  if (sdk.client.read.autocastSpell(me) || sdk.client.queries.staffEquipped(me)) return true;
  return sdk.client.read.inventory(me).some((entry) => entry?.id > 0 && Gear.STAFF_INTERFACES.has(sdk.data.db.item(entry.id)?.weaponInterface));
}

/**
 * A freeze on a melee opponent: as an opener (veteran and elite, not a melee kit, before the fight starts) or at
 * its profile's freeze chance; true when it cast.
 */
function maybeFreeze(sdk, state, foe, profile, { f2p, nowMs }) {
  if (f2p) return false;
  const me = sdk.client.read.self();
  const engaged = sdk.client.read.target(me) === foe || sdk.client.read.attacker(me) === foe;
  const opener = (profile.id === "veteran" || profile.id === "elite") && state.kitStyle !== "melee" && !engaged;
  if (!opener && nowMs < (state.nextFreezeAt ?? 0)) return false;
  state.nextFreezeAt = nowMs + between(profile.freezeReviewMs.min, profile.freezeReviewMs.max);
  const spell = FREEZE_SPELLS[profile.id];
  if (!spell || !meleeOpponent(sdk, foe) || !canBind(sdk) || !sdk.client.queries.canCast(sdk.client.read.self(), spell) || sdk.client.read.frozen(foe) || freezeImmune(sdk, state, foe, nowMs)) return false;
  if (!opener && Math.random() > (profile.freezeUseChance ?? 0)) return false;
  sdk.client.write.spellOnPlayer(sdk.client.read.index(foe), spell);
  state.lastFreezeAt = nowMs;
  return true;
}

/** Vengeance, on the lunar book, in a fight or as the opponent closes in; true when it cast. */
function maybeVengeance(sdk, state, foe, profile, { f2p, nowMs }) {
  const me = sdk.client.read.self();
  if (f2p || sdk.client.read.spellbook(me) !== "lunar" || nowMs < (state.nextVengeanceAt ?? 0)) return false;
  if (sdk.client.read.healthRatio(foe) <= 0) return false;
  if (sdk.client.read.hasVengeance(me)) {
    state.nextVengeanceAt = nowMs + between(1200, 2200);
    return false;
  }
  if (!sdk.client.read.vengeanceReady(me)) {
    state.nextVengeanceAt = nowMs + between(900, 1800);
    return false;
  }
  if (Math.random() > (VENGEANCE_CHANCE[profile.id] ?? VENGEANCE_CHANCE.standard)) {
    state.nextVengeanceAt = nowMs + between(1200, 2600);
    return false;
  }
  const here = sdk.client.read.location(me);
  const there = sdk.client.read.location(foe);
  const distance = here && there && here.z === there.z ? Math.max(Math.abs(here.x - there.x), Math.abs(here.y - there.y)) : 99;
  const engaged = [sdk.client.read.target(me), sdk.client.read.attacker(me)].includes(foe) || [sdk.client.read.target(foe), sdk.client.read.attacker(foe)].includes(me);
  if (!engaged && distance > Math.max(6, Math.min(10, Math.floor(profile.chaseDistanceTiles ?? 8)))) {
    state.nextVengeanceAt = nowMs + between(1000, 1900);
    return false;
  }
  // A refused cast (runes, levels) would interrupt the attack: only with what the spell needs.
  if (sdk.client.read.level(me, "magic") < 94 || sdk.client.read.maxLevel(me, "defence") < 40) return false;
  const inventory = sdk.client.read.inventory(me);
  const runes = Object.entries(VENGEANCE_RUNES).every(([key, amount]) => inventory.some((entry) => entry?.id === sdk.data.cache.items[key] && entry.amount >= amount));
  if (!runes) return false;
  sdk.client.write.spellOnTarget("Vengeance", null);
  state.nextVengeanceAt = nowMs + between(1800, 3200);
  return true;
}

/** The way it can teleport out with what it carries: `{ slot }` (a teleport tablet), `{ spell }` (runes and level), or null. */
function wayOut(sdk) {
  const me = sdk.client.read.self();
  const tablets = TELEPORT_TABLETS.map((key) => sdk.data.cache.items?.[key]).filter(Number.isInteger);
  const slot = sdk.client.read.inventory(me).findIndex((entry) => tablets.includes(entry?.id));
  if (slot >= 0) return { slot };
  const spell = TELEPORTS.find((name) => sdk.client.queries.canCast(me, name));
  return spell ? { spell } : null;
}

/** Breaks its teleport tablet, or casts a teleport; true when it clicked. */
function teleportAway(sdk) {
  if (!sdk.client.queries.canTeleport(sdk.client.read.self(), null, 20)) return false;
  const way = wayOut(sdk);
  if (!way) return false;
  if (way.spell) sdk.client.write.spellOnTarget(way.spell, null);
  else sdk.client.write.useItem(way.slot, "Break");
  return true;
}

module.exports = { keepAutocast, maybeFreeze, maybeVengeance, wayOut, teleportAway, freezeTicksLeft, freezeImmune, observeFreeze, meleeOpponent };
