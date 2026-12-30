"use strict";

// A PvP fighter's prayers: the overhead against the style it sees its opponent fight with (after its
// profile's reaction delay), an offensive prayer for its own style, Protect Item and Smite by the risk it
// sees, and a restore potion when its prayer runs low. Clicks are the prayer buttons; a button clicked
// this tick is remembered so the same tick does not click it twice (the client shows it on the next update).

const Gear = require("./Gear.BotScripts");

const VALUABLE_GEAR_VALUE = 3_000_000;
/** Clicks on a prayer that never came on, after which it is left alone for so many ticks: a minigame may shut it for good, a special only for a while. Whoever knows it is short sets `state.prayerRetryTicks`. */
const REFUSALS = 2;
const REFUSED_TICKS = 20;
const STYLES = new Set(["melee", "ranged", "magic"]);
const between = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

function prayerIds(sdk) {
  const P = sdk.data.server.prayers;
  return {
    P,
    overheads: sdk.data.server.overheadPrayers,
    melee: [P.PIETY, P.CHIVALRY, P.ULTIMATE_STRENGTH],
    ranged: [P.RIGOUR, P.EAGLE_EYE, P.HAWK_EYE, P.SHARP_EYE],
    magic: [P.AUGURY, P.MYSTIC_MIGHT, P.MYSTIC_LORE, P.MYSTIC_WILL],
  };
}

/** Every prayer a fighter manages (turned off when it stops). */
function managed(sdk) {
  const { P, overheads, melee, ranged, magic } = prayerIds(sdk);
  return [P.PROTECT_ITEM, ...overheads, ...melee, ...ranged, ...magic].filter(Number.isInteger);
}

/** The prayer as the client will show it: this tick's own clicks over what the client shows. */
function isOn(sdk, state, id) {
  const tick = sdk.client.read.tick();
  const pending = state.prayerClicks?.tick === tick ? state.prayerClicks.on : null;
  return pending?.[id] ?? !!sdk.client.read.prayerActive(sdk.client.read.self(), id);
}

function set(sdk, state, id, on) {
  if (!Number.isInteger(id)) return;
  // One seen on since was taken, even if another has replaced it.
  const refused = (state.prayerRefusals ??= {});
  for (const clicked of Object.keys(refused)) if (sdk.client.read.prayerActive(sdk.client.read.self(), Number(clicked))) delete refused[clicked];
  if (isOn(sdk, state, id) === on) return;
  const tick = sdk.client.read.tick();
  if (on) {
    if (refused[id] && tick - refused[id].at >= (state.prayerRetryTicks ?? REFUSED_TICKS)) delete refused[id];
    if (refused[id]?.clicks >= REFUSALS) return;
    refused[id] = { clicks: (refused[id]?.clicks ?? 0) + 1, at: tick };
  } else delete refused[id]; // on and switched off again, it was not refused: flicked for a tick, it is never seen on twice
  if (state.prayerClicks?.tick !== tick) state.prayerClicks = { tick, on: {} };
  sdk.client.write.togglePrayer(id);
  state.prayerClicks.on[id] = on;
}

/** Turns one prayer of a group on (the first it can pray) and the rest of the group off; the one on, or null. */
function only(sdk, state, wanted, group) {
  const me = sdk.client.read.self();
  const pick = wanted.find((id) => isOn(sdk, state, id) || sdk.client.queries.canPray(me, id)) ?? null;
  for (const id of group) if (id !== pick) set(sdk, state, id, false);
  if (pick != null) set(sdk, state, pick, true);
  return pick;
}

/** Turns every prayer it manages off (the fight is over). */
function allOff(sdk, state) {
  for (const id of managed(sdk)) set(sdk, state, id, false);
}

/** What anyone sees an opponent wear, valued at the Grand Exchange guide price. */
function gearValue(sdk, handle) {
  return sdk.client.read.equipment(handle).reduce((sum, entry) => sum + (entry?.id > 0 ? (sdk.data.db.itemValue(entry.id)?.guide ?? 0) * (entry.amount ?? 1) : 0), 0);
}

/**
 * The style the fighter believes its opponent fights with: what it saw, changed only after its
 * profile's reaction delay (a player does not switch the instant a weapon changes).
 */
function seenStyle(sdk, state, foe, profile, nowMs) {
  const name = sdk.client.read.name(foe);
  const actual = Gear.styleOf(sdk, foe);
  const seen = state.foeStyle?.name === name ? state.foeStyle : (state.foeStyle = { name, style: actual, pending: null, at: 0 });
  if (actual == null || actual === seen.style) {
    seen.pending = null;
    return seen.style;
  }
  if (seen.style == null) return (seen.style = actual);
  const tickMs = sdk.data.server.tickMs;
  const reaction = profile.targetStyleReactionTicks;
  if (!reaction) return (seen.style = actual);
  if (seen.pending !== actual) {
    seen.pending = actual;
    seen.at = nowMs + between(reaction.min * tickMs, reaction.max * tickMs);
  } else if (nowMs >= seen.at) {
    seen.style = actual;
    seen.pending = null;
  }
  return seen.style;
}

/** Whether the opponent has been seen using a protection prayer in this fight (the icon over its head; beginFight forgets it). */
function foeProtects(sdk, state, foe) {
  const shown = sdk.client.read.overheadPrayers(foe) ?? [];
  if (sdk.data.server.protectionPrayers.some((id) => shown[id] === true)) state.foeProtects = true;
  return state.foeProtects === true;
}

/**
 * One look at the prayers in a fight (every prayerReviewMs, sooner when something changed). `smarter`: it protects only against
 * an opponent that protects too, and smites anyone else (with no Smite it keeps its overhead off; its offensive prayer stays).
 */
function review(sdk, state, foe, profile, { nowMs, smiteOnly = false, smarter = false, force = false }) {
  const holdProtection = smarter && !foeProtects(sdk, state, foe);
  if (!force && nowMs < (state.nextPrayerAt ?? 0)) return;
  const me = sdk.client.read.self();
  const { P, overheads, melee, ranged, magic } = prayerIds(sdk);
  const tier = profile.confidenceTier;
  const name = sdk.client.read.name(foe);

  // Protect Item: rolled once per opponent, more likely when carrying something valuable.
  if (state.protectItemFor !== name) {
    const carried = [...sdk.client.read.equipment(me), ...sdk.client.read.inventory(me)];
    const valuable = carried.some((entry) => entry?.id > 0 && (sdk.data.db.itemValue(entry.id)?.guide ?? 0) >= VALUABLE_GEAR_VALUE);
    state.protectItemFor = name;
    state.protectItem = Math.random() < (valuable ? 0.5 : 0.4);
  }
  if (state.protectItem) only(sdk, state, [P.PROTECT_ITEM], []);
  else set(sdk, state, P.PROTECT_ITEM, false);

  state.nextPrayerAt = nowMs + between(profile.prayerReviewMs.min, profile.prayerReviewMs.max);
  if (tier < 2 && !smiteOnly) return;

  // Smite against valuable gear, rolled once per opponent; at Smite-only sites, always.
  if (state.smiteFor !== name) {
    state.smiteFor = name;
    state.smite = gearValue(sdk, foe) >= VALUABLE_GEAR_VALUE && Math.random() <= (profile.smiteUseChance ?? 0);
  }
  const smiting = (smiteOnly || holdProtection || (tier >= 2 && state.smite)) && sdk.client.queries.canPray(me, P.SMITE);
  const style = seenStyle(sdk, state, foe, profile, nowMs);
  const threatening = [sdk.client.read.target(foe), sdk.client.read.attacker(foe)].includes(me) ||
    [sdk.client.read.target(me), sdk.client.read.attacker(me)].includes(foe);
  const overhead = smiting ? P.SMITE : smiteOnly || holdProtection || !STYLES.has(style) || (!threatening && tier < 4) ? null : sdk.data.server.protectingPrayer(style);
  only(sdk, state, overhead == null ? [] : [overhead], overheads);

  // Offensive: for its own style; a flicker (tier 3+) only while its next attack is due.
  const own = Gear.styleOf(sdk, me);
  const flick = tier >= 3 && !sdk.client.queries.attackReadyIn(me, 1);
  const kit = state.kitStyle ?? "melee";
  const wanted = flick ? [] : own === "ranged" ? ranged : own === "magic" ? magic : own === "melee" ? melee : kit === "range" ? ranged : kit === "hybrid" ? [...magic, ...ranged] : melee;
  only(sdk, state, wanted, [...melee, ...ranged, ...magic]);
}

/** Drinks a prayer restore when prayer is low (its profile's line); true when it drank. */
function restore(sdk, profile) {
  const me = sdk.client.read.self();
  const max = sdk.client.read.maxLevel(me, "prayer");
  if (max <= 1 || sdk.client.read.level(me, "prayer") > Math.floor(max * (profile.restoreAtPrayerRatio ?? 0.15)) || sdk.client.queries.onCooldown(me, "potion")) return false;
  const slot = sdk.client.read.inventory(me).findIndex((entry) => ["Super restore", "Prayer potion", "Sanfew serum"].includes(sdk.data.server.potionName(entry?.id)));
  return Gear.use(sdk, slot);
}

module.exports = { review, restore, allOff, managed, set, isOn, seenStyle };
